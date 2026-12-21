// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine test — headless Electron harness for the renderer engine (app:// + COOP/COEP).
// Run: app\node_modules\.bin\electron.cmd tests\engine\run-renderer-test.cjs
'use strict';

const { app, BrowserWindow, protocol } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { prepareFixtures } = require('./prepare.cjs');
const { normWords, wordOverlap } = require('./text-compare.cjs');

const REF_FILE = require('path').join(__dirname, '..', 'fixtures', 'sample_fa.txt');
const TIMEOUT_MS = 300000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.onnx': 'application/octet-stream',
  '.tpar': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.tzf': 'application/octet-stream',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const fx = prepareFixtures();
const refText = fs.readFileSync(REF_FILE, 'utf8').trim();
const failures = [];
let finished = false;

function check(cond, msg) {
  if (!cond) failures.push(msg);
  return cond;
}

function similarity(text) {
  const a = normWords(refText);
  const b = normWords(text || '');
  const { hit, ratio, refWords, hypWords } = wordOverlap(a, b);
  return { hit, refWords, hypWords, ratio: Math.round(ratio * 1000) / 1000, percent: Math.round(ratio * 1000) / 10 };
}

function finish(payload, code) {
  if (finished) return;
  finished = true;
  payload.ok = code === 0 && failures.length === 0;
  payload.failures = failures;
  try {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } catch {}
  app.exit(payload.ok ? 0 : 1);
}

function resolveFile(pathname) {
  if (pathname === '/' || pathname === '/test.html') return path.join(__dirname, 'page.html');
  if (pathname === '/test-csp.html') return path.join(__dirname, 'page-csp.html');
  if (pathname === '/test.js') return path.join(__dirname, 'page.js');
  if (pathname === '/ref.txt') return REF_FILE;
  if (pathname.startsWith('/fixture/')) return path.join(fx.root, 'tests', 'fixtures', path.basename(pathname));
  if (pathname.startsWith('/engine/')) return path.join(fx.rendererDir, 'engine', path.basename(pathname));
  if (pathname.startsWith('/vendor/')) return path.join(fx.vendorDir, path.basename(pathname));
  if (pathname.startsWith('/models/')) return path.join(fx.modelsDir, path.basename(pathname));
  // dev layout: vendor dir as shipped (wasm plain, aux files only as .gz) and a gzip-compressed model
  if (pathname.startsWith('/vendor-gz/')) return path.join(fx.appDir, 'vendor', path.basename(pathname));
  if (pathname === '/models-gz/fa.tzf') return path.join(fx.appDir, 'assets', 'models', 'fa.tzf.gz');
  return null;
}

function handleAppRequest(request) {
  try {
    const u = new URL(request.url);
    if (u.hostname !== 'goftar') return new Response('wrong host', { status: 404 });
    const pathname = decodeURIComponent(u.pathname);
    const file = resolveFile(pathname);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('not found: ' + pathname, { status: 404 });
    const data = fs.readFileSync(file);
    const headers = {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': String(data.length),
      'cache-control': 'no-store',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
      'cross-origin-resource-policy': 'same-origin',
    };
    return new Response(new Uint8Array(data), { status: 200, headers });
  } catch (err) {
    return new Response('error: ' + (err && err.message), { status: 500 });
  }
}

function runPage(url) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      width: 900,
      height: 600,
      webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      try { win.destroy(); } catch {}
      fn(val);
    };
    win.webContents.on('console-message', (...a) => {
      const msg = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0].message : a[2];
      process.stderr.write(`[page ${url}] ${msg}\n`);
    });
    win.webContents.on('render-process-gone', (_e, d) => done(reject, new Error('renderer process gone: ' + JSON.stringify(d))));
    win.webContents.on('did-fail-load', (_e, code, desc) => done(reject, new Error(`did-fail-load ${code} ${desc}`)));
    win.webContents.once('did-finish-load', async () => {
      try {
        const out = await win.webContents.executeJavaScript('window.__goftarTest', true);
        done(resolve, out);
      } catch (err) {
        done(reject, err);
      }
    });
    win.loadURL(url).catch(err => done(reject, err));
  });
}

// expectMulti: true (threads > 1), false (threads === 1); reduced: gz-layout pass that skips live/error checks.
function verifyRun(tag, r, { expectMulti, reduced = false, workerMode = null }) {
  if (!r || typeof r !== 'object') throw new Error(`${tag}: page returned no result`);
  if (r.ok === false) throw new Error(`${tag}: page error: ${r.error}`);
  const sim = similarity(r.file && r.file.text);
  const liveSim = reduced ? null : similarity(r.live && r.live.text);
  check(r.crossOriginIsolated === true, `${tag}: crossOriginIsolated must be true`);
  check(r.sharedArrayBuffer === true, `${tag}: SharedArrayBuffer missing`);
  if (expectMulti) check(r.threads > 1, `${tag}: expected multi-thread (threads > 1), got ${r.threads}`);
  else check(r.threads === 1, `${tag}: expected single thread, got ${r.threads}`);
  if (workerMode) check(r.workerMode === workerMode, `${tag}: workerMode ${r.workerMode} !== ${workerMode}`);
  check(sim.ratio >= 0.8, `${tag}: file similarity ${sim.percent}% < 80%`);
  check(r.file && r.file.textMatchesWords === true, `${tag}: text !== wordsToText(words)`);
  check(r.file && r.file.wordShapeOk === true, `${tag}: word shape invalid`);
  check(r.file && r.file.lang === 'fa', `${tag}: lang ${r.file && r.file.lang} !== fa`);
  check(r.file && r.file.events.commit >= 1, `${tag}: no commit events`);
  check(r.file && r.file.events.progress >= 1, `${tag}: no progress events`);
  check(r.progress && r.progress.count > 1 && r.progress.last && r.progress.last.ratio === 1, `${tag}: loadModel progress incomplete`);
  check(r.cachedLoadCallbacks === 0, `${tag}: cached loadModel fired progress`);
  check(r.wav && r.wav.size === r.wav.expected && r.wav.roundtripDelta <= 1, `${tag}: encodeWav16k / roundtrip mismatch`);
  check(Math.abs((r.pcm && r.pcm.seconds) - 7.63) < 0.05, `${tag}: decoded duration off (${r.pcm && r.pcm.seconds}s)`);
  check(r.lid && r.lid.lang === 'fa', `${tag}: LID expected fa, got ${JSON.stringify(r.lid)}`);
  check(r.afterDispose && r.afterDispose.detectLanguage === null && String(r.afterDispose.init).startsWith('rejected'), `${tag}: dispose checks failed`);
  if (!reduced) {
    check(String(r.errors && r.errors.badModelFile).startsWith('rejected'), `${tag}: bad model file did not reject`);
    check(String(r.errors && r.errors.badModelLive).startsWith('rejected'), `${tag}: bad model live did not reject`);
    check(String(r.errors && r.errors.badAudio).startsWith('rejected'), `${tag}: bad audio did not reject`);
    check(r.fileObjectInput && r.fileObjectInput.sameText === true && r.fileObjectInput.text === r.file.text, `${tag}: {name,data} input mismatch`);
    check(r.concurrent && r.concurrent.same === true, `${tag}: concurrent transcribeFile mismatch`);
    check(r.lidEarly && r.lidEarly.lang === 'fa', `${tag}: early LID expected fa, got ${JSON.stringify(r.lidEarly)}`);
    check(r.lidSilence === null && r.lidShort === null && r.lidEmpty === null, `${tag}: LID should return null for silence/short/empty`);
    check(r.live && r.live.lang === 'fa', `${tag}: live lang ${r.live && r.live.lang} !== fa`);
    check(r.live && r.live.textMatchesWords === true, `${tag}: live text !== wordsToText(words)`);
    check(r.live && r.live.wordCount > 0, `${tag}: live produced no words`);
    check(r.live && r.live.events.commit >= 1, `${tag}: live produced no commit events`);
    check(liveSim.ratio >= 0.7, `${tag}: live similarity ${liveSim.percent}% < 70%`);
    check(r.stopWithoutLive && r.stopWithoutLive.text === '' && r.liveRestart && r.liveRestart.lang === 'fa', `${tag}: stop/restart edge cases failed`);
  }
  const row = {
    threads: r.threads,
    plannedThreads: r.plannedThreads,
    workerMode: r.workerMode,
    crossOriginIsolated: r.crossOriginIsolated,
    initMs: r.initMs,
    loadMs: r.loadMs,
    progress: r.progress,
    fileMs: r.fileMs,
    file: { text: r.file.text, lang: r.file.lang, rtf: r.file.rtf, wordCount: r.file.wordCount, events: r.file.events, similarity: sim, refText },
    errors: r.errors,
    pcm: r.pcm,
    lid: r.lid,
    lidMs: r.lidMs,
  };
  if (!reduced) {
    row.liveMs = r.liveMs;
    row.live = { text: r.live.text, lang: r.live.lang, wordCount: r.live.wordCount, events: r.live.events, similarity: liveSim };
  }
  return row;
}

app.whenReady().then(async () => {
  const timer = setTimeout(() => {
    failures.push(`timeout after ${TIMEOUT_MS} ms`);
    finish({ error: 'timeout' }, 1);
  }, TIMEOUT_MS);
  try {
    protocol.handle('app', handleAppRequest);
    const multi = verifyRun('multi', await runPage('app://goftar/test.html'), { expectMulti: true, workerMode: 'url' });
    const single = verifyRun('single', await runPage('app://goftar/test.html?single=1'), { expectMulti: false, workerMode: 'url' });
    // dev layout: gzip-only vendor aux files + gzip model + Blob workers, single thread
    const singleGz = verifyRun('single-gz', await runPage('app://goftar/test.html?single=1&gz=1&blob=1'), { expectMulti: false, reduced: true, workerMode: 'blob' });
    // strict CSP (default-src 'self', no blob:): workers + helpers must load from same-origin URLs, multi-thread
    const cspMt = verifyRun('csp-multi', await runPage('app://goftar/test-csp.html?gz=1'), { expectMulti: true, reduced: true, workerMode: 'url' });
    clearTimeout(timer);
    finish({ refText, multi, single, singleGz, cspMt }, 0);
  } catch (err) {
    clearTimeout(timer);
    failures.push(String((err && err.stack) || err));
    finish({ error: String((err && err.message) || err) }, 1);
  }
});

app.on('window-all-closed', () => {});
