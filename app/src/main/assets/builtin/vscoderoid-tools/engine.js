'use strict';
/**
 * Detection + ONE shared installation service.
 * Everything runs in the same Debian/PRoot environment as the integrated terminal, so there is a single install location.
 * Truth comes from dpkg-query, apt-cache policy, PATH lookup, a version command and an execution check - never from install history.
 *
 * Installation service rules:
 *  - one queue, one operation at a time (apt/dpkg must never run twice); the rest show "Waiting"
 *  - before every apt operation the package manager is checked and, if interrupted, safely recovered (never by deleting locks)
 *  - failures end the operation immediately with the real error; status is never left on "Installing"
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const CATALOG = require('./catalog');
const vendors = require('./vendors');

const E = {
  archives: process.env.VSC_APT_ARCHIVES || '/var/cache/apt/archives',
  dpkgUpdates: process.env.VSC_DPKG_UPDATES || '/var/lib/dpkg/updates',
  proc: process.env.VSC_PROC || '/proc',
  state: process.env.VSC_STATE_DIR || '/root/.vscoderoid',
  waitMs: parseInt(process.env.VSC_WAIT_MS || '180000', 10)
};
const byId = (id) => CATALOG.find((t) => t.id === id);
const uniq = (a) => Array.from(new Set(a));
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHARED_PKGS = ['libc6-dev'];
const APT = 'apt-get -o DPkg::Lock::Timeout=180 -o APT::Sandbox::User=root -o Dpkg::Options::=--force-confold -y';
const APT_PROCS = ['apt', 'apt-get', 'aptitude', 'dpkg', 'unattended-upgr'];

function sh(cmd, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let out = '', done = false, timer = null, p;
    try {
      p = cp.spawn('/bin/bash', ['-c', cmd], {
        env: Object.assign({}, process.env, { DEBIAN_FRONTEND: 'noninteractive', LANG: 'C.UTF-8' }),
        stdio: ['ignore', 'pipe', 'pipe', opts.fd3 ? 'pipe' : 'ignore']
      });
    } catch (e) { return resolve({ code: 127, out: String(e) }); }
    if (opts.timeout) timer = setTimeout(() => { out += '\n[timed out]'; try { p.kill('SIGKILL'); } catch (e) {} }, opts.timeout);
    const add = (d) => { const s = d.toString(); out += s; if (opts.onData) opts.onData(s); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    if (opts.fd3 && p.stdio[3]) p.stdio[3].on('data', (d) => opts.fd3(d.toString()));
    p.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); resolve({ code: 127, out: String(e) }); } });
    p.on('close', (code) => { if (!done) { done = true; clearTimeout(timer); resolve({ code: code === null ? 124 : code, out }); } });
  });
}
const timed = (cmd, secs) => sh('timeout -k 2 ' + secs + ' bash -c ' + q(cmd), { timeout: (secs + 5) * 1000 });

// ===================================================================== detection =========================================
const WATCH = ['/var/lib/dpkg/status', '/var/lib/apt/lists', '/usr/bin', '/usr/local/bin', '/usr/sbin', '/root/.cargo/bin', '/root/go/bin',
  '/usr/local/go/bin', '/usr/lib/node_modules', '/usr/local/lib/node_modules', '/usr/local/lib/vscoderoid', '/root/.local/bin',
  '/root/.config/composer/vendor/bin', '/root/.composer/vendor/bin'];
function fingerprint() {
  return WATCH.map((p) => { try { const s = fs.statSync(p); return p + ':' + s.mtimeMs + ':' + s.size; } catch (e) { return p + ':-'; } }).join('|');
}
function parseDpkg(out) {
  const m = new Map();
  for (const line of out.split('\n')) { const f = line.split('\t'); if (f.length >= 3 && f[0]) m.set(f[0], { installed: /^ii/.test(f[1]), version: f[2] }); }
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
function parseBins(out) { const m = new Map(); for (const l of out.split('\n')) { const f = l.split('\t'); if (f.length === 2 && f[1]) m.set(f[0], f[1]); } return m; }
function parseVersion(t, out) { const re = t.verRe ? new RegExp(t.verRe) : /(\d+(?:\.\d+)+)/; const m = re.exec(out); return m ? m[1] : null; }
function elfArch(p) {
  try {
    const real = fs.realpathSync(p);
    const fd = fs.openSync(real, 'r'); const b = Buffer.alloc(20); fs.readSync(fd, b, 0, 20, 0); fs.closeSync(fd);
    if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return { 183: 'arm64', 62: 'x86-64', 40: 'arm', 3: 'x86' }[b.readUInt16LE(18)] || 'unknown';
    return b[0] === 0x23 && b[1] === 0x21 ? 'script' : 'unknown';
  } catch (e) { return null; }
}
const realOf = (p) => { try { return fs.realpathSync(p); } catch (e) { return p; } };
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } }));
}
const vcache = new Map(); // id -> {sig, version, ok, out}: re-run a program only when it (or its dependencies) changed on disk
const statSig = (p) => { try { const s = fs.statSync(realOf(p)); return realOf(p) + ':' + s.mtimeMs + ':' + s.size; } catch (e) { return 'missing'; } };

async function scan(list, onPartial) {
  const arch = (await sh('dpkg --print-architecture 2>/dev/null')).out.trim();
  const archOk = arch === 'arm64';
  const pkgs = uniq(list.flatMap((t) => t.apt));
  const needBins = uniq(list.flatMap((t) => t.bins.concat(t.requires.flatMap((d) => byId(d).bins))));
  const [dpR, polR, binR, listsR] = await Promise.all([
    pkgs.length ? sh("dpkg-query -W -f='${Package}\\t${db:Status-Abbrev}\\t${Version}\\n' " + pkgs.map(q).join(' ') + ' 2>/dev/null') : { out: '' },
    pkgs.length ? sh('apt-cache policy ' + pkgs.map(q).join(' ') + ' 2>/dev/null') : { out: '' },
    sh('for b in ' + needBins.map(q).join(' ') + '; do p=$(command -v "$b" 2>/dev/null) && printf "%s\\t%s\\n" "$b" "$p"; done'),
    sh("ls /var/lib/apt/lists/ 2>/dev/null | grep -q Packages && echo y")
  ]);
  const dp = parseDpkg(dpR.out), pol = parsePolicy(polR.out), bn = parseBins(binR.out);
  const listsOk = listsR.out.trim() === 'y';

  const base = list.map((t) => {
    const main = t.apt[0];
    const aptMain = !!(main && dp.get(main) && dp.get(main).installed);
    const found = t.bins.length > 0 && t.bins.every((b) => bn.has(b));
    const p0 = main ? pol.get(main) : null;
    const allCand = t.apt.length > 0 && t.apt.every((p) => pol.get(p) && pol.get(p).candidate);
    const path = found ? bn.get(t.bins[0]) : null;
    const r = {
      id: t.id, group: t.group, name: t.name, desc: t.desc, icon: t.icon, note: t.note || '', base: !!t.base,
      requires: t.requires, method: t.vendor ? 'official' : t.managed === 'npm' ? 'npm' : 'apt',
      pkgs: t.vendor ? ['official ' + t.name + ' release'] : t.managed === 'npm' ? [t.npm] : t.apt,
      status: 'not_installed', version: null, arch: null, path, source: null, reason: '', update: null, verifyOut: '', archOk, listsOk
    };
    if (t.unsupported) { r.status = 'unsupported'; r.reason = t.unsupported; return r; }
    if (found) {
      r.status = 'installed'; r.arch = elfArch(path); const real = realOf(path);
      r.source = real.startsWith(vendors.ROOT) ? 'official' : t.managed === 'npm' ? 'npm' : aptMain ? 'apt'
        : /^\/root\/\.cargo\//.test(real) ? 'cargo' : /^\/root\/go\/|^\/usr\/local\/go\//.test(real) ? 'go' : /node_modules/.test(real) ? 'npm' : t.base ? 'base' : 'external';
      if (aptMain && p0 && p0.installed && p0.candidate && p0.installed !== p0.candidate) r.update = { installed: p0.installed, candidate: p0.candidate };
      r._sig = t.bins.map((b) => statSig(bn.get(b))).join('|') + '#' + (main && dp.get(main) ? dp.get(main).version : '') +
        '#' + t.requires.map((d) => byId(d).bins.map((b) => (bn.has(b) ? statSig(bn.get(b)) : 'none')).join(',')).join(';');
      return r;
    }
    if (aptMain) { r.status = 'repair'; r.reason = 'The package is installed but its program is missing.'; r.source = 'apt'; return r; }
    if (t.vendor || t.managed === 'npm') return r;                      // installable through an official route / npm
    if (!archOk) { r.status = 'unsupported'; r.reason = 'This environment is not ARM64 (' + (arch || 'unknown') + ').'; return r; }
    if (!listsOk) { r.note = (r.note ? r.note + ' ' : '') + 'Package lists are not downloaded yet; they are fetched automatically on install.'; return r; }
    if (!allCand) { r.status = 'unsupported'; r.reason = t.unsupportedReason || 'Not available in the Debian 13 arm64 repositories.'; return r; }
    return r;
  });
  if (onPartial) onPartial(withDeps(base));

  await pool(base.filter((r) => r.status === 'installed'), 5, async (r) => {
    const t = byId(r.id); const c = vcache.get(r.id);
    if (c && c.sig === r._sig) { r.version = c.version; r.verifyOut = c.out; r.status = c.ok ? (r.update ? 'update' : 'ready') : 'repair'; if (!c.ok) r.reason = 'The program exists but did not run correctly.'; return; }
    const v = await timed(t.ver || (t.bins[0] + ' --version'), 25);
    r.version = parseVersion(t, v.out);
    r.verifyOut = v.out.trim().split('\n').slice(0, 4).join('\n');
    let ok = v.code === 0 && !!r.version;
    if (ok && t.verify) { const e = await timed(t.verify, 40); ok = e.code === 0; if (!ok) r.verifyOut = e.out.trim().split('\n').slice(-4).join('\n'); }
    if (r.arch === 'x86-64' || r.arch === 'x86') { ok = false; r.verifyOut = 'x86 program on an ARM64 system.'; }
    vcache.set(r.id, { sig: r._sig, version: r.version, ok, out: r.verifyOut });
    if (ok) r.status = r.update ? 'update' : 'ready'; else { r.status = 'repair'; r.reason = 'The program exists but did not run correctly.'; }
  });
  base.forEach((r) => delete r._sig);
  return withDeps(base);
}
function withDeps(list) {
  const known = new Map(lastStates);
  list.forEach((r) => known.set(r.id, r));
  const ok = (id) => { const r = known.get(id); return r && (r.status === 'ready' || r.status === 'update'); };
  for (const r of list) r.missingDeps = r.requires.filter((d) => !ok(d)).map((d) => ({ id: d, name: byId(d).name }));
  return list;
}
const lastStates = new Map();
function remember(list) { list.forEach((r) => lastStates.set(r.id, r)); return list; }
async function detectAll(onPartial) {
  const full = await scan(CATALOG, onPartial ? (p) => { remember(p); onPartial(p); } : null);
  remember(full);
  // second pass: dependency flags now that every state is known
  withDeps(full);
  return full;
}
function closure(t, seen) {
  seen = seen || new Set(); const out = [t]; seen.add(t.id);
  for (const d of t.requires) if (!seen.has(d)) out.push(...closure(byId(d), seen));
  return out;
}
async function detectOne(id) {
  vcache.delete(id);
  const list = remember(await scan(closure(byId(id))));
  return list.find((x) => x.id === id);
}
function depChain(t, st, seen) {
  seen = seen || new Set(); const out = [];
  for (const d of t.requires) {
    const s = st(d);
    if (s && s.status !== 'ready' && s.status !== 'update' && !seen.has(d)) { seen.add(d); out.push(...depChain(byId(d), st, seen), byId(d)); }
  }
  return out;
}

// ===================================================================== package manager health ============================
function aptProcs() {
  const res = [];
  try {
    for (const d of fs.readdirSync(E.proc)) {
      if (!/^\d+$/.test(d) || +d === process.pid) continue;
      try {
        const comm = fs.readFileSync(path.join(E.proc, d, 'comm'), 'utf8').trim();
        if (APT_PROCS.includes(comm)) res.push({ pid: +d, comm });
      } catch (e) {}
    }
  } catch (e) {}
  return res;
}
async function dpkgState() {
  const audit = (await sh('dpkg --audit 2>&1')).out.trim();
  let updates = [];
  try { updates = fs.readdirSync(E.dpkgUpdates).filter((f) => /^\d+$/.test(f) || f.startsWith('tmp.i')); } catch (e) {}
  const ok = !audit && updates.length === 0;
  return { ok, audit, updates, summary: [audit, updates.length ? 'Unfinished dpkg updates: ' + updates.join(', ') : ''].filter(Boolean).join('\n') };
}
async function ensureAptHealthy(job) {
  let st = await dpkgState();
  if (st.ok) return { ok: true };
  job.log('Package manager is in an interrupted state:\n' + st.summary);
  job.progress({ phase: 'recovering', text: 'Checking package manager', percent: null });
  let procs = aptProcs();
  if (procs.length) {
    job.log('Another apt/dpkg process is running (' + procs.map((p) => p.comm + ' ' + p.pid).join(', ') + '). Waiting for it; it is not stopped.');
    const end = Date.now() + E.waitMs;
    while (aptProcs().length && Date.now() < end) await sleep(1000);
    procs = aptProcs();
    if (procs.length) return { ok: false, message: 'Another package operation is still running (' + procs.map((p) => p.comm + ' ' + p.pid).join(', ') + '). Wait until it finishes, then retry.' };
    st = await dpkgState(); if (st.ok) return { ok: true };
  }
  job.log('No other apt/dpkg process is running. Safe recovery: dpkg --configure -a');
  job.progress({ phase: 'recovering', text: 'Repairing interrupted installation', percent: null });
  const r1 = await runLogged('dpkg --configure -a --force-confold', job, 15 * 60 * 1000);
  job.log('Checking dependencies: apt-get -f install');
  const r2 = await runLogged(APT + ' -f install', job, 15 * 60 * 1000);
  st = await dpkgState();
  if (st.ok) { job.log('Package manager recovered.'); return { ok: true, recovered: true }; }
  return { ok: false, message: 'The package manager could not be repaired.\n' + explain(r1.out + '\n' + r2.out) + (st.summary ? '\n' + st.summary : '') };
}

// ===================================================================== job queue =========================================
const jobs = []; let running = null; const listeners = { state: new Set(), log: new Set() }; const lastLogs = new Map(); let emitTimer = null;
function emitState(now) {
  if (now) { clearTimeout(emitTimer); emitTimer = null; listeners.state.forEach((f) => f()); return; }
  if (!emitTimer) emitTimer = setTimeout(() => { emitTimer = null; listeners.state.forEach((f) => f()); }, 250);
}
function jobsView() {
  const o = {}; let pos = 0;
  for (const j of jobs) {
    o[j.id] = Object.assign({ state: j.state, kind: j.kind }, j.prog, j.state === 'waiting' ? { position: ++pos } : {});
  }
  return o;
}
function submit(kind, id, opts, onDone) {
  const key = id || '*';
  if (jobs.some((j) => j.id === key)) return { duplicate: true };
  const job = {
    kind, id: key, opts: opts || {}, onDone, state: 'waiting', prog: { phase: 'waiting' }, logs: [],
    log(l) { this.logs.push(l); if (this.logs.length > 500) this.logs.shift(); listeners.log.forEach((f) => f(this.id, l)); },
    progress(p) { Object.assign(this.prog, p); emitState(false); }
  };
  jobs.push(job); emitState(true); pump();
  return { queued: true };
}
function cancel(id) {
  const i = jobs.findIndex((j) => j.id === id && j.state === 'waiting');
  if (i >= 0) { jobs.splice(i, 1); emitState(true); return true; }
  return false;
}
async function pump() {
  if (running) return;
  const job = jobs.find((j) => j.state === 'waiting');
  if (!job) return;
  running = job; job.state = 'running'; job.prog = { phase: 'preparing', text: 'Starting' }; emitState(true);
  try { fs.mkdirSync(E.state, { recursive: true }); fs.writeFileSync(path.join(E.state, 'operation.json'), JSON.stringify({ id: job.id, kind: job.kind, started: Date.now() })); } catch (e) {}
  let res;
  try { res = await ops[job.kind](job.id === '*' ? null : job.id, job.opts, job); }
  catch (e) { res = { ok: false, message: String((e && e.message) || e) }; }
  job.result = res; lastLogs.set(job.id, job.logs.slice());
  const i = jobs.indexOf(job); if (i >= 0) jobs.splice(i, 1);
  running = null;
  try { fs.unlinkSync(path.join(E.state, 'operation.json')); } catch (e) {}
  listeners.state.forEach((f) => f());
  if (job.onDone) job.onDone(res);
  pump();
}
function interruptedOperation() {
  try { return JSON.parse(fs.readFileSync(path.join(E.state, 'operation.json'), 'utf8')); } catch (e) { return null; }
}
function clearInterrupted() { try { fs.unlinkSync(path.join(E.state, 'operation.json')); } catch (e) {} }

// ===================================================================== progress helpers ==================================
class Meter {
  constructor(job, phase, text) { this.job = job; this.phase = phase; this.text = text; this.s = []; }
  update(done, total) {
    const now = Date.now(); this.s.push([now, done]);
    while (this.s.length > 1 && now - this.s[0][0] > 4000) this.s.shift();
    let speed = null;
    if (this.s.length > 1) { const dt = (now - this.s[0][0]) / 1000; if (dt >= 1) speed = Math.max(0, (done - this.s[0][1]) / dt); }
    const percent = total > 0 ? Math.min(100, (done / total) * 100) : null;
    const eta = speed && speed > 1000 && total > 0 && done <= total ? (total - done) / speed : null;
    this.job.progress({ phase: this.phase, text: this.text, done, total: total > 0 ? total : null, speed, eta, percent });
  }
}
function toBytes(n, u) { const v = parseFloat(String(n).replace(/,/g, '')); return Math.round(v * ({ B: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }[u] || 1)); }
function parseSim(out) {
  const inst = (out.match(/^Inst /gm) || []).length;
  const m = /Need to get ([\d.,]+)\s*([kMGT]?B)(?:\/([\d.,]+)\s*([kMGT]?B))? of archives/.exec(out);
  return { inst, need: m ? toBytes(m[1], m[2]) : 0, total: m ? (m[3] ? toBytes(m[3], m[4]) : toBytes(m[1], m[2])) : 0 };
}
function explain(out) {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  const errs = lines.filter((l) => /^E: |^dpkg: error|^dpkg: dependency problems|^Errors were encountered/.test(l));
  return (errs.length ? errs : lines).slice(-5).join('\n');
}
function dirSizes(dir) {
  const m = new Map();
  try { for (const f of fs.readdirSync(dir)) { try { const s = fs.statSync(path.join(dir, f)); if (s.isFile()) m.set(f, s.size); } catch (e) {} } } catch (e) {}
  return m;
}
async function runLogged(cmd, job, ms, extra) {
  job.log('$ ' + cmd.replace(/ -o [A-Za-z:]+=\S+/g, ''));
  let buf = '';
  return sh(cmd, Object.assign({ timeout: ms || 30 * 60 * 1000, onData: (c) => {
    buf += c.replace(/\r/g, '\n'); const parts = buf.split('\n'); buf = parts.pop(); parts.forEach((l) => l.trim() && job.log(l));
  } }, extra || {}));
}

// ===================================================================== apt flow ==========================================
async function refreshLists(job) {
  const fresh = await sh("find /var/lib/apt/lists -maxdepth 1 -name '*Packages*' -mmin -1440 2>/dev/null | head -n1");
  if (fresh.out.trim()) return true;
  job.progress({ phase: 'preparing', text: 'Updating package lists', percent: null });
  job.log('Package lists are missing or older than a day: updating them...');
  const r = await runLogged(APT + ' update', job, 10 * 60 * 1000);
  if (r.code === 0) return true;
  const have = await sh('ls /var/lib/apt/lists 2>/dev/null | grep -q Packages && echo y');
  if (have.out.trim() === 'y') { job.log('Could not update package lists (offline?). Using the existing lists.'); return true; }
  return false;
}
/** Download (with real byte progress) then install (with apt's own percentage). mode: 'install' | 'reinstall' | 'upgrade' */
async function aptInstall(pkgs, job, mode, label) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const health = await ensureAptHealthy(job);
    if (!health.ok) return health.message;
    if (!(await refreshLists(job))) return 'No package lists and no network: cannot install. Connect to the internet and retry.';
    const flag = mode === 'reinstall' ? '--reinstall ' : mode === 'upgrade' ? '--only-upgrade ' : '';
    const list = pkgs.map(q).join(' ');
    const sim = await sh(APT + ' -s install --no-install-recommends ' + flag + list + ' 2>&1');
    if (sim.code !== 0) return explain(sim.out);
    const { inst, need } = parseSim(sim.out);
    if (inst === 0 && mode !== 'reinstall') { job.log('Nothing to install: ' + pkgs.join(', ') + ' already satisfied.'); return null; }

    if (need > 0) {
      job.progress({ phase: 'downloading', text: label, done: 0, total: need, percent: 0, speed: null, eta: null });
      const part = path.join(E.archives, 'partial'); const base = dirSizes(E.archives);
      const meter = new Meter(job, 'downloading', label);
      const timer = setInterval(() => {
        let done = 0;
        for (const [f, s] of dirSizes(part)) done += s;
        for (const [f, s] of dirSizes(E.archives)) if (f.endsWith('.deb') && base.get(f) !== s) done += s;
        meter.update(done, need);
      }, 700);
      const d = await runLogged(APT + ' install --download-only --no-install-recommends ' + flag + list, job, 45 * 60 * 1000);
      clearInterval(timer);
      if (d.code !== 0) { const e = explain(d.out); if (/dpkg was interrupted/.test(e) && attempt === 0) continue; return e; }
      meter.update(need, need);
      job.log('Download complete.');
    }
    job.progress({ phase: 'installing', text: label, percent: 0, speed: null, eta: null, done: null, total: null });
    const r = await runLogged('exec ' + APT + ' -o APT::Status-Fd=3 install --no-install-recommends ' + flag + list, job, 45 * 60 * 1000, {
      fd3: (chunk) => { for (const l of chunk.split('\n')) { const m = /^pmstatus:([^:]*):([\d.]+):(.*)$/.exec(l); if (m) job.progress({ phase: 'installing', percent: parseFloat(m[2]), text: m[3] || label }); } }
    });
    if (r.code === 0) return null;
    const e = explain(r.out);
    if (/dpkg was interrupted/.test(e) && attempt === 0) continue;
    return e;
  }
  return 'The package manager stayed interrupted after recovery.';
}

// ===================================================================== per-method install ================================
async function ensureLibs(job) {            // runtime libraries .NET / PowerShell need (shared, installed once)
  const pick = async (re) => { const r = await sh("apt-cache search --names-only '" + re + "' | awk '{print $1}' | sort -V | tail -n1"); return r.out.trim(); };
  const want = ['ca-certificates', 'zlib1g', await pick('^libicu[0-9]+$'), (await pick('^libssl3t64$')) || (await pick('^libssl3$'))].filter(Boolean);
  const missing = [];
  for (const p of want) if ((await sh('dpkg -s ' + q(p) + ' >/dev/null 2>&1 && echo y')).out.trim() !== 'y') missing.push(p);
  if (!missing.length) return null;
  job.log('Installing runtime libraries: ' + missing.join(', '));
  return aptInstall(missing, job, 'install', 'Runtime libraries');
}
async function ensureCmd(cmd, pkg, job) {
  if ((await sh('command -v ' + cmd)).out.trim()) return null;
  job.log(cmd + ' is needed: installing ' + pkg);
  return aptInstall([pkg], job, 'install', pkg);
}
async function vendorInstall(t, job) {
  const v = vendors.V[t.vendor]; const dir = vendors.dirOf(t.vendor);
  for (const n of v.needs || []) { const e = await ensureCmd(n, n, job); if (e) return e; }
  if (v.libs) { const e = await ensureLibs(job); if (e) return e; }
  fs.mkdirSync(vendors.ROOT, { recursive: true });
  if (v.script) {                                    // .NET: Microsoft's installer verifies the archive itself
    const file = path.join(vendors.DL, 'dotnet-install.sh');
    job.progress({ phase: 'preparing', text: 'Fetching Microsoft installer', percent: null });
    await vendors.download('https://dot.net/v1/dotnet-install.sh', file);
    job.log('Running the official dotnet-install script (channel LTS, arm64).');
    job.progress({ phase: 'downloading', text: 'Microsoft .NET SDK', percent: null, done: null, total: null, speed: null, eta: null });
    const r = await runLogged('bash ' + q(file) + ' --channel LTS --architecture arm64 --install-dir ' + q(dir) + ' --no-path', job, 45 * 60 * 1000);
    if (r.code !== 0) return explain(r.out);
  } else {
    job.progress({ phase: 'preparing', text: 'Looking up the official release', percent: null });
    let rel;
    try { rel = await v.resolve(); } catch (e) { return 'Cannot find the official release: ' + e.message; }
    job.log('Official release: ' + t.name + ' ' + rel.version + '\n' + rel.url);
    const file = path.join(vendors.DL, path.basename(new URL(rel.url).pathname));
    const meter = new Meter(job, 'downloading', t.name + ' ' + rel.version);
    let got;
    try { got = await vendors.download(rel.url, file, (d, tot) => meter.update(d, tot)); } catch (e) { return 'Download failed: ' + e.message; }
    if (got.sha256 !== rel.sha256) { try { fs.unlinkSync(file); } catch (e) {} return 'Checksum mismatch: expected ' + rel.sha256 + ', got ' + got.sha256 + '. The file was deleted and nothing was installed.'; }
    job.log('Checksum verified (sha256).');
    job.progress({ phase: 'installing', text: 'Extracting ' + t.name, percent: null, speed: null, eta: null, done: null, total: null });
    const xt = dir + '.extract', old = dir + '.old';
    const unpack = rel.kind === 'zip' ? 'unzip -q ' + q(file) + ' -d ' + q(xt) : 'tar -xzf ' + q(file) + ' -C ' + q(xt);
    const script = [
      'set -e', 'rm -rf ' + q(xt) + ' ' + q(old), 'mkdir -p ' + q(xt), unpack,
      rel.strip
        ? 'top=$(ls -A ' + q(xt) + '); [ "$(printf "%s\\n" "$top" | wc -l)" = 1 ] && [ -d ' + q(xt) + '/"$top" ] || { echo "unexpected archive layout" >&2; exit 1; }; src=' + q(xt) + '/"$top"'
        : 'src=' + q(xt),
      '[ ! -d ' + q(dir) + ' ] || mv ' + q(dir) + ' ' + q(old),
      'mv "$src" ' + q(dir), 'rm -rf ' + q(old) + ' ' + q(xt)
    ].join('\n');
    const r = await sh(script);
    if (r.code !== 0) { await sh('rm -rf ' + q(xt)); return 'Extraction failed: ' + r.out.trim().split('\n').slice(-3).join('\n'); }
    for (const c of rel.chmod || []) await sh('chmod +x ' + q(path.join(dir, c)));
    try { fs.unlinkSync(file); } catch (e) {}
  }
  fs.mkdirSync(vendors.BIN, { recursive: true });
  for (const b of v.bins) await sh('ln -sf ' + q(path.join(dir, b.rel)) + ' ' + q(path.join(vendors.BIN, b.name)));
  return null;
}
async function installOne(t, st, job) {
  if (t.vendor) return vendorInstall(t, job);
  if (t.managed === 'npm') {
    job.progress({ phase: 'installing', text: t.name, percent: null, speed: null, eta: null, done: null, total: null });
    const r = await runLogged('npm install -g ' + q(t.npm), job);
    return r.code === 0 ? null : explain(r.out);
  }
  return aptInstall(t.apt, job, st && st.status === 'repair' ? 'reinstall' : 'install', t.name);
}
async function verifyTool(t, job, okMsg) {
  job.progress({ phase: 'verifying', text: 'Checking that ' + t.name + ' runs', percent: null, speed: null, eta: null, done: null, total: null });
  const st = await detectOne(t.id);
  if (st && (st.status === 'ready' || st.status === 'update')) return { ok: true, message: okMsg + (st.version ? ' (v' + st.version + ')' : '') };
  return { ok: false, message: (st && st.verifyOut) || 'The tool did not pass verification after installation.' };
}

// ===================================================================== operations ========================================
async function planInstall(id) {                   // read-only, immediate (not queued)
  const t = byId(id); const st = await detectOne(id);
  if (st.status === 'ready' || st.status === 'update') return { already: true, message: t.name + ' is already installed (v' + st.version + '). Nothing was downloaded.' };
  if (st.status === 'unsupported') return { unsupported: true, message: st.reason };
  const deps = depChain(t, (d) => lastStates.get(d));
  if (deps.length) return { needsDeps: deps.map((d) => ({ id: d.id, name: d.name })) };
  return { proceed: true };
}
const ops = {
  async install(id, opts, job) {
    const t = byId(id); const st = await detectOne(id);
    if (st.status === 'ready' || st.status === 'update') return { ok: true, message: t.name + ' is already installed (v' + st.version + '). Nothing was downloaded.' };
    if (st.status === 'unsupported') return { ok: false, message: st.reason };
    const deps = depChain(t, (d) => lastStates.get(d));
    if (deps.length && !opts.withDeps) return { needsDeps: deps.map((d) => ({ id: d.id, name: d.name })) };
    for (const d of deps) {
      job.log('Installing dependency: ' + d.name);
      const ds = lastStates.get(d.id);
      const e = await installOne(d, ds, job);
      if (e) return { ok: false, message: d.name + ' failed:\n' + e };
      const f = await verifyTool(d, job, d.name + ' ready'); if (!f.ok) return { ok: false, message: d.name + ' did not verify: ' + f.message };
    }
    const e = await installOne(t, st, job);
    if (e) return { ok: false, message: e };
    return verifyTool(t, job, t.name + ' is ready');
  },
  async repair(id, opts, job) {
    const t = byId(id); vcache.delete(id);
    if (!t.vendor && t.managed !== 'npm') { const h = await ensureAptHealthy(job); if (!h.ok) return { ok: false, message: h.message }; }
    const e = await installOne(t, { status: 'repair' }, job);
    return e ? { ok: false, message: e } : verifyTool(t, job, t.name + ' repaired');
  },
  async update(id, opts, job) {
    const t = byId(id); vcache.delete(id);
    if (t.vendor) {
      if (!vendors.V[t.vendor].script) {
        job.progress({ phase: 'preparing', text: 'Checking for a newer release', percent: null });
        let rel; try { rel = await vendors.V[t.vendor].resolve(); } catch (e) { return { ok: false, message: 'Cannot check: ' + e.message }; }
        const cur = (await detectOne(id)).version;
        if (cur && cur === rel.version) return { ok: true, message: t.name + ' is already the latest (v' + cur + ').' };
      }
      const e = await vendorInstall(t, job); return e ? { ok: false, message: e } : verifyTool(t, job, t.name + ' updated');
    }
    if (t.managed === 'npm') {
      job.progress({ phase: 'installing', text: t.name, percent: null });
      const r = await runLogged('npm install -g ' + q(t.npm + '@latest'), job);
      return r.code === 0 ? verifyTool(t, job, t.name + ' updated') : { ok: false, message: explain(r.out) };
    }
    const e = await aptInstall(t.apt, job, 'upgrade', t.name);
    return e ? { ok: false, message: e } : verifyTool(t, job, t.name + ' updated');
  },
  async uninstall(id, opts, job) {
    const t = byId(id);
    if (t.vendor) {
      await sh('rm -rf ' + q(vendors.dirOf(t.vendor)) + ' ' + vendors.linksOf(t.vendor).map(q).join(' '));
      await detectOne(id); return { ok: true, message: t.name + ' removed' };
    }
    if (t.managed === 'npm') { const r = await runLogged('npm uninstall -g ' + q(t.npm), job); await detectOne(id); return r.code === 0 ? { ok: true, message: t.name + ' removed' } : { ok: false, message: explain(r.out) }; }
    const h = await ensureAptHealthy(job); if (!h.ok) return { ok: false, message: h.message };
    const pk = t.apt.filter((p) => !SHARED_PKGS.includes(p));
    job.progress({ phase: 'installing', text: 'Removing ' + t.name, percent: null });
    const r = await runLogged(APT + ' remove ' + pk.map(q).join(' '), job);
    await detectOne(id);
    return r.code === 0 ? { ok: true, message: t.name + ' removed' } : { ok: false, message: explain(r.out) };
  },
  async updateLists(id, opts, job) {
    const h = await ensureAptHealthy(job); if (!h.ok) return { ok: false, message: h.message };
    job.progress({ phase: 'preparing', text: 'Updating package lists', percent: null });
    const r = await runLogged(APT + ' update', job, 10 * 60 * 1000);
    return r.code === 0 ? { ok: true, message: 'Package lists updated.' } : { ok: false, message: explain(r.out) };
  }
};
async function previewUninstall(id) {              // read-only, immediate (not queued)
  const t = byId(id);
  if (t.base) return { blocked: t.name + ' is part of the base system and is not removed here.' };
  if (t.vendor) return { confirm: { id, name: t.name, packages: [vendors.dirOf(t.vendor) + ' (folder)'].concat(vendors.linksOf(t.vendor).map((l) => l + ' (link)')), affected: affectedBy(id, []) } };
  if (t.managed === 'npm') return { confirm: { id, name: t.name, packages: [t.npm + ' (npm global)'], affected: [] } };
  const pk = t.apt.filter((p) => !SHARED_PKGS.includes(p));
  const sim = await sh(APT + ' -s remove ' + pk.map(q).join(' ') + ' 2>/dev/null');
  const removed = uniq((sim.out.match(/^Remv (\S+)/gm) || []).map((l) => l.split(' ')[1]));
  if (removed.length) {
    const ess = await sh("dpkg-query -W -f='${Package} ${Essential}\\n' " + removed.map(q).join(' ') + ' 2>/dev/null | grep " yes$"');
    if (ess.out.trim()) return { blocked: 'Removing this would also remove essential system packages (' + ess.out.trim().replace(/ yes/g, '') + '). Cancelled.' };
  }
  return { confirm: { id, name: t.name, packages: removed.length ? removed : pk, affected: affectedBy(id, removed) } };
}
function affectedBy(id, removed) {
  return CATALOG.filter((x) => x.id !== id && lastStates.get(x.id) && ['ready', 'update'].includes(lastStates.get(x.id).status) &&
    ((x.apt[0] && removed.includes(x.apt[0])) || x.requires.includes(id))).map((x) => x.name);
}
async function details(id) {
  const t = byId(id); const st = await detectOne(id);
  const equiv = t.vendor ? 'official ' + t.name + ' release -> ' + vendors.dirOf(t.vendor) : t.managed === 'npm' ? 'npm install -g ' + t.npm : 'apt install ' + t.apt.join(' ');
  return Object.assign({}, st, { realpath: st.path ? realOf(st.path) : null, terminalEquivalent: equiv, log: (lastLogs.get(id) || []).slice(-60) });
}

module.exports = {
  CATALOG, detectAll, detectOne, fingerprint, submit, cancel, jobsView, planInstall, previewUninstall, details, interruptedOperation, clearInterrupted,
  onState: (f) => listeners.state.add(f), onLog: (f) => listeners.log.add(f), dpkgState, ensureAptHealthy, aptProcs,
  _t: { parseDpkg, parsePolicy, parseBins, parseVersion, elfArch, parseSim, explain, toBytes }
};
