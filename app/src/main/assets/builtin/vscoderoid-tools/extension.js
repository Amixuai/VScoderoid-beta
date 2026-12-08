'use strict';
const vscode = require('vscode');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const engine = require('./engine');
const ui = require('./ui');

let panel = null, sidebar = null, ctxRef = null, poller = null;
let tools = [], icons = {}, checking = true, cached = false, ts = 0;
let busy = null, refreshing = false, pending = false, lastFp = '', debounce = null;
const failures = new Map();

function loadIcons(ctx) {
  try { icons = JSON.parse(fs.readFileSync(path.join(ctx.extensionPath, 'icons.json'), 'utf8')); } catch (e) { icons = {}; }
}
function view() {
  return tools.map((t) => Object.assign({}, t, { failed: failures.has(t.id) && t.status !== 'ready' && t.status !== 'update' ? failures.get(t.id) : null }));
}
function post(msg) { if (panel) panel.webview.postMessage(msg); }
function pushState(withIcons) {
  post({ type: 'state', tools: view(), checking, busy, ts, cached, icons: withIcons ? icons : undefined });
}

// A refresh always inspects the real system. The cache only paints the first frame and is replaced as soon as detection answers.
async function refresh(force) {
  const fp = engine.fingerprint();
  if (!force && ts && !cached && fp === lastFp) { pushState(); return; }
  if (refreshing) { pending = true; return; }
  refreshing = true; checking = true; lastFp = fp; pushState();
  try {
    const list = await engine.detectAll((partial) => { tools = partial; cached = false; pushState(); });
    tools = list; cached = false; ts = Date.now();
    for (const t of tools) if (t.status === 'ready' || t.status === 'update') failures.delete(t.id);
    if (ctxRef) ctxRef.globalState.update('tools.cache', tools.map((t) => ({ id: t.id, group: t.group, name: t.name, desc: t.desc, icon: t.icon, status: t.status, version: t.version, arch: t.arch, requires: t.requires, missingDeps: t.missingDeps, pkgs: t.pkgs, base: t.base, reason: t.reason, note: t.note })));
  } catch (e) {
    post({ type: 'toast', text: 'Detection failed: ' + (e && e.message), kind: 'err' });
  }
  checking = false; refreshing = false; pushState();
  if (pending) { pending = false; refresh(true); }
}
function scheduleRefresh(ms) { clearTimeout(debounce); debounce = setTimeout(() => refresh(true), ms || 1200); }

function startPolling() {
  stopPolling();
  // Only while the manager is visible: one stat() round every few seconds, a full check only when something changed.
  poller = setInterval(() => { if (!busy && engine.fingerprint() !== lastFp) refresh(true); }, 4000);
}
function stopPolling() { if (poller) clearInterval(poller); poller = null; }

async function runOp(kind, id, opts) {
  if (busy) { post({ type: 'toast', text: 'Another operation is running. Please wait.', kind: 'warn' }); return; }
  const t = engine.CATALOG.find((x) => x.id === id);
  const label = { install: 'Installing', repair: 'Repairing', update: 'Updating', uninstall: 'Removing', updateLists: 'Updating lists' }[kind];
  const name = t ? t.name : 'package lists';
  busy = { id: id || '*', kind, label }; pushState();
  post({ type: 'logStart', title: label + ' ' + name });
  const log = (l) => post({ type: 'log', line: l });
  let res;
  try { res = await engine[kind](id, opts, log); } catch (e) { res = { ok: false, message: String((e && e.message) || e) }; }
  busy = null;
  if (res.needsDeps) {
    post({ type: 'confirm', kind: 'deps', id, name, deps: res.needsDeps });
  } else if (res.confirm) {
    post({ type: 'confirm', kind: 'remove', id, name, packages: res.confirm.packages, affected: res.confirm.affected });
  } else if (res.ok) {
    failures.delete(id);
    post({ type: 'toast', text: res.message, kind: 'ok' });
  } else {
    failures.set(id, (res.message || 'failed').split('\n').slice(-2).join(' '));
    post({ type: 'toast', text: name + ': ' + (res.message || 'failed').split('\n').slice(-2).join(' '), kind: 'err' });
  }
  await refresh(true);
}

function resolve(webview, ctx) {
  loadIcons(ctx);
  const nonce = crypto.randomBytes(16).toString('hex');
  webview.options = { enableScripts: true };
  webview.html = ui.html(nonce, webview.cspSource);
  webview.onDidReceiveMessage(async (m) => {
    switch (m.type) {
      case 'ready': pushState(true); refresh(false); break;
      case 'refresh': refresh(true); break;
      case 'terminal': vscode.window.createTerminal().show(); break;
      case 'details': { const d = await engine.details(m.id); post({ type: 'details', d }); break; }
      case 'install': case 'repair': case 'update': case 'uninstall':
        runOp(m.type, m.id, { withDeps: !!m.withDeps, confirmed: !!m.confirmed }); break;
      case 'updateLists': runOp('updateLists', '*', {}); break;
    }
  });
}

function openPanel(ctx) {
  if (panel) { panel.reveal(); return; }
  panel = vscode.window.createWebviewPanel('vscoderoid.tools', 'Tools & Runtimes', vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true });
  panel.iconPath = vscode.Uri.file(path.join(ctx.extensionPath, 'media', 'toolbox.svg'));
  resolve(panel.webview, ctx);
  startPolling();
  panel.onDidChangeViewState((e) => {
    if (e.webviewPanel.visible) { startPolling(); refresh(false); } else stopPolling();
  });
  panel.onDidDispose(() => { panel = null; stopPolling(); });
}

function activate(ctx) {
  ctxRef = ctx; loadIcons(ctx);
  const cache = ctx.globalState.get('tools.cache');
  if (Array.isArray(cache)) { tools = cache; cached = true; }

  ctx.subscriptions.push(
    vscode.commands.registerCommand('vscoderoid.tools.open', () => openPanel(ctx)),
    vscode.commands.registerCommand('vscoderoid.tools.refresh', () => refresh(true)),
    vscode.window.registerWebviewViewProvider('vscoderoid.tools.sidebar', {
      resolveWebviewView(v) {
        sidebar = v;
        v.webview.options = { enableScripts: true };
        v.webview.html = '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:12px;color:var(--vscode-foreground)">' +
          '<p>Tools &amp; Runtimes opens in the editor.</p></body></html>';
        const open = () => { if (v.visible) vscode.commands.executeCommand('vscoderoid.tools.open'); };
        v.onDidChangeVisibility(open); open();
      }
    }),
    // terminal -> manager: any finished terminal command may have installed/removed/upgraded something
    typeof vscode.window.onDidEndTerminalShellExecution === 'function'
      ? vscode.window.onDidEndTerminalShellExecution(() => scheduleRefresh(1500)) : { dispose() {} },
    vscode.window.onDidCloseTerminal(() => scheduleRefresh(1500)),
    // app resumed / user came back
    vscode.window.onDidChangeWindowState((s) => { if (s.focused && panel && panel.visible) refresh(false); })
  );
}
function deactivate() { stopPolling(); }
module.exports = { activate, deactivate };
