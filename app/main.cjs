// GoftarNevis — Electron main process (GPL-3.0-or-later)
'use strict';
const {
  app, BrowserWindow, protocol, net, ipcMain, dialog, shell, Tray, Menu, nativeImage,
  nativeTheme, session, powerMonitor, clipboard,
} = require('electron');
const fs = require('fs');
// Electron's fs treats any path containing ".asar" as an asar archive; original-fs reads T3's server.asar as plain bytes.
let OFS = fs;
try { OFS = require('original-fs'); } catch {}
const path = require('path');
const zlib = require('zlib');
const { pathToFileURL } = require('url');
const { createUpdater, DEFAULT_REPO } = require('./updater.cjs');

const APP_DIR = __dirname;
const APP_NAME = 'GoftarNevis';
const APP_TITLE = 'گفتارنویس';
const ICON_ICO = path.join(APP_DIR, 'assets', 'icon.ico');
const ICON_PNG = path.join(APP_DIR, 'assets', 'icon.png');
const RENDERER_DIR = path.join(APP_DIR, 'renderer');
const ARGV = process.argv.slice(1);
const HIDDEN_START = ARGV.includes('--hidden');
const CHECK_ONLY = ARGV.includes('--check-update');
const SCREENSHOT_ARG = ARGV.find((a) => a.startsWith('--screenshot='));
const SCREENSHOT_PATH = SCREENSHOT_ARG ? SCREENSHOT_ARG.slice('--screenshot='.length) : null;
const SIZE_ARG = ARGV.find((a) => a.startsWith('--size='));
const WIN_SIZE = SIZE_ARG ? SIZE_ARG.slice('--size='.length).split('x').map((n) => parseInt(n, 10)) : null;

app.setName(APP_NAME);
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
const USER_DATA = app.getPath('userData');
const MODELS_DIR = path.join(USER_DATA, 'models');
const VENDOR_RUNTIME_DIR = path.join(USER_DATA, 'runtime', 'vendor');
const LOG_DIR = path.join(USER_DATA, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'main.log');
const META_FILE = path.join(MODELS_DIR, '.meta.json');
const BOOTSTRAP_MARK = path.join(MODELS_DIR, '.bootstrapped');

for (const dir of [USER_DATA, MODELS_DIR, VENDOR_RUNTIME_DIR, LOG_DIR, path.join(USER_DATA, 'updates'), path.join(USER_DATA, 'tmp')]) {
  fs.mkdirSync(dir, { recursive: true });
}

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, line);
  } catch {}
  if (!app.isPackaged) process.stdout.write(line);
}

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
}]);

// ------------------------------------------------------------------ catalog & settings
let catalog = { models: [], modelOf: {}, languagesFa: {}, variantsFa: {}, lidAt: [] };
try { catalog = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'catalog.json'), 'utf8')); }
catch (err) { log('catalog load failed: ' + err.message); }

const SETTINGS_FILE = path.join(USER_DATA, 'settings.json');
const DEFAULT_SETTINGS = {
  theme: 'system', defaultModel: 'fa.tzf', autoDetect: false, autoUpdate: true,
  startWithWindows: true, trayEnabled: true, localServerEnabled: true, localServerPort: 47821,
};
let settings = { ...DEFAULT_SETTINGS };
try {
  const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  for (const key of Object.keys(DEFAULT_SETTINGS)) if (saved[key] !== undefined) settings[key] = saved[key];
} catch {}
function saveSettings() {
  try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8'); } catch (err) { log('settings save failed: ' + err.message); }
}
function sanitizeSettingsPatch(patch) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  if (['system', 'light', 'dark'].includes(patch.theme)) out.theme = patch.theme;
  if (typeof patch.defaultModel === 'string' && /^[A-Za-z0-9._-]+\.tzf$/.test(patch.defaultModel)) out.defaultModel = patch.defaultModel;
  for (const key of ['autoDetect', 'autoUpdate', 'startWithWindows', 'trayEnabled', 'localServerEnabled']) {
    if (typeof patch[key] === 'boolean') out[key] = patch[key];
  }
  if (Number.isInteger(patch.localServerPort) && patch.localServerPort >= 1024 && patch.localServerPort <= 65535) out.localServerPort = patch.localServerPort;
  return out;
}

// ------------------------------------------------------------------ windows / tray / helpers
const windows = new Set();
let mainWindow = null;
let tray = null;
let pendingOpenFile = null;
let isQuitting = false;
app.isQuitting = false;

function broadcast(channel, payload) {
  for (const w of windows) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow(true);
  else { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
}

// ------------------------------------------------------------------ models
let meta = {};
try { meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8')) || {}; } catch { meta = {}; }
function saveMeta() { try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8'); } catch {} }
function safeModelFile(name) { return typeof name === 'string' && /^[A-Za-z0-9._-]+\.tzf$/.test(name) && path.basename(name) === name; }
function modelPath(file) { return path.join(MODELS_DIR, file); }
function isModelInstalled(file) { try { return fs.statSync(modelPath(file)).isFile() && fs.statSync(modelPath(file)).size > 1024 * 1024; } catch { return false; } }
function listInstalledModels() {
  const out = [];
  for (const entry of fs.readdirSync(MODELS_DIR)) {
    if (!entry.endsWith('.tzf')) continue;
    try {
      const st = fs.statSync(modelPath(entry));
      if (!st.isFile()) continue;
      const m = meta[entry] || {};
      out.push({ file: entry, sizeBytes: st.size, installedAt: m.installedAt || st.mtimeMs, source: m.source || (catalog.models.find((c) => c.file === entry && c.bundled) ? 'bundled' : 'imported') });
    } catch {}
  }
  const order = new Map(catalog.models.map((m, i) => [m.file, i]));
  out.sort((a, b) => (order.get(a.file) ?? 999) - (order.get(b.file) ?? 999) || a.file.localeCompare(b.file));
  return out;
}

function gunzipFileTo(srcGz, dst) {
  const tmp = dst + '.tmp';
  fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(srcGz)));
  fs.renameSync(tmp, dst);
}

function bootstrapBundledModels() {
  let changed = false;
  for (const m of catalog.models) {
    if (!m.bundled) continue;
    if (meta[m.file] && meta[m.file].deleted) continue; // user removed it on purpose; don't resurrect
    const src = path.join(APP_DIR, 'assets', 'models', m.file + '.gz');
    if (!fs.existsSync(src)) continue;
    try {
      if (!isModelInstalled(m.file)) {
        log('bootstrap bundled model ' + m.file);
        gunzipFileTo(src, modelPath(m.file));
        meta[m.file] = { source: 'bundled', installedAt: Date.now() };
        changed = true;
      }
    } catch (err) { log('bootstrap failed for ' + m.file + ': ' + err.message); }
  }
  if (changed) saveMeta();
}

function ensureVendorRuntime() {
  const srcDir = path.join(APP_DIR, 'vendor');
  const gzAux = { 'silero_vad.onnx': 'silero_vad.onnx.gz', 'tinypar.tpar': 'tinypar.tpar.gz', 'tinylid.bin': 'tinylid.bin.gz' };
  for (const name of ['tinyasr.wasm', 'tinyasr-relaxed.wasm', 'tinyasr-mt.wasm', 'tinyasr-mt-relaxed.wasm']) {
    const src = path.join(srcDir, name); const dst = path.join(VENDOR_RUNTIME_DIR, name);
    try {
      if (!fs.existsSync(src)) continue;
      const ss = fs.statSync(src).size;
      if (!fs.existsSync(dst) || fs.statSync(dst).size !== ss) fs.copyFileSync(src, dst);
    } catch (err) { log('vendor copy failed ' + name + ': ' + err.message); }
  }
  for (const [name, gzName] of Object.entries(gzAux)) {
    const srcGz = path.join(srcDir, gzName); const dst = path.join(VENDOR_RUNTIME_DIR, name);
    try {
      if (!fs.existsSync(srcGz)) continue;
      if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(srcGz).mtimeMs) {
        gunzipFileTo(srcGz, dst);
      }
    } catch (err) { log('vendor extract failed ' + name + ': ' + err.message); }
  }
}

const activeDownloads = new Map();

async function downloadModel(file) {
  const pack = catalog.models.find((m) => m.file === file);
  if (!pack || !safeModelFile(file)) return { ok: false, error: 'بستهٔ زبانی ناشناخته است.' };
  if (isModelInstalled(file)) return { ok: true };
  if (activeDownloads.has(file)) return { ok: false, error: 'این بسته همین حالا در حال دانلود است.' };
  const ctrl = new AbortController();
  activeDownloads.set(file, ctrl);
  const partGz = path.join(USER_DATA, 'tmp', `${file}.${Date.now()}.gz.part`);
  const partOut = modelPath(file) + '.part';
  const progress = (phase, received, total) => broadcast('models:progress', { file, phase, received, total, ratio: total ? Math.min(1, received / total) : 0 });
  try {
    let lastErr = null; let res = null;
    for (const url of [pack.url, pack.urlFallback].filter(Boolean)) {
      try {
        const r = await net.fetch(url, { headers: { 'User-Agent': 'GoftarNevis' }, redirect: 'follow', signal: ctrl.signal });
        if (!r.ok || !r.body) { lastErr = new Error(`HTTP ${r.status}`); continue; }
        res = r; break;
      } catch (err) { lastErr = err; if (ctrl.signal.aborted) break; }
    }
    if (!res) throw ctrl.signal.aborted ? new Error('cancelled') : (lastErr || new Error('network'));
    const total = Number(res.headers.get('content-length') || 0);
    const reader = res.body.getReader();
    const fd = fs.openSync(partGz, 'w');
    let received = 0; let reportAt = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (ctrl.signal.aborted) throw new Error('cancelled');
        fs.writeSync(fd, value);
        received += value.length;
        if (received - reportAt > 256 * 1024 || received === total) { reportAt = received; progress('download', received, total); }
      }
    } finally { fs.closeSync(fd); }
    if (ctrl.signal.aborted) throw new Error('cancelled');
    progress('extract', 0, 1);
    const raw = fs.readFileSync(partGz);
    const magic = raw.subarray(0, 2).toString('latin1');
    const plain = (magic === '\x1f\x8b') ? zlib.gunzipSync(raw) : raw;
    if (plain.length < 1024 * 1024 || plain.subarray(0, 3).toString('latin1') !== 'TZF') throw new Error('invalid model file');
    progress('verify', 0, 1);
    fs.writeFileSync(partOut, plain);
    fs.renameSync(partOut, modelPath(file));
    meta[file] = { source: pack.bundled ? 'bundled' : 'download', installedAt: Date.now() };
    saveMeta();
    if (!settings.defaultModel || !isModelInstalled(settings.defaultModel)) {
      settings.defaultModel = file; saveSettings();
    }
    progress('verify', 1, 1);
    log(`model installed ${file} (${plain.length} bytes)`);
    return { ok: true };
  } catch (err) {
    const cancelled = ctrl.signal.aborted || (err && err.message === 'cancelled');
    log(`download ${file} failed: ${err && err.message || err}`);
    return { ok: false, error: cancelled ? 'دانلود لغو شد.' : 'دانلود بسته کامل نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.' };
  } finally {
    activeDownloads.delete(file);
    try { if (fs.existsSync(partGz)) fs.unlinkSync(partGz); } catch {}
    try { if (fs.existsSync(partOut)) fs.unlinkSync(partOut); } catch {}
  }
}

async function importModel() {
  const r = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'افزودن بستهٔ زبانی', properties: ['openFile'],
    filters: [{ name: 'بستهٔ زبان TinyASR', extensions: ['tzf', 'gz'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, error: 'لغو شد.' };
  try {
    const src = r.filePaths[0];
    let plain = fs.readFileSync(src);
    if (plain.subarray(0, 2).toString('latin1') === '\x1f\x8b') plain = zlib.gunzipSync(plain);
    if (plain.length < 1024 * 1024 || plain.subarray(0, 3).toString('latin1') !== 'TZF') return { ok: false, error: 'این فایل بستهٔ معتبر TinyASR نیست.' };
    let base = path.basename(src).replace(/\.gz$/i, '');
    if (!base.endsWith('.tzf')) base += '.tzf';
    if (!safeModelFile(base)) return { ok: false, error: 'نام فایل مجاز نیست.' };
    const tmp = modelPath(base) + '.part';
    fs.writeFileSync(tmp, plain); fs.renameSync(tmp, modelPath(base));
    meta[base] = { source: 'imported', installedAt: Date.now() }; saveMeta();
    return { ok: true, file: base };
  } catch (err) { return { ok: false, error: 'خواندن فایل ممکن نشد: ' + (err && err.message || err) }; }
}

function deleteModel(file) {
  if (!safeModelFile(file)) return { ok: false, error: 'نام فایل مجاز نیست.' };
  try {
    if (activeDownloads.has(file)) { const c = activeDownloads.get(file); try { c.abort(); } catch {} }
    if (fs.existsSync(modelPath(file))) fs.unlinkSync(modelPath(file));
    if (catalog.models.some((m) => m.file === file && m.bundled)) meta[file] = { deleted: true, source: 'bundled' };
    else delete meta[file];
    saveMeta();
    if (settings.defaultModel === file) {
      const rest = listInstalledModels();
      const next = rest.find((m) => m.file === 'fa.tzf') || rest[0];
      settings.defaultModel = next ? next.file : 'fa.tzf'; saveSettings();
    }
    return { ok: true };
  } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}

// ------------------------------------------------------------------ local server (T3 Code)
let localServer = null;
let serverStatus = { running: false, port: settings.localServerPort };
async function restartLocalServer() {
  if (localServer) { try { await localServer.stop(); } catch {} localServer = null; }
  if (!settings.localServerEnabled) {
    serverStatus = { running: false, port: settings.localServerPort };
    broadcast('server:status', serverStatus);
    return serverStatus;
  }
  try {
    const { createLocalServer } = require(path.join(APP_DIR, 'server', 'local-server.cjs'));
    localServer = createLocalServer({
      port: settings.localServerPort, vendorDir: VENDOR_RUNTIME_DIR, modelsDir: MODELS_DIR, catalog,
      getDefaultModel: () => settings.defaultModel, log: (m) => log('[server] ' + m),
    });
    const status = await localServer.start();
    serverStatus = { running: !!status.running, port: status.port, error: status.error };
  } catch (err) {
    serverStatus = { running: false, port: settings.localServerPort, error: String(err && err.message || err) };
  }
  log('local server: ' + JSON.stringify(serverStatus));
  broadcast('server:status', serverStatus);
  return serverStatus;
}

// ------------------------------------------------------------------ app:// protocol
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.tzf': 'application/octet-stream',
};
function notFound() { return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
async function serveFile(filePath, extraHeaders = {}) {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return notFound();
    const res = await net.fetch(pathToFileURL(filePath).toString());
    const headers = new Headers();
    const mime = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    headers.set('Content-Type', mime);
    const len = res.headers.get('content-length');
    if (len) headers.set('Content-Length', len);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    headers.set('Cache-Control', extraHeaders['Cache-Control'] || (filePath.startsWith(RENDERER_DIR) ? 'no-cache' : 'max-age=3600'));
    for (const [k, v] of Object.entries(extraHeaders)) if (k !== 'Cache-Control') headers.set(k, v);
    return new Response(res.body, { status: 200, headers });
  } catch (err) { log('serveFile error ' + filePath + ': ' + err.message); return notFound(); }
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== 'goftar') return notFound();
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === '/' || pathname === '') pathname = '/index.html';
      if (pathname === '/catalog.json') return serveFile(path.join(APP_DIR, 'catalog.json'));
      if (pathname.startsWith('/models/')) {
        const name = path.basename(pathname);
        if (!safeModelFile(name)) return notFound();
        return serveFile(modelPath(name));
      }
      if (pathname.startsWith('/vendor/')) {
        const name = path.basename(pathname);
        if (!/^[A-Za-z0-9._-]+$/.test(name)) return notFound();
        const runtimeFile = path.join(VENDOR_RUNTIME_DIR, name);
        if (fs.existsSync(runtimeFile)) return serveFile(runtimeFile);
        const srcFile = path.join(APP_DIR, 'vendor', name);
        if (/^tinyasr.*\.wasm$/.test(name) && fs.existsSync(srcFile)) return serveFile(srcFile);
        return notFound();
      }
      if (pathname === '/favicon.ico' || pathname === '/icon.png') return serveFile(ICON_PNG);
      const rel = pathname.replace(/^\/+/, '');
      const file = path.resolve(RENDERER_DIR, rel);
      if (file !== RENDERER_DIR && !file.startsWith(RENDERER_DIR + path.sep)) return notFound();
      return serveFile(file);
    } catch (err) { log('protocol error: ' + err.message); return notFound(); }
  });
}

// ------------------------------------------------------------------ open-file helpers
const MEDIA_EXT = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|webm|mp4|m4v|mov|mkv|avi|amr|3gp|wma)$/i;
function findFileArg(argv) {
  for (const arg of argv) {
    if (!arg || arg.startsWith('-') || arg === '.' || arg === APP_DIR) continue;
    try { if (path.isAbsolute(arg) && fs.statSync(arg).isFile() && MEDIA_EXT.test(arg)) return arg; } catch {}
  }
  return null;
}
function readFileForRenderer(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size > 800 * 1024 * 1024) return null;
    return { name: path.basename(filePath), data: new Uint8Array(fs.readFileSync(filePath)) };
  } catch { return null; }
}
function sendOpenFile(filePath) {
  const payload = readFileForRenderer(filePath);
  if (!payload) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('app:open-file', payload);
  } else pendingOpenFile = payload;
}

// ------------------------------------------------------------------ window / tray
function createWindow(show = true) {
  const win = new BrowserWindow({
    width: (WIN_SIZE && WIN_SIZE[0]) || 1180, height: (WIN_SIZE && WIN_SIZE[1]) || 790, minWidth: 980, minHeight: 660, show: false,
    title: APP_TITLE, backgroundColor: '#f3f1ec', autoHideMenuBar: true,
    icon: fs.existsSync(ICON_ICO) ? ICON_ICO : (fs.existsSync(ICON_PNG) ? ICON_PNG : undefined),
    webPreferences: { preload: path.join(APP_DIR, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false },
  });
  mainWindow = win;
  windows.add(win);
  global.__goftarWindows = [...windows];
  win.once('ready-to-show', () => {
    if (show && !HIDDEN_START) { win.show(); win.focus(); }
  });
  win.webContents.on('did-finish-load', () => {
    if (pendingOpenFile) { win.webContents.send('app:open-file', pendingOpenFile); pendingOpenFile = null; }
    const state = updater.getState();
    if (state.status !== 'idle') win.webContents.send('update:status', state);
    win.webContents.send('server:status', serverStatus);
    if (SCREENSHOT_PATH) captureAndQuit(win, SCREENSHOT_PATH);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('app://goftar/')) { event.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
  win.on('close', (event) => {
    if (!isQuitting && settings.trayEnabled && tray) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { windows.delete(win); global.__goftarWindows = [...windows]; if (mainWindow === win) mainWindow = null; });
  win.loadURL('app://goftar/index.html');
  return win;
}

// Dev-only visual check: --screenshot=<png> [--size=WxH] [--tab=<name>] captures the window and exits.
function captureAndQuit(win, outPath) {
  const tabArg = ARGV.find((a) => a.startsWith('--tab='));
  const delay = Number((ARGV.find((a) => a.startsWith('--delay=')) || '--delay=2200').slice(8)) || 2200;
  const run = async () => {
    try {
      if (tabArg) { await win.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('goftar:goto', { detail: ${JSON.stringify(tabArg.slice(6))} }))`); await new Promise((r) => setTimeout(r, 700)); }
      await new Promise((r) => setTimeout(r, delay));
      const img = await win.webContents.capturePage();
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, img.toPNG());
      log('screenshot saved ' + outPath);
    } catch (err) { log('screenshot failed: ' + err.message); }
    isQuitting = true; app.isQuitting = true; app.quit();
  };
  setTimeout(run, 300);
}

function createTray() {
  if (tray) return;
  try {
    let img = fs.existsSync(ICON_ICO) ? nativeImage.createFromPath(ICON_ICO) : nativeImage.createFromPath(ICON_PNG);
    if (img.isEmpty()) return;
    img = img.resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip(APP_TITLE);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'باز کردن گفتارنویس', click: () => showMainWindow() },
      { label: 'شروع / توقف ضبط', click: () => { showMainWindow(); broadcast('menu:action', 'record'); } },
      { type: 'separator' },
      { label: 'بررسی به‌روزرسانی', click: () => { showMainWindow(); broadcast('menu:action', 'check-update'); } },
      { label: 'خروج', click: () => { isQuitting = true; app.isQuitting = true; app.quit(); } },
    ]));
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
  } catch (err) { log('tray failed: ' + err.message); }
}
function destroyTray() { if (tray) { try { tray.destroy(); } catch {} tray = null; } }

function applyLoginItem(enabled) {
  if (!app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: ['--hidden'] }); }
  catch (err) { log('login item failed: ' + err.message); }
}

// ------------------------------------------------------------------ T3 Code voice patch (in-app guard)
// T3 Code updates replace resources\server.asar and silently restore the real OpenAI URL. GoftarNevis stays running
// in the tray, so it re-applies this same-length URL swap within seconds of any T3 update.
const T3_ORIGINAL = 'https://api.openai.com/v1/audio/transcriptions';
const T3_LOCAL = 'http://127.0.0.1:47821/v1/audio/transcriptions';
let lastT3AsarKey = '';
let lastT3Error = '';
function t3AsarPath() {
  if (process.env.T3_SERVER_ASAR) return process.env.T3_SERVER_ASAR;
  const local = process.env.LOCALAPPDATA || path.join(path.dirname(app.getPath('appData')), 'Local');
  return path.join(local, 'Programs', 't3code', 'resources', 'server.asar');
}
function ensureT3Patch(force = false) {
  const asar = t3AsarPath();
  try {
    const st = OFS.statSync(asar);
    const key = st.size + ':' + st.mtimeMs;
    if (!force && key === lastT3AsarKey) return;
    lastT3Error = '';
    const buf = OFS.readFileSync(asar);
    const orig = Buffer.from(T3_ORIGINAL, 'latin1');
    const local = Buffer.from(T3_LOCAL, 'latin1');
    if (orig.length !== local.length) return;
    const idx = buf.indexOf(orig);
    if (idx < 0) {
      if (buf.indexOf(local) >= 0) { lastT3AsarKey = key; if (force) log('t3 patch: already applied in ' + asar); return; }
      log('t3 patch: layout not recognized in ' + asar);
      lastT3AsarKey = key; return;
    }
    if (buf.indexOf(orig, idx + 1) >= 0) { log('t3 patch: multiple matches in ' + asar + ', skipped'); lastT3AsarKey = key; return; }
    const prefix = buf.subarray(Math.max(0, idx - 24), idx).toString('latin1');
    if (!prefix.includes('openai:{url:`')) { log('t3 patch: match not in speech URL table, skipped'); lastT3AsarKey = key; return; }
    local.copy(buf, idx);
    OFS.writeFileSync(asar, buf);
    lastT3AsarKey = '';
    log('t3 patch applied to ' + asar);
  } catch (err) {
    lastT3AsarKey = '';
    const msg = String(err && err.message || err);
    if (msg !== lastT3Error) { lastT3Error = msg; log('t3 patch error (' + asar + '): ' + msg); }
  }
}
function startT3PatchGuard() {
  ensureT3Patch(true);
  setInterval(() => ensureT3Patch(false), 8000).unref?.();
}

// ------------------------------------------------------------------ updater
const updater = createUpdater({
  app, getSettings: () => settings, userDataDir: USER_DATA, log,
});

// ------------------------------------------------------------------ IPC
function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), name: APP_TITLE, isPackaged: app.isPackaged, dataDir: USER_DATA,
    updateFeed: process.env.GOFTAR_UPDATE_FEED || `https://github.com/${DEFAULT_REPO}/releases`,
  }));
  ipcMain.handle('models:list', () => ({
    catalog: catalog.models.map((m) => ({ file: m.file, nameEn: m.nameEn, nameFa: m.nameFa, downloadMb: m.downloadMb, langs: m.langs, langNamesFa: m.langNamesFa, bundled: !!m.bundled })),
    installed: listInstalledModels(),
  }));
  ipcMain.handle('models:download', (_e, file) => downloadModel(String(file)));
  ipcMain.handle('models:cancel', (_e, file) => { const c = activeDownloads.get(String(file)); if (c) c.abort(); return true; });
  ipcMain.handle('models:delete', (_e, file) => deleteModel(String(file)));
  ipcMain.handle('models:import', () => importModel());
  ipcMain.handle('settings:get', () => ({ ...settings, version: app.getVersion() }));
  ipcMain.handle('settings:set', async (_e, patch) => {
    const clean = sanitizeSettingsPatch(patch);
    const prev = { ...settings };
    Object.assign(settings, clean);
    if (clean.defaultModel && !isModelInstalled(clean.defaultModel)) { settings.defaultModel = prev.defaultModel; }
    saveSettings();
    if (clean.theme && clean.theme !== prev.theme) nativeTheme.themeSource = settings.theme;
    if (clean.startWithWindows !== undefined && clean.startWithWindows !== prev.startWithWindows) applyLoginItem(settings.startWithWindows);
    if (clean.trayEnabled !== undefined) { if (settings.trayEnabled) createTray(); else destroyTray(); }
    if ((clean.localServerEnabled !== undefined && clean.localServerEnabled !== prev.localServerEnabled) || (clean.localServerPort !== undefined && clean.localServerPort !== prev.localServerPort)) {
      await restartLocalServer();
    }
    return { ...settings, version: app.getVersion() };
  });
  ipcMain.handle('server:status', () => serverStatus);
  ipcMain.handle('update:check', (_e, silent) => updater.check(!!silent));
  ipcMain.handle('update:install', () => updater.downloadAndInstall());
  ipcMain.handle('app:open-external', (_e, url) => {
    if (/^https?:\/\//i.test(String(url))) return shell.openExternal(String(url));
    return false;
  });
  ipcMain.handle('app:save-text', async (_e, opts) => {
    const defaultName = String((opts && opts.defaultName) || 'transcript.txt').replace(/[\\/:*?"<>|]/g, '_');
    const ext = path.extname(defaultName).toLowerCase();
    const r = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'ذخیرهٔ متن', defaultPath: defaultName,
      filters: ext === '.srt' ? [{ name: 'زیرنویس SRT', extensions: ['srt'] }, { name: 'متن', extensions: ['txt'] }] : [{ name: 'متن', extensions: ['txt'] }, { name: 'زیرنویس SRT', extensions: ['srt'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false };
    try { fs.writeFileSync(r.filePath, String((opts && opts.content) || ''), 'utf8'); return { ok: true, path: r.filePath }; }
    catch (err) { return { ok: false, error: String(err && err.message || err) }; }
  });
  ipcMain.handle('app:read-file', (_e, filePath) => readFileForRenderer(String(filePath)));
  ipcMain.on('app:set-title', (_e, title) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(title && title !== APP_TITLE ? `${title} — ${APP_TITLE}` : APP_TITLE);
  });
}

// ------------------------------------------------------------------ boot
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const f = findFileArg(argv);
    if (f) { showMainWindow(); sendOpenFile(f); }
    else showMainWindow();
  });

  app.whenReady().then(async () => {
    log(`starting ${app.getVersion()} packaged=${app.isPackaged} hidden=${HIDDEN_START} checkOnly=${CHECK_ONLY}`);
    app.setAppUserModelId('com.jooyan.goftarnevis');
    ensureVendorRuntime();
    bootstrapBundledModels();
    registerAppProtocol();
    registerIpc();
    nativeTheme.themeSource = settings.theme;

    // microphone + media permissions: only our own app://goftar pages
    const ses = session.defaultSession;
    const isAppOrigin = (url) => typeof url === 'string' && url.startsWith('app://goftar/');
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      const origin = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
      callback(isAppOrigin(origin) && (permission === 'media' || permission === 'audioCapture' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write'));
    });
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
      const origin = requestingOrigin || (wc && wc.getURL()) || '';
      return isAppOrigin(origin) && (permission === 'media' || permission === 'audioCapture' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write');
    });

    if (CHECK_ONLY) {
      await updater.autoTick();
      if (updater.getState().status !== 'downloading' && updater.getState().status !== 'downloaded') {
        setTimeout(() => { isQuitting = true; app.isQuitting = true; app.quit(); }, 300);
      }
      return;
    }

    if (settings.trayEnabled) createTray();
    applyLoginItem(settings.startWithWindows);

    const fileArg = findFileArg(ARGV);
    if (fileArg) pendingOpenFile = readFileForRenderer(fileArg);

    if (HIDDEN_START && !settings.trayEnabled) {
      // login start without tray: just check updates and exit
      await updater.autoTick();
      app.quit();
      return;
    }
    startT3PatchGuard();
    createWindow(!HIDDEN_START);
    restartLocalServer();

    // auto-update: shortly after start, every 4 hours, and after sleep
    setTimeout(() => { updater.autoTick().catch(() => {}); }, 15000);
    setInterval(() => { updater.autoTick().catch(() => {}); }, 4 * 60 * 60 * 1000);
    try { powerMonitor.on('resume', () => setTimeout(() => { updater.autoTick().catch(() => {}); }, 10000)); } catch {}
  });

  app.on('activate', () => { if (!mainWindow) createWindow(true); else showMainWindow(); });
  app.on('window-all-closed', () => {
    if (!settings.trayEnabled || process.platform !== 'win32') app.quit();
  });
  app.on('before-quit', () => { isQuitting = true; app.isQuitting = true; if (localServer) { try { localServer.stop(); } catch {} } destroyTray(); });
}
