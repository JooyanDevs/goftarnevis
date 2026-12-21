// GoftarNevis — GitHub Releases auto-updater (GPL-3.0-or-later)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { net } = require('electron');

const DEFAULT_REPO = 'JooyanDevs/goftarnevis';

function parseVersion(v) {
  return String(v || '').trim().replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
}
function isNewer(a, b) {
  const x = parseVersion(a); const y = parseVersion(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

function createUpdater({ app, getSettings, userDataDir, log = () => {} }) {
  const state = { status: 'idle', currentVersion: app.getVersion() };
  let release = null;
  let busy = false;

  function emit(patch) {
    Object.assign(state, patch);
    for (const w of global.__goftarWindows || []) {
      if (!w.isDestroyed()) w.webContents.send('update:status', { ...state });
    }
  }

  async function fetchJson(url, timeoutMs = 20000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(url, {
        headers: { 'User-Agent': 'GoftarNevis', Accept: 'application/vnd.github+json, application/json' },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  async function fetchLatest() {
    const override = process.env.GOFTAR_UPDATE_FEED;
    const feeds = override ? [override] : [`https://api.github.com/repos/${DEFAULT_REPO}/releases/latest`];
    let lastErr = null;
    for (const feed of feeds) {
      try {
        const data = await fetchJson(feed);
        // Our own latest.json manifest (hosted as a release asset)
        if (data && data.version && (data.url || data.installerUrl)) {
          return {
            version: String(data.version),
            installerUrl: data.installerUrl || data.url,
            sha256: data.sha256 || null,
            size: Number(data.size || 0),
            notes: data.notes || '',
          };
        }
        // GitHub release object
        if (data && data.tag_name) {
          const assets = Array.isArray(data.assets) ? data.assets : [];
          const manifestAsset = assets.find((a) => /^latest\.json$/i.test(a.name));
          if (manifestAsset && manifestAsset.browser_download_url) {
            try {
              const manifest = await fetchJson(manifestAsset.browser_download_url);
              if (manifest && manifest.version && (manifest.url || manifest.installerUrl)) {
                return {
                  version: String(manifest.version),
                  installerUrl: manifest.installerUrl || manifest.url,
                  sha256: manifest.sha256 || null,
                  size: Number(manifest.size || 0),
                  notes: manifest.notes || data.body || '',
                };
              }
            } catch (err) { log('manifest fetch failed: ' + err.message); }
          }
          const exe = assets.find((a) => /\.exe$/i.test(a.name) && /setup/i.test(a.name)) || assets.find((a) => /\.exe$/i.test(a.name));
          if (!exe) throw new Error('no installer asset in release');
          const digest = exe.digest && /^sha256:(.+)$/i.exec(exe.digest);
          return {
            version: String(data.tag_name).replace(/^v/i, ''),
            installerUrl: exe.browser_download_url,
            sha256: digest ? digest[1] : null,
            size: Number(exe.size || 0),
            notes: data.body || '',
          };
        }
        throw new Error('unrecognized update feed');
      } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error('update feed unreachable');
  }

  async function check(silent = false) {
    if (busy) return { ...state };
    busy = true;
    try {
      if (!app.isPackaged && !process.env.GOFTAR_UPDATE_FEED) {
        release = null;
        emit({ status: 'not-available', error: undefined, notes: 'حالت توسعه: بررسی به‌روزرسانی فقط در نسخهٔ نصب‌شده فعال است.' });
        return { ...state };
      }
      emit({ status: 'checking', error: undefined, progress: 0 });
      const latest = await fetchLatest();
      if (isNewer(latest.version, app.getVersion())) {
        release = latest;
        emit({ status: 'available', latestVersion: latest.version, notes: latest.notes || '', error: undefined });
      } else {
        release = null;
        emit({ status: 'not-available', latestVersion: latest.version, notes: latest.notes || '', error: undefined });
      }
    } catch (err) {
      if (!silent) log('check failed: ' + (err && err.message || err));
      emit({ status: 'error', error: 'دسترسی به سرور به‌روزرسانی ممکن نشد. اتصال اینترنت را بررسی کن.' });
    } finally { busy = false; }
    return { ...state };
  }

  async function downloadAndInstall() {
    if (!app.isPackaged && !process.env.GOFTAR_UPDATE_FEED) {
      return { ok: false, error: 'در حالت توسعه نصب خودکار انجام نمی‌شود.' };
    }
    if (!release) {
      const c = await check(true);
      if (c.status !== 'available') return { ok: false, error: c.status === 'error' ? c.error : 'نسخهٔ تازه‌ای پیدا نشد.' };
    }
    const rel = release;
    const dir = path.join(userDataDir, 'updates', rel.version);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'GoftarNevis-Setup.exe');
    const tmp = file + '.part';
    try {
      emit({ status: 'downloading', progress: 0, latestVersion: rel.version, error: undefined });
      const res = await net.fetch(rel.installerUrl, { headers: { 'User-Agent': 'GoftarNevis' }, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length') || rel.size || 0);
      const reader = res.body.getReader();
      const fd = fs.openSync(tmp, 'w');
      const hash = crypto.createHash('sha256');
      let received = 0; let lastReport = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          fs.writeSync(fd, value);
          hash.update(value);
          received += value.length;
          if (total && (received - lastReport > 512 * 1024 || received === total)) {
            lastReport = received;
            emit({ status: 'downloading', progress: Math.min(1, received / total), latestVersion: rel.version });
          }
        }
      } finally { fs.closeSync(fd); }
      if (rel.size && received !== rel.size) throw new Error(`size mismatch (${received} != ${rel.size})`);
      const actual = hash.digest('hex');
      if (rel.sha256 && actual.toLowerCase() !== String(rel.sha256).toLowerCase()) throw new Error('checksum mismatch');
      fs.renameSync(tmp, file);
      emit({ status: 'downloaded', progress: 1, latestVersion: rel.version });
      log(`installing update ${rel.version} from ${file}`);
      const child = spawn(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/FORCECLOSEAPPLICATIONS'], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      setTimeout(() => { app.isQuitting = true; app.quit(); }, 1500);
      return { ok: true };
    } catch (err) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
      const msg = String(err && err.message || err);
      log('update download failed: ' + msg);
      emit({ status: 'error', error: 'دریافت به‌روزرسانی کامل نشد. دوباره تلاش کن.' });
      return { ok: false, error: msg };
    }
  }

  async function autoTick() {
    const s = getSettings();
    if (!s || !s.autoUpdate) return;
    if (busy) return;
    const c = await check(true);
    if (c.status === 'available') await downloadAndInstall();
  }

  return { check, downloadAndInstall, autoTick, getState: () => ({ ...state }), isNewer };
}

module.exports = { createUpdater, isNewer, parseVersion, DEFAULT_REPO };
