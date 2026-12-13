'use strict';
/**
 * Official ARM64 install routes for software that Debian's archive does not (or only very old) provide.
 * Every route: official URL -> published sha256 (or the vendor installer that verifies it) -> /usr/local/lib/vscoderoid/<id>
 * -> symlinks in /usr/local/bin (so the terminal sees it at once). Nothing is installed if the checksum is missing or wrong.
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const ROOT = process.env.VSC_VENDOR_ROOT || '/usr/local/lib/vscoderoid';
const BIN = process.env.VSC_BIN_DIR || '/usr/local/bin';
const DL = process.env.VSC_DL_DIR || '/root/.vscoderoid/downloads';
const UA = { 'User-Agent': 'vscoderoid-tools', Accept: '*/*' };

function get(url, opts, depth) {
  opts = opts || {}; depth = depth || 0;
  return new Promise((resolve, reject) => {
    if (depth > 6) return reject(new Error('Too many redirects: ' + url));
    if (opts.signal && opts.signal.aborted) return reject(new Error('cancelled'));
    const mod = url.startsWith('http://') ? http : https;
    const req = mod.get(url, { headers: Object.assign({}, UA, opts.headers || {}), method: opts.method || 'GET' }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume(); return resolve(get(new URL(res.headers.location, url).toString(), opts, depth + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' for ' + url)); }
      resolve(res);
    });
    if (opts.signal) opts.signal.addEventListener('abort', () => req.destroy(new Error('cancelled')), { once: true });
    req.setTimeout(30000, () => req.destroy(new Error('Timeout: ' + url)));
    req.on('error', reject);
  });
}
/** Size in bytes from the server, without downloading (null if the server does not say). */
async function headSize(url) {
  try { const res = await get(url, { headers: { Range: 'bytes=0-0' } }); const cr = /\/(\d+)$/.exec(res.headers['content-range'] || ''); const n = cr ? +cr[1] : parseInt(res.headers['content-length'] || '0', 10); res.destroy(); return n > 1 ? n : null; }
  catch (e) { return null; }
}
async function text(url, opts) {
  const res = await get(url, opts);
  return new Promise((ok, bad) => { let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => ok(s)); res.on('error', bad); });
}
async function json(url, opts) { return JSON.parse(await text(url, opts)); }

/** Streams to disk, hashing on the fly. onProgress(done, total|0). */
async function download(url, dest, onProgress, signal) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await get(url, { signal });
  const total = parseInt(res.headers['content-length'] || '0', 10);
  const hash = crypto.createHash('sha256'); const hash1 = crypto.createHash('sha1'); let done = 0;
  await new Promise((ok, bad) => {
    const out = fs.createWriteStream(dest);
    res.on('data', (d) => { hash.update(d); hash1.update(d); done += d.length; onProgress && onProgress(done, total); });
    res.on('error', bad); out.on('error', bad); out.on('finish', ok); res.pipe(out);
    if (signal) signal.addEventListener('abort', () => { res.destroy(new Error('cancelled')); out.destroy(); }, { once: true });
  });
  return { sha256: hash.digest('hex'), sha1: hash1.digest('hex'), bytes: done };
}

const sha = (s) => { const m = /\b([0-9a-fA-F]{64})\b/.exec(s || ''); return m ? m[1].toLowerCase() : null; };
const shaFor = (s, file) => { for (const l of String(s).split('\n')) if (l.includes(file) && sha(l)) return sha(l); return null; };

// ---- resolvers: return {version, url, sha256, kind: 'zip'|'tgz', strip} ---------------------------------------------------
const V = {
  dart: {
    bins: [{ name: 'dart', rel: 'bin/dart' }], needs: ['unzip'],
    async resolve() {
      const v = (await json('https://storage.googleapis.com/dart-archive/channels/stable/release/latest/VERSION')).version;
      const url = 'https://storage.googleapis.com/dart-archive/channels/stable/release/' + v + '/sdk/dartsdk-linux-arm64-release.zip';
      const s = sha(await text(url + '.sha256sum'));
      if (!s) throw new Error('Dart publishes no checksum for this build');
      return { version: v, url, sha256: s, kind: 'zip', strip: 1 };
    }
  },
  powershell: {
    bins: [{ name: 'pwsh', rel: 'pwsh' }], needs: [], libs: true,
    async resolve() {
      const r = await json('https://api.github.com/repos/PowerShell/PowerShell/releases/latest');
      const ver = r.tag_name.replace(/^v/, ''); const file = 'powershell-' + ver + '-linux-arm64.tar.gz';
      const a = r.assets.find((x) => x.name === file), h = r.assets.find((x) => x.name === 'hashes.sha256');
      if (!a || !h) throw new Error('Release ' + ver + ' has no linux-arm64 archive or checksum file');
      const s = shaFor(await text(h.browser_download_url), file);
      if (!s) throw new Error('No checksum for ' + file);
      return { version: ver, url: a.browser_download_url, sha256: s, kind: 'tgz', strip: 0, chmod: ['pwsh'] };
    }
  },
  julia: {
    bins: [{ name: 'julia', rel: 'bin/julia' }], needs: [],
    async resolve() {
      const all = await json('https://julialang-s3.julialang.org/bin/versions.json');
      const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
      const vs = Object.keys(all).filter((k) => all[k].stable && /^\d+\.\d+\.\d+$/.test(k)).sort(cmp).reverse();
      for (const v of vs) {
        const f = (all[v].files || []).find((x) => x.triplet === 'aarch64-linux-gnu' && x.kind === 'archive' && /\.tar\.gz$/.test(x.url));
        if (f && f.sha256) return { version: v, url: f.url, sha256: f.sha256.toLowerCase(), kind: 'tgz', strip: 1 };
      }
      throw new Error('No stable Julia release for aarch64-linux-gnu found');
    }
  },
  kotlin: {
    bins: [{ name: 'kotlinc', rel: 'bin/kotlinc' }, { name: 'kotlin', rel: 'bin/kotlin' }], needs: ['unzip'],
    async resolve() {
      const r = await json('https://api.github.com/repos/JetBrains/kotlin/releases/latest');
      const ver = r.tag_name.replace(/^v/, ''); const file = 'kotlin-compiler-' + ver + '.zip';
      const a = r.assets.find((x) => x.name === file), h = r.assets.find((x) => x.name === file + '.sha256');
      if (!a || !h) throw new Error('Kotlin ' + ver + ' publishes no checksum for the compiler archive');
      const s = sha(await text(h.browser_download_url));
      if (!s) throw new Error('Unreadable checksum for ' + file);
      return { version: ver, url: a.browser_download_url, sha256: s, kind: 'zip', strip: 1 };
    }
  },
  x86libs: { bins: [], custom: true },
  codex: {
    bins: [{ name: 'codex', rel: 'codex-aarch64-unknown-linux-musl' }], needs: [],
    async resolve() {                       // standalone static arm64 binary; checksum = the SHA-256 digest GitHub records for the asset
      const r = await json('https://api.github.com/repos/openai/codex/releases/latest');
      const file = 'codex-aarch64-unknown-linux-musl.tar.gz';
      const a = r.assets.find((x) => x.name === file);
      if (!a) throw new Error('Release ' + r.tag_name + ' has no ' + file);
      const m = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
      if (!m) throw new Error('GitHub published no SHA-256 digest for ' + file + '; refusing to install an unverified binary');
      return { version: r.tag_name.replace(/^(rust-)?v/, ''), url: a.browser_download_url, sha256: m[1].toLowerCase(), kind: 'tgz', strip: 0, chmod: ['codex-aarch64-unknown-linux-musl'] };
    }
  },
  androidsdk: {
    bins: [{ name: 'sdkmanager', rel: 'cmdline-tools/latest/bin/sdkmanager' }, { name: 'avdmanager', rel: 'cmdline-tools/latest/bin/avdmanager' }], needs: ['unzip'],
    async resolve() {                       // Google's own repository index; it publishes SHA-1 for each archive
      const xml = await text('https://dl.google.com/android/repository/repository2-3.xml');
      return parseAndroidCmdline(xml);
    }
  },
  deno: {
    bins: [{ name: 'deno', rel: 'deno' }], needs: ['unzip'],
    async resolve() {
      const r = await json('https://api.github.com/repos/denoland/deno/releases/latest');
      const file = 'deno-aarch64-unknown-linux-gnu.zip';
      const a = r.assets.find((x) => x.name === file), h = r.assets.find((x) => x.name === file + '.sha256sum');
      if (!a || !h) throw new Error('Deno ' + r.tag_name + ' has no linux-arm64 archive or checksum');
      const s = sha(await text(h.browser_download_url)); if (!s) throw new Error('Unreadable checksum for ' + file);
      return { version: r.tag_name.replace(/^v/, ''), url: a.browser_download_url, sha256: s, kind: 'zip', strip: 0, chmod: ['deno'] };
    }
  },
  bun: {
    bins: [{ name: 'bun', rel: 'bun' }], needs: ['unzip'],
    async resolve() {
      const r = await json('https://api.github.com/repos/oven-sh/bun/releases/latest');
      const file = 'bun-linux-aarch64.zip';
      const a = r.assets.find((x) => x.name === file), h = r.assets.find((x) => x.name === 'SHASUMS256.txt');
      if (!a || !h) throw new Error('Bun ' + r.tag_name + ' has no linux-aarch64 archive or checksum list');
      const s = shaFor(await text(h.browser_download_url), file); if (!s) throw new Error('No checksum for ' + file);
      return { version: r.tag_name.replace(/^bun-v/, ''), url: a.browser_download_url, sha256: s, kind: 'zip', strip: 1, chmod: ['bun'] };
    }
  },
  uv: {
    bins: [{ name: 'uv', rel: 'uv' }, { name: 'uvx', rel: 'uvx' }], needs: [],
    async resolve() {
      const r = await json('https://api.github.com/repos/astral-sh/uv/releases/latest');
      const file = 'uv-aarch64-unknown-linux-gnu.tar.gz';
      const a = r.assets.find((x) => x.name === file), h = r.assets.find((x) => x.name === file + '.sha256');
      if (!a || !h) throw new Error('uv ' + r.tag_name + ' has no linux-arm64 archive or checksum');
      const s = sha(await text(h.browser_download_url)); if (!s) throw new Error('Unreadable checksum for ' + file);
      return { version: r.tag_name.replace(/^v/, ''), url: a.browser_download_url, sha256: s, kind: 'tgz', strip: 1 };
    }
  },
  // Microsoft's own installer script: downloads from Microsoft's CDN and verifies the archive checksum itself.
  dotnet: { bins: [{ name: 'dotnet', rel: 'dotnet' }], needs: [], libs: true, script: true }
};

function parseAndroidCmdline(xml) {
  const pk = /<remotePackage path="cmdline-tools;latest">([\s\S]*?)<\/remotePackage>/.exec(xml);
  if (!pk) throw new Error('cmdline-tools;latest not found in the Android repository index');
  const rev = /<revision><major>(\d+)<\/major>(?:<minor>(\d+)<\/minor>)?/.exec(pk[1]);
  for (const a of pk[1].split('<archive>').slice(1)) {
    if (!/<host-os>linux<\/host-os>/.test(a)) continue;
    const u = /<url>([^<]+)<\/url>/.exec(a), c = /<checksum type="sha1">([0-9a-f]{40})<\/checksum>/i.exec(a);
    if (!u || !c) continue;
    return { version: rev ? rev[1] + (rev[2] ? '.' + rev[2] : '') : 'latest', url: 'https://dl.google.com/android/repository/' + u[1], sha1: c[1].toLowerCase(), kind: 'zip', strip: 1, nest: 'cmdline-tools/latest', chmod: ['cmdline-tools/latest/bin/sdkmanager', 'cmdline-tools/latest/bin/avdmanager'] };
  }
  throw new Error('No linux archive with a SHA-1 checksum for cmdline-tools');
}
function dirOf(id) { return path.join(ROOT, id); }
function linksOf(id) { return V[id].bins.map((b) => path.join(BIN, b.name)); }
const isVendor = (id) => !!V[id];

module.exports = { parseAndroidCmdline, V, isVendor, get, text, json, download, headSize, dirOf, linksOf, ROOT, BIN, DL };
