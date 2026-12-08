'use strict';
/**
 * Detection + operations. Everything runs in the SAME Debian/PRoot environment as the integrated terminal
 * (this extension host is a process of that environment), so there is no second install location and no manager-only database.
 * Truth comes from: dpkg-query (installed packages), apt-cache policy (candidate/update/availability), PATH lookup,
 * a version command and an execution check. Nothing is read from an install history.
 */
const cp = require('child_process');
const fs = require('fs');
const CATALOG = require('./catalog');

const byId = (id) => CATALOG.find((t) => t.id === id);
const uniq = (a) => Array.from(new Set(a));
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
const SHARED_PKGS = ['libc6-dev']; // never removed by a single tool's Uninstall
const APT = 'apt-get -o DPkg::Lock::Timeout=180 -o APT::Sandbox::User=root -o Dpkg::Options::=--force-confold -y';

function sh(cmd, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let out = '', done = false, timer = null;
    let p;
    try {
      p = cp.spawn('/bin/bash', ['-c', cmd], {
        env: Object.assign({}, process.env, { DEBIAN_FRONTEND: 'noninteractive', LANG: 'C.UTF-8' }),
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (e) { return resolve({ code: 127, out: String(e) }); }
    if (opts.timeout) timer = setTimeout(() => { out += '\n[timed out]'; try { p.kill('SIGKILL'); } catch (e) {} }, opts.timeout);
    const add = (d) => { const s = d.toString(); out += s; if (opts.onData) opts.onData(s); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); resolve({ code: 127, out: String(e) }); } });
    p.on('close', (code) => { if (!done) { done = true; clearTimeout(timer); resolve({ code: code === null ? 124 : code, out }); } });
  });
}
const timed = (cmd, secs) => sh('timeout -k 2 ' + secs + ' bash -c ' + q(cmd), { timeout: (secs + 5) * 1000 });

// ---- cheap change detector: no processes, only stat() on a few paths ------------------------------------------------
const WATCH = ['/var/lib/dpkg/status', '/var/lib/apt/lists', '/usr/bin', '/usr/local/bin', '/usr/sbin', '/root/.cargo/bin', '/root/go/bin',
  '/usr/local/go/bin', '/usr/lib/node_modules', '/usr/local/lib/node_modules', '/root/.local/bin',
  '/root/.config/composer/vendor/bin', '/root/.composer/vendor/bin'];
function fingerprint() {
  return WATCH.map((p) => { try { const s = fs.statSync(p); return p + ':' + s.mtimeMs + ':' + s.size; } catch (e) { return p + ':-'; } }).join('|');
}

// ---- parsers (exported for tests) --------------------------------------------------------------------------------------
function parseDpkg(out) {
  const m = new Map();
  for (const line of out.split('\n')) {
    const f = line.split('\t');
    if (f.length >= 3 && f[0]) m.set(f[0], { installed: /^ii/.test(f[1]), version: f[2] });
  }
  return m;
}
function parsePolicy(out) {
  const m = new Map(); let cur = null;
  for (const line of out.split('\n')) {
    let r = /^([^\s:]+):\s*$/.exec(line);
    if (r) { cur = { installed: null, candidate: null }; m.set(r[1], cur); continue; }
    if (!cur) continue;
    r = /^\s+Installed:\s*(\S+)/.exec(line); if (r) cur.installed = r[1] === '(none)' ? null : r[1];
    r = /^\s+Candidate:\s*(\S+)/.exec(line); if (r) cur.candidate = r[1] === '(none)' ? null : r[1];
  }
  return m;
}
function parseBins(out) {
  const m = new Map();
  for (const line of out.split('\n')) { const f = line.split('\t'); if (f.length === 2 && f[1]) m.set(f[0], f[1]); }
  return m;
}
function parseVersion(t, out) {
  const re = t.verRe ? new RegExp(t.verRe) : /(\d+(?:\.\d+)+)/;
  const m = re.exec(out);
  return m ? m[1] : null;
}
function elfArch(p) {
  try {
    const real = fs.realpathSync(p);
    const fd = fs.openSync(real, 'r'); const b = Buffer.alloc(20); fs.readSync(fd, b, 0, 20, 0); fs.closeSync(fd);
    if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) {
      const mach = b.readUInt16LE(18);
      return { 183: 'arm64', 62: 'x86-64', 40: 'arm', 3: 'x86' }[mach] || 'unknown';
    }
    return b[0] === 0x23 && b[1] === 0x21 ? 'script' : 'unknown';
  } catch (e) { return null; }
}
function realOf(p) { try { return fs.realpathSync(p); } catch (e) { return p; } }

async function pool(items, n, fn) {
  const res = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; res[k] = await fn(items[k]); }
  }));
  return res;
}

// ---- detection -------------------------------------------------------------------------------------------------------
async function detectAll(onPartial) {
  const arch = (await sh('dpkg --print-architecture 2>/dev/null')).out.trim();
  const archOk = arch === 'arm64';
  const pkgs = uniq(CATALOG.flatMap((t) => t.apt));
  const bins = uniq(CATALOG.flatMap((t) => t.bins));
  const [dpR, polR, binR] = await Promise.all([
    sh("dpkg-query -W -f='${Package}\\t${db:Status-Abbrev}\\t${Version}\\n' " + pkgs.map(q).join(' ') + ' 2>/dev/null'),
    sh('apt-cache policy ' + pkgs.map(q).join(' ') + ' 2>/dev/null'),
    sh('for b in ' + bins.map(q).join(' ') + '; do p=$(command -v "$b" 2>/dev/null) && printf "%s\\t%s\\n" "$b" "$p"; done')
  ]);
  const dp = parseDpkg(dpR.out), pol = parsePolicy(polR.out), bn = parseBins(binR.out);

  const base = CATALOG.map((t) => {
    const main = t.apt[0];
    const aptMain = !!(main && dp.get(main) && dp.get(main).installed);
    const found = t.bins.length > 0 && t.bins.every((b) => bn.has(b));
    const p0 = main ? pol.get(main) : null;
    const allCand = t.apt.length > 0 && t.apt.every((p) => pol.get(p) && pol.get(p).candidate);
    const path = found ? bn.get(t.bins[0]) : null;
    const r = {
      id: t.id, group: t.group, name: t.name, desc: t.desc, icon: t.icon, note: t.note || '', base: !!t.base,
      requires: t.requires, managed: t.managed, pkgs: t.managed === 'npm' ? [t.npm] : t.apt,
      status: 'not_installed', version: null, arch: null, path, source: null, reason: '', update: null, verifyOut: '', archOk
    };
    if (t.unsupported) { r.status = 'unsupported'; r.reason = t.unsupported; return r; }
    if (found) {
      r.status = 'installed'; r.arch = elfArch(path);
      r.source = t.managed === 'npm' ? 'npm' : aptMain ? 'apt' : /^\/root\/\.cargo\//.test(realOf(path)) ? 'cargo'
        : /^\/root\/go\/|^\/usr\/local\/go\//.test(realOf(path)) ? 'go' : /node_modules/.test(realOf(path)) ? 'npm' : t.base ? 'base' : 'external';
      if (aptMain && p0 && p0.installed && p0.candidate && p0.installed !== p0.candidate) r.update = { installed: p0.installed, candidate: p0.candidate };
      return r;
    }
    if (aptMain) { r.status = 'repair'; r.reason = 'Package is installed but its program is missing.'; r.source = 'apt'; return r; }
    if (t.managed === 'npm') { r.status = 'not_installed'; return r; }
    if (!archOk) { r.status = 'unsupported'; r.reason = 'This environment is not ARM64 (' + (arch || 'unknown') + ').'; return r; }
    if (!allCand) { r.status = 'unsupported'; r.reason = t.unsupportedReason || 'Not available in the Debian 13 arm64 repositories.'; return r; }
    return r;
  });
  if (onPartial) onPartial(withDeps(base));

  // phase 2: prove it runs. Only tools whose program exists are executed.
  await pool(base.filter((r) => r.status === 'installed'), 5, async (r) => {
    const t = byId(r.id);
    const v = await timed(t.ver || (t.bins[0] + ' --version'), 25);
    r.version = parseVersion(t, v.out);
    r.verifyOut = v.out.trim().split('\n').slice(0, 4).join('\n');
    let ok = v.code === 0 && !!r.version;
    if (ok && t.verify) { const e = await timed(t.verify, 40); ok = e.code === 0; if (!ok) r.verifyOut = e.out.trim().split('\n').slice(-4).join('\n'); }
    if (r.arch === 'x86-64' || r.arch === 'x86') { ok = false; r.verifyOut = 'x86 program on an ARM64 system.'; }
    if (ok) r.status = r.update ? 'update' : 'ready';
    else { r.status = 'repair'; r.reason = 'The program exists but did not run correctly.'; }
  });
  return withDeps(base);
}
function withDeps(list) {
  const ok = new Set(list.filter((r) => r.status === 'ready' || r.status === 'update').map((r) => r.id));
  for (const r of list) r.missingDeps = r.requires.filter((d) => !ok.has(d)).map((d) => ({ id: d, name: byId(d).name }));
  return list;
}
function depChain(t, list, seen) {
  seen = seen || new Set(); const out = [];
  for (const d of t.requires) {
    const s = list.find((x) => x.id === d);
    if (s && s.status !== 'ready' && s.status !== 'update' && !seen.has(d)) { seen.add(d); out.push(...depChain(byId(d), list, seen), byId(d)); }
  }
  return out;
}

// ---- operations ------------------------------------------------------------------------------------------------------
function lineSplitter(log) {
  let buf = '';
  return (chunk) => { buf += chunk.replace(/\r/g, '\n'); const parts = buf.split('\n'); buf = parts.pop(); parts.forEach((l) => l.trim() && log(l)); };
}
async function runLogged(cmd, log, ms) {
  log('$ ' + cmd);
  const split = lineSplitter(log);
  return sh(cmd, { timeout: ms || 30 * 60 * 1000, onData: split });
}
async function prepare(log) {
  await sh("mkdir -p /etc/apt/apt.conf.d /etc/dpkg/dpkg.cfg.d; " +
    "[ -f /etc/apt/apt.conf.d/01-vscoderoid-proot ] || echo 'APT::Sandbox::User \"root\";' > /etc/apt/apt.conf.d/01-vscoderoid-proot; " +
    "[ -f /etc/dpkg/dpkg.cfg.d/01-vscoderoid ] || echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/01-vscoderoid; " +
    "[ -f /usr/sbin/policy-rc.d ] || { printf '#!/bin/sh\\nexit 101\\n' > /usr/sbin/policy-rc.d; chmod +x /usr/sbin/policy-rc.d; }");
  const fresh = await sh("find /var/lib/apt/lists -maxdepth 1 -name '*Packages*' -mmin -1440 2>/dev/null | head -n1");
  if (fresh.out.trim()) return true;
  log('Package lists are older than a day or missing: updating them...');
  const r = await runLogged(APT + ' update', log, 10 * 60 * 1000);
  if (r.code === 0) return true;
  const have = await sh("ls /var/lib/apt/lists 2>/dev/null | grep -q Packages && echo y");
  if (have.out.trim() === 'y') { log('Could not update package lists (offline?). Using the existing lists.'); return true; }
  return false;
}
function tail(out, n) { return out.trim().split('\n').slice(-(n || 6)).join('\n'); }

async function installOne(t, st, log) {
  if (t.managed === 'npm') {
    const r = await runLogged('npm install -g ' + q(t.npm), log);
    return r.code === 0 ? null : tail(r.out);
  }
  if (!(await prepare(log))) return 'No package lists and no network: cannot install.';
  const re = st && st.status === 'repair' ? '--reinstall ' : '';
  const r = await runLogged(APT + ' install --no-install-recommends ' + re + t.apt.map(q).join(' '), log);
  return r.code === 0 ? null : tail(r.out);
}
async function finish(id, okMsg, log) {
  const list = await detectAll();
  const st = list.find((x) => x.id === id);
  if (st && (st.status === 'ready' || st.status === 'update')) return { ok: true, message: okMsg + (st.version ? ' (' + st.version + ')' : '') };
  return { ok: false, message: st && st.verifyOut ? st.verifyOut : 'The tool did not pass verification after the operation.', status: st && st.status };
}

async function install(id, opts, log) {
  opts = opts || {};
  const t = byId(id); const list = await detectAll(); const st = list.find((x) => x.id === id);
  if (st.status === 'ready' || st.status === 'update') return { ok: true, already: true, message: t.name + ' is already installed (' + st.version + '). Nothing was downloaded.' };
  if (st.status === 'unsupported') return { ok: false, message: st.reason };
  const deps = depChain(t, list);
  if (deps.length && !opts.withDeps) return { needsDeps: deps.map((d) => ({ id: d.id, name: d.name })) };
  for (const d of deps) {
    log('Installing dependency: ' + d.name);
    const e = await installOne(d, list.find((x) => x.id === d.id), log);
    if (e) return { ok: false, message: d.name + ' failed: ' + e };
    const f = await finish(d.id, d.name + ' ready', log); if (!f.ok) return { ok: false, message: d.name + ' did not verify: ' + f.message };
  }
  const e = await installOne(t, st, log);
  if (e) return { ok: false, message: e };
  return finish(id, t.name + ' is ready', log);
}
async function repair(id, opts, log) {
  const t = byId(id); const st = (await detectAll()).find((x) => x.id === id);
  if (t.managed !== 'npm') await runLogged('dpkg --configure -a', log, 10 * 60 * 1000);
  const e = await installOne(t, Object.assign({}, st, { status: 'repair' }), log);
  return e ? { ok: false, message: e } : finish(id, t.name + ' repaired', log);
}
async function update(id, opts, log) {
  const t = byId(id);
  if (t.managed === 'npm') {
    const r = await runLogged('npm install -g ' + q(t.npm + '@latest'), log);
    return r.code === 0 ? finish(id, t.name + ' updated', log) : { ok: false, message: tail(r.out) };
  }
  if (!(await prepare(log))) return { ok: false, message: 'No package lists and no network.' };
  const r = await runLogged(APT + ' install --only-upgrade --no-install-recommends ' + t.apt.map(q).join(' '), log);
  return r.code === 0 ? finish(id, t.name + ' updated', log) : { ok: false, message: tail(r.out) };
}
async function uninstall(id, opts, log) {
  opts = opts || {};
  const t = byId(id);
  if (t.base) return { ok: false, message: t.name + ' is part of the base system and is not removed here.' };
  if (t.managed === 'npm') {
    if (!opts.confirmed) return { confirm: { id, name: t.name, packages: [t.npm + ' (npm global)'], affected: [] } };
    const r = await runLogged('npm uninstall -g ' + q(t.npm), log);
    return r.code === 0 ? finish2(id, t.name + ' removed') : { ok: false, message: tail(r.out) };
  }
  const pk = t.apt.filter((p) => !SHARED_PKGS.includes(p));
  const sim = await sh(APT + ' -s remove ' + pk.map(q).join(' ') + ' 2>/dev/null');
  const removed = uniq((sim.out.match(/^Remv (\S+)/gm) || []).map((l) => l.split(' ')[1]));
  if (removed.length) {
    const ess = await sh("dpkg-query -W -f='${Package} ${Essential}\\n' " + removed.map(q).join(' ') + ' 2>/dev/null | grep " yes$"');
    if (ess.out.trim()) return { ok: false, message: 'Removing this would also remove essential system packages (' + ess.out.trim().replace(/ yes/g, '') + '). Cancelled.' };
  }
  if (!opts.confirmed) {
    const list = await detectAll();
    const affected = list.filter((r) => r.id !== id && (r.status === 'ready' || r.status === 'update') &&
      ((byId(r.id).apt[0] && removed.includes(byId(r.id).apt[0])) || byId(r.id).requires.includes(id))).map((r) => r.name);
    return { confirm: { id, name: t.name, packages: removed.length ? removed : pk, affected } };
  }
  const r = await runLogged(APT + ' remove ' + pk.map(q).join(' '), log);
  return r.code === 0 ? finish2(id, t.name + ' removed') : { ok: false, message: tail(r.out) };
}
async function finish2(id, msg) { await detectAll(); return { ok: true, message: msg }; }
async function updateLists(opts, log) {
  const r = await runLogged(APT + ' update', log, 10 * 60 * 1000);
  return r.code === 0 ? { ok: true, message: 'Package lists updated.' } : { ok: false, message: tail(r.out) };
}
async function details(id) {
  const t = byId(id); const st = (await detectAll()).find((x) => x.id === id);
  const equiv = t.managed === 'npm' ? 'npm install -g ' + t.npm : 'apt install ' + t.apt.join(' ');
  return Object.assign({}, st, { realpath: st.path ? realOf(st.path) : null, terminalEquivalent: equiv, verCmd: t.ver || '' });
}

module.exports = { CATALOG, detectAll, fingerprint, install, repair, update, uninstall, updateLists, details,
  _t: { parseDpkg, parsePolicy, parseBins, parseVersion, elfArch } };
