/* GPL-3.0-or-later */
// GoftarNevis renderer — «اتاق ضبط» workbench logic. Engine is loaded on demand from ./engine/engine.js.

import { icon, brandMark } from './icons.js';

const goftar = window.goftar || null;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(String(s)) : String(s).replace(/["\\]/g, '\\$&'));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------------------------------------------------------- Persian digits & formatting */
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = (value) => String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
const faInt = (n) => new Intl.NumberFormat('fa-IR').format(Math.round(Number(n) || 0));
const faDec = (n, digits = 1) => new Intl.NumberFormat('fa-IR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(n) || 0);
const faPct = (ratio) => `${faInt(Math.round(Math.max(0, Math.min(1, Number(ratio) || 0)) * 100))}٪`;
const toLatinDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

function faBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${faInt(bytes)} بایت`;
  if (bytes < 1048576) return `${faInt(bytes / 1024)} کیلوبایت`;
  return `${faDec(bytes / 1048576, 1)} مگابایت`;
}
function faClock(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const p = (n) => String(n).padStart(2, '0');
  return fa(h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`);
}
function todayStamp() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
const LS = {
  get(key, fallback) { try { const raw = localStorage.getItem(key); return raw == null ? fallback : JSON.parse(raw); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } },
};

/* ---------------------------------------------------------------- state */
const TABS = ['transcribe', 'models', 'settings', 'about'];
const TAB_TITLES = { transcribe: '', models: 'بسته‌های زبانی', settings: 'تنظیمات', about: 'درباره' };

const state = {
  tab: 'transcribe',
  catalog: { models: [], modelOf: {}, languagesFa: {}, variantsFa: {}, lidAt: [] },
  installed: [],
  settings: { theme: 'system', defaultModel: 'fa.tzf', autoDetect: false, autoUpdate: true, startWithWindows: true, trayEnabled: true, localServerEnabled: true, localServerPort: 47821 },
  appInfo: null,
  server: { running: false, port: 47821 },
  update: { status: 'idle', currentVersion: '' },
  updateNotified: '',
  checkingUpdate: false,
  installingUpdate: false,
  downloads: new Map(),
  search: '',
  modelFile: null,
};

const tx = {
  mode: LS.get('goftar.mode', 'file') === 'mic' ? 'mic' : 'file',
  file: null,
  filePhase: 'idle', // idle | preparing | detecting | loading | transcribing | done | error
  fileProgress: null,
  fileGotProgress: false,
  fileError: null,
  retryOpts: null,
  runSeq: 0,
  committed: [],
  open: [],
  tail: [],
  hasResult: false,
  result: null,
  detected: null,
  reoffer: null,
  follow: true,
  speaking: -1,
  playing: false,
  live: {
    starting: false, active: false, stopping: false, chunks: [], mic: null, runSeq: 0,
    startedAt: 0, peak: 0, level: 0, silenceTimer: 0, error: null, loadRatio: null, lang: null,
  },
};

const dom = {};
function cacheDom() {
  const ids = ['brandMark', 'dlChip', 'dlName', 'dlBarWrap', 'dlBarFill', 'dlPct', 'sideStatus', 'sideVersion', 'sideUpdate', 'engineRow', 'engineText', 'engineRetry',
    'modeSeg', 'modelSelect', 'variantWrap', 'variantSelect', 'autoDetectToggle', 'deck', 'dropzone', 'btnPick', 'fileCard', 'fileName', 'fileMeta', 'btnRemoveFile', 'fileRun', 'fileRunLabel', 'fileRunPct', 'fileBar', 'fileBarFill', 'fileError', 'fileErrorText', 'fileErrorDetail', 'btnTranscribe', 'btnTranscribeLabel', 'btnCancelRun', 'btnGoModels', 'fileReadyHint',
    'micDeck', 'recBtn', 'micClock', 'micState', 'wave', 'micHint', 'micError', 'micErrorText', 'micGoModels',
    'sheet', 'sheetState', 'sheetStateText', 'langChip', 'speedChip', 'countChip', 'sheetBody', 'reoffer', 'reofferText', 'btnReoffer', 'playerRow', 'playerHint', 'btnPlay', 'playIco', 'playerSeek', 'playerCur', 'playerDur', 'btnCopy', 'btnSaveTxt', 'btnSaveSrt', 'btnClear',
    'btnImport', 'packSearch', 'packSearchClear', 'packCount', 'packList',
    'themeSeg', 'modelDefault', 'autoDetectSetting', 'autoUpdate', 'startWithWindows', 'trayEnabled', 'updateText', 'updateBar', 'updateBarFill', 'btnCheckUpdate', 'btnCheckUpdateLabel', 'btnInstallUpdate', 'localServerEnabled', 'serverPort', 'serverPortError', 'serverStatusRow', 'serverStatusText', 'serverModelExample', 'infoVersion', 'infoDataDir', 'btnFeed', 'infoFeedUrl', 'aboutVersion',
    'dropOverlay', 'toasts', 'confirmDialog', 'dlgTitle', 'dlgBody', 'dlgConfirm', 'dlgCancel', 'fileInput'];
  for (const id of ids) dom[id] = document.getElementById(id);
  dom.audio = document.getElementById('audioPlayer');
  dom.main = document.getElementById('main');
}

/* ---------------------------------------------------------------- engine */
let engineMod = null;
let engine = null;
let engineState = 'idle'; // idle | loading | ready | error
let engineThreads = 0;
let engineBootCount = 0;
let enginePromise = Promise.resolve();

function renderEngineStatus() {
  if (!dom.engineRow) return;
  dom.engineRow.dataset.state = engineState;
  dom.engineRetry.hidden = engineState !== 'error';
  if (engineState === 'ready') dom.engineText.textContent = `موتور آماده · ${faInt(engineThreads)} هسته`;
  else if (engineState === 'loading') dom.engineText.textContent = 'موتور در حال آماده‌سازی…';
  else if (engineState === 'error') dom.engineText.textContent = 'موتور آماده نشد؛ تلاش دوباره';
  else dom.engineText.textContent = 'موتور آماده نیست';
  dom.engineRow.title = dom.engineText.textContent;
}

function bootEngine() {
  if (engineState === 'loading' && enginePromise) return enginePromise;
  engineState = 'loading';
  engine = null;
  renderEngineStatus();
  const bootId = ++engineBootCount;
  enginePromise = (async () => {
    try {
      const url = bootId === 1 ? './engine/engine.js' : `./engine/engine.js?r=${bootId}`;
      const mod = await import(url);
      const eng = new mod.TinyAsrEngine();
      await eng.init();
      if (bootId !== engineBootCount) { try { await eng.dispose?.(); } catch { /* ignore */ } return; }
      engineMod = mod;
      engine = eng;
      engineState = 'ready';
      engineThreads = Number(eng.threads) || 1;
    } catch (err) {
      console.error('[goftar] engine init failed:', err);
      if (bootId === engineBootCount) { engineState = 'error'; engine = null; }
    }
    renderEngineStatus();
  })();
  return enginePromise;
}

async function ensureEngine() {
  if (engineState === 'ready' && engine) return engine;
  if (engineState === 'loading') await enginePromise;
  if (engineState === 'ready' && engine) return engine;
  await bootEngine();
  if (!engine) { const err = new Error('engine unavailable'); err.code = 'engine-unavailable'; throw err; }
  return engine;
}

/* ---------------------------------------------------------------- theme & segmented */
const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
function resolvedTheme(choice) { return choice === 'light' || choice === 'dark' ? choice : (darkMq.matches ? 'dark' : 'light'); }
function applyTheme(choice) {
  state.settings.theme = choice === 'light' || choice === 'dark' ? choice : 'system';
  document.documentElement.dataset.theme = resolvedTheme(state.settings.theme);
}
darkMq.addEventListener('change', () => { if (state.settings.theme === 'system') document.documentElement.dataset.theme = resolvedTheme('system'); });

function setupSegmented(root, onChange) {
  if (!root) return { select() {}, place() {} };
  const buttons = $$('[role="radio"]', root);
  const pill = $('.seg-pill', root);
  function place() {
    const on = buttons.find((b) => b.getAttribute('aria-checked') === 'true');
    if (!on || !pill) return;
    const rr = root.getBoundingClientRect(), br = on.getBoundingClientRect();
    if (!br.width) { pill.style.opacity = '0'; return; }
    pill.style.opacity = '1';
    pill.style.width = `${br.width}px`;
    pill.style.transform = `translateX(${br.left - rr.left - root.clientLeft}px)`;
  }
  function select(value, opts = {}) {
    const target = buttons.find((b) => b.dataset.value === value);
    if (!target) return;
    buttons.forEach((b) => { const on = b === target; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
    place();
    if (!opts.silent) onChange?.(value);
    if (opts.focus) target.focus();
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[role="radio"]');
    if (b && !b.disabled) select(b.dataset.value);
  });
  root.addEventListener('keydown', (e) => {
    const step = (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? 1 : (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const cur = buttons.findIndex((b) => b.getAttribute('aria-checked') === 'true');
    const next = buttons[(cur + step + buttons.length) % buttons.length];
    if (next) select(next.dataset.value, { focus: true });
  });
  if (window.ResizeObserver) new ResizeObserver(() => place()).observe(root);
  if (document.fonts?.ready) document.fonts.ready.then(() => place()).catch(() => {});
  return { select, place };
}
let modeSegCtl = null;
let themeSegCtl = null;

/* ---------------------------------------------------------------- catalog helpers */
function importedPack(file) {
  const base = String(file).replace(/\.tzf$/i, '');
  return { file, nameEn: base, nameFa: base, downloadMb: 0, langs: [], langNamesFa: [], bundled: false, manual: true, url: '', urlFallback: '' };
}
function packByFile(file) {
  if (!file) return null;
  return state.catalog.models.find((m) => m.file === file) || (isInstalled(file) ? importedPack(file) : null);
}
function isInstalled(file) { return state.installed.some((m) => m.file === file); }
function installedPacks() { return state.installed.map((im) => packByFile(im.file)).filter(Boolean); }
function currentPack() { return state.modelFile ? packByFile(state.modelFile) : null; }
function currentLangs(pack) {
  if (!pack || !pack.langs || !pack.langs.length) return '';
  const saved = LS.get(`goftar.lang.${pack.file}`, null);
  return saved && pack.langs.includes(saved) ? saved : pack.langs[0];
}
function packTitle(pack) { return pack.manual ? pack.file : pack.nameFa; }
function variantLabel(pack, code, index) {
  const variants = state.catalog.variantsFa || {};
  const langs = state.catalog.languagesFa || {};
  const base = String(code).split('-')[0].split('_')[0].toLowerCase();
  const baseFa = langs[code] || langs[base] || '';
  const variant = variants[code];
  if (variant && baseFa && variant !== baseFa) return `${baseFa} · ${variant}`;
  return variant || baseFa || (pack.langNamesFa && pack.langNamesFa[index]) || code;
}
function langNameFa(code, pack) {
  const langs = state.catalog.languagesFa || {};
  const base = String(code || '').split('-')[0].split('_')[0].toLowerCase();
  if (langs[code]) return langs[code];
  if (langs[base]) return langs[base];
  return (pack && pack.nameFa) || code || '';
}
function packForLang(code) {
  const c = String(code || '');
  if (!c) return null;
  const models = state.catalog.models;
  const idx = state.catalog.modelOf?.[c];
  if (idx !== undefined && models[idx]) return models[idx];
  const base = c.split('-')[0].split('_')[0].toLowerCase();
  const idx2 = state.catalog.modelOf?.[base];
  if (idx2 !== undefined && models[idx2]) return models[idx2];
  return models.find((m) => m.langs.some((l) => { const lb = l.toLowerCase(); return lb === c.toLowerCase() || lb.split('-')[0] === base; })) || null;
}
function matchVariant(pack, code) {
  if (!pack || !code || !pack.langs.length) return code || '';
  if (pack.langs.includes(code)) return code;
  const base = String(code).split('-')[0].toLowerCase();
  return pack.langs.find((l) => l.toLowerCase() === String(code).toLowerCase())
    || pack.langs.find((l) => l.split('-')[0].toLowerCase() === base) || pack.langs[0];
}
function lidThreshold(seconds) {
  const table = Array.isArray(state.catalog.lidAt) ? state.catalog.lidAt : [];
  let th = null;
  for (const entry of table) {
    const at = Array.isArray(entry.value) ? entry.value[0] : entry.at;
    const p = Array.isArray(entry.value) ? entry.value[1] : entry.p;
    if (Number.isFinite(at) && Number.isFinite(p) && seconds >= at) th = p;
  }
  return th;
}
function interpretDetection(det, seconds) {
  if (!det || !det.lang) return null;
  const pack = packForLang(det.lang);
  const th = lidThreshold(seconds);
  const p = typeof det.p === 'number' ? det.p : null;
  const confident = (p == null || th == null) ? true : p >= th;
  return {
    code: det.lang, variant: matchVariant(pack, det.lang), p, confident, pack,
    packInstalled: !!(pack && isInstalled(pack.file)),
    langName: langNameFa(det.lang, pack),
  };
}

/* ---------------------------------------------------------------- settings & model selection */
function ensureModelSelection() {
  const packs = installedPacks();
  const files = packs.map((p) => p.file);
  const saved = LS.get('goftar.model', null);
  const pick = [state.modelFile, saved, state.settings.defaultModel, 'fa.tzf'].find((f) => f && files.includes(f)) || files[0] || null;
  state.modelFile = pick;
}

function renderModelSelects() {
  const packs = installedPacks();
  // stage bar model
  if (!packs.length) {
    dom.modelSelect.innerHTML = '<option value="">بسته‌ای نصب نیست</option>';
    dom.modelSelect.disabled = true;
  } else {
    dom.modelSelect.disabled = false;
    dom.modelSelect.innerHTML = packs.map((p) => `<option value="${esc(p.file)}">${esc(packTitle(p))}</option>`).join('');
    if (state.modelFile && packs.some((p) => p.file === state.modelFile)) dom.modelSelect.value = state.modelFile;
  }
  // variant
  const pack = currentPack();
  const options = pack && pack.langs && pack.langs.length > 1 ? pack.langs.map((code, i) => ({ code, label: variantLabel(pack, code, i) })) : [];
  dom.variantWrap.hidden = options.length <= 1;
  if (options.length > 1) {
    dom.variantSelect.innerHTML = options.map((o) => `<option value="${esc(o.code)}">${esc(o.label)}</option>`).join('');
    dom.variantSelect.value = currentLangs(pack);
  }
  // settings default model
  if (dom.modelDefault) {
    if (!packs.length) {
      dom.modelDefault.innerHTML = '<option value="">بسته‌ای نصب نیست</option>';
      dom.modelDefault.disabled = true;
    } else {
      dom.modelDefault.disabled = false;
      dom.modelDefault.innerHTML = packs.map((p) => `<option value="${esc(p.file)}">${esc(packTitle(p))}</option>`).join('');
      dom.modelDefault.value = packs.some((p) => p.file === state.settings.defaultModel) ? state.settings.defaultModel : packs[0].file;
    }
  }
}

async function refreshModels() {
  if (!goftar?.listModels) return;
  try {
    const r = await goftar.listModels();
    state.installed = r?.installed || [];
    if (!state.catalog.models.length && r?.catalog?.length) state.catalog.models = r.catalog;
  } catch (err) { console.warn('[goftar] listModels failed:', err); }
  ensureModelSelection();
  renderModelSelects();
}

/* ---------------------------------------------------------------- toasts */
let toastSeq = 0;
const toastTimers = new Map();
function showToast(message, variant = 'default', opts = {}) {
  const box = dom.toasts;
  if (!box) return;
  const id = opts.id || `t${++toastSeq}`;
  const existing = box.querySelector(`[data-toast-id="${cssEsc(id)}"]`);
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = `toast toast--${variant}`;
  el.dataset.toastId = String(id);
  el.setAttribute('role', variant === 'error' ? 'alert' : 'status');
  const icoName = variant === 'error' ? 'alert' : variant === 'success' ? 'checkCircle' : 'info';
  el.innerHTML = `<span class="toast-ico">${icon(icoName, 18)}</span><p class="toast-msg"></p>`;
  $('.toast-msg', el).textContent = message;
  if (opts.action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-action'; b.textContent = opts.action.label;
    b.addEventListener('click', () => { dismissToast(id); try { opts.action.onClick(); } catch (err) { console.error(err); } });
    el.appendChild(b);
  }
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'toast-close'; close.setAttribute('aria-label', 'بستن اعلان');
  close.innerHTML = icon('x', 14);
  close.addEventListener('click', () => dismissToast(id));
  el.appendChild(close);
  box.appendChild(el);
  while (box.children.length > 4) box.firstElementChild.remove();
  const dur = opts.duration ?? (variant === 'error' ? 7000 : 4200);
  clearTimeout(toastTimers.get(id));
  toastTimers.set(id, setTimeout(() => dismissToast(id), dur));
}
function dismissToast(id) {
  const el = dom.toasts.querySelector(`[data-toast-id="${cssEsc(id)}"]`);
  if (!el) return;
  clearTimeout(toastTimers.get(id)); toastTimers.delete(id);
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 170);
}

/* ---------------------------------------------------------------- dialog */
function confirmDialog({ title, body, confirmLabel = 'تأیید', cancelLabel = 'منصرف شدم', danger = true }) {
  return new Promise((resolve) => {
    const dlg = dom.confirmDialog;
    dom.dlgTitle.textContent = title;
    dom.dlgBody.textContent = body;
    dom.dlgConfirm.textContent = confirmLabel;
    dom.dlgConfirm.className = `btn ${danger ? 'btn--danger' : 'btn--primary'}`;
    dom.dlgCancel.textContent = cancelLabel;
    let settled = false;
    const finish = (val) => {
      if (settled) return; settled = true;
      dom.dlgConfirm.onclick = null; dom.dlgCancel.onclick = null;
      dlg.removeEventListener('close', onClose); dlg.removeEventListener('click', onBackdrop);
      if (dlg.open) dlg.close();
      resolve(val);
    };
    const onClose = () => finish(dlg.returnValue === 'confirm');
    const onBackdrop = (e) => { if (e.target === dlg) finish(false); };
    dom.dlgConfirm.onclick = () => finish(true);
    dom.dlgCancel.onclick = () => finish(false);
    dlg.addEventListener('close', onClose);
    dlg.addEventListener('click', onBackdrop);
    dlg.returnValue = '';
    dlg.showModal();
    dom.dlgCancel.focus();
  });
}

/* ---------------------------------------------------------------- tabs */
function goto(tab, { focus = false } = {}) {
  if (!TABS.includes(tab)) tab = 'transcribe';
  state.tab = tab;
  for (const view of $$('.view')) view.hidden = view.dataset.view !== tab;
  for (const b of $$('.nav-item')) {
    const on = b.dataset.tab === tab;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (location.hash !== `#${tab}`) { try { history.replaceState(null, '', `#${tab}`); } catch { /* ignore */ } }
  try { goftar?.setWindowTitle?.(TAB_TITLES[tab] || ''); } catch { /* ignore */ }
  if (dom.main) dom.main.scrollTop = 0;
  if (tab === 'models') renderModels();
  if (tab === 'settings') renderSettings();
  if (tab === 'transcribe') requestAnimationFrame(() => modeSegCtl?.place());
  if (tab === 'settings') requestAnimationFrame(() => themeSegCtl?.place());
  if (focus) { const h = $(`.view[data-view="${tab}"] h1`); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
}

/* ---------------------------------------------------------------- sidebar */
function updatePresentation() {
  const u = state.update || { status: 'idle' };
  const st = state.checkingUpdate ? 'checking' : (u.status || 'idle');
  const ver = fa(u.currentVersion || state.appInfo?.version || state.settings.version || '');
  const latest = fa(u.latestVersion || '');
  const devNote = /حالت توسعه/.test(u.notes || '');
  switch (st) {
    case 'checking':
      return { side: 'در حال بررسی به‌روزرسانی…', sideTone: 'busy', text: 'در حال بررسی به‌روزرسانی…', tone: 'busy', install: false, checking: true };
    case 'available':
      return { side: 'نسخهٔ تازه موجود است', sideTone: 'accent', text: `نسخهٔ ${latest} برای نصب موجود است.`, tone: 'accent', install: true };
    case 'downloading':
      return { side: `دریافت به‌روزرسانی ${faPct(u.progress || 0)}`, sideTone: 'accent', text: `در حال دریافت به‌روزرسانی… ${faPct(u.progress || 0)}`, tone: 'busy', install: true, busyInstall: true, bar: u.progress || 0 };
    case 'downloaded':
      return { side: 'آمادهٔ نصب', sideTone: 'accent', text: 'به‌روزرسانی آماده است؛ برنامه به‌زودی بسته و دوباره باز می‌شود.', tone: 'accent', install: false };
    case 'error':
      return { side: 'به‌روزرسانی بررسی نشد', sideTone: 'warn', text: 'بررسی یا دریافت به‌روزرسانی ممکن نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.', tone: 'error', install: false };
    case 'not-available':
      return { side: devNote ? 'بررسی در نسخهٔ نصب‌شده' : 'برنامه به‌روز است', sideTone: 'neutral', text: devNote ? (u.notes || '') : `برنامه به‌روز است (نسخهٔ ${ver}).`, tone: 'neutral', install: false };
    default:
      return { side: 'به‌روزرسانی بررسی نشده', sideTone: 'neutral', text: 'هنوز بررسی نشده است.', tone: 'neutral', install: false };
  }
}

function renderDlChip() {
  const first = state.downloads.entries().next();
  if (first.done) { dom.dlChip.hidden = true; return; }
  const [file, d] = first.value;
  const count = state.downloads.size;
  dom.dlChip.hidden = false;
  dom.dlName.textContent = count > 1 ? `دانلود ${d.name || file} و ${faInt(count - 1)} بستهٔ دیگر` : `دانلود ${d.name || file}`;
  const ratio = d.phase === 'download' && d.total > 0 ? Math.max(0, Math.min(1, d.received / d.total)) : null;
  dom.dlBarWrap.classList.toggle('bar--indet', ratio == null);
  dom.dlBarFill.style.width = ratio == null ? '' : `${Math.round(ratio * 100)}%`;
  dom.dlPct.textContent = d.phase === 'download' ? (ratio == null ? '' : faPct(ratio)) : (d.phase === 'extract' ? 'استخراج' : 'بررسی');
}

function renderSidebar() {
  const ver = state.appInfo?.version || state.settings.version || '1.0.0';
  dom.sideVersion.textContent = `نسخهٔ ${fa(ver)}`;
  const u = updatePresentation();
  dom.sideUpdate.textContent = u.side;
  dom.sideStatus.dataset.tone = u.sideTone;
  dom.sideStatus.title = `${u.side}؛ برای دیدن بخش به‌روزرسانی بزن`;
  renderDlChip();
}

/* ---------------------------------------------------------------- update handling */
function renderUpdatePanel() {
  if (!dom.updateText) return;
  const u = updatePresentation();
  dom.updateText.textContent = u.text;
  dom.updateText.closest('.update-line').dataset.tone = u.tone;
  dom.updateBar.hidden = u.bar == null;
  if (u.bar != null) dom.updateBarFill.style.width = `${Math.round(Math.max(0, Math.min(1, u.bar)) * 100)}%`;
  dom.btnCheckUpdate.disabled = !!u.checking || !!u.busyInstall || state.installingUpdate;
  dom.btnCheckUpdateLabel.textContent = u.checking ? 'در حال بررسی…' : 'بررسی به‌روزرسانی';
  dom.btnInstallUpdate.hidden = !u.install;
  dom.btnInstallUpdate.disabled = !!u.busyInstall || !!state.installingUpdate;
  const label = dom.btnInstallUpdate.querySelector('span:last-child');
  if (label) label.textContent = (u.busyInstall || state.installingUpdate) ? 'در حال دریافت…' : 'نصب به‌روزرسانی';
}

function announceUpdate(info, announce = true) {
  if (!info) return;
  const prev = state.update?.status;
  state.update = { ...state.update, ...info };
  renderSidebar(); renderUpdatePanel();
  if (!announce) return;
  const v = info.latestVersion || '';
  if (info.status === 'available' && state.updateNotified !== `available:${v}`) {
    state.updateNotified = `available:${v}`;
    showToast(`نسخهٔ ${fa(v)} آمادهٔ نصب است.`, 'info', { duration: 8000, action: { label: 'نصب به‌روزرسانی', onClick: installUpdate } });
  } else if (info.status === 'downloaded' && prev !== 'downloaded') {
    state.updateNotified = 'downloaded';
    showToast('به‌روزرسانی آماده است؛ برنامه دوباره راه‌اندازی می‌شود.', 'success', { duration: 7000 });
  } else if (info.status === 'error' && prev !== 'error') {
    state.updateNotified = 'error';
    showToast('به‌روزرسانی دریافت نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.', 'error');
  }
}

async function checkUpdateNow() {
  if (!goftar?.checkForUpdate || state.checkingUpdate) return;
  state.checkingUpdate = true; renderUpdatePanel(); renderSidebar();
  let info = null;
  try { info = await goftar.checkForUpdate(false); } catch (err) { info = { status: 'error', error: String(err?.message || err) }; }
  state.checkingUpdate = false;
  if (info) announceUpdate(info, false);
  renderUpdatePanel(); renderSidebar();
  const st = state.update?.status;
  if (st === 'not-available') {
    const dev = /حالت توسعه/.test(state.update.notes || '');
    showToast(dev ? state.update.notes : 'برنامه به‌روز است.', dev ? 'info' : 'success');
  } else if (st === 'available') {
    const v = state.update.latestVersion || '';
    if (state.updateNotified !== `available:${v}`) {
      state.updateNotified = `available:${v}`;
      showToast(`نسخهٔ ${fa(v)} آمادهٔ نصب است.`, 'info', { duration: 8000, action: { label: 'نصب به‌روزرسانی', onClick: installUpdate } });
    }
  } else if (st === 'error') {
    showToast('بررسی به‌روزرسانی ممکن نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.', 'error');
  } else if (st === 'downloading' || st === 'downloaded') {
    showToast(st === 'downloaded' ? 'به‌روزرسانی آماده است؛ برنامه دوباره راه‌اندازی می‌شود.' : 'به‌روزرسانی در حال دریافت است…', 'info');
  } else {
    showToast('بررسی به‌روزرسانی انجام نشد. کمی بعد دوباره تلاش کن.', 'error');
  }
}

async function installUpdate() {
  if (!goftar?.downloadAndInstallUpdate || state.installingUpdate) return;
  if (state.update?.status === 'downloading') return;
  state.installingUpdate = true; renderUpdatePanel();
  let res;
  try { res = await goftar.downloadAndInstallUpdate(); } catch (err) { res = { ok: false, error: String(err?.message || err) }; }
  state.installingUpdate = false; renderUpdatePanel();
  if (!res?.ok) showToast(res?.error || 'نصب به‌روزرسانی شروع نشد. دوباره تلاش کن.', 'error');
}

/* ---------------------------------------------------------------- settings render & apply */
let savedToastTimer = 0;
function scheduleSavedToast() {
  clearTimeout(savedToastTimer);
  savedToastTimer = setTimeout(() => showToast('ذخیره شد.', 'success', { id: 'settings-saved', duration: 1800 }), 420);
}

function serverUrls() {
  const port = (state.server && state.server.port) || state.settings.localServerPort || 47821;
  const base = `http://127.0.0.1:${port}/v1`;
  return { base, models: `${base}/models`, transcribe: `${base}/audio/transcriptions` };
}

function renderServer() {
  if (!dom.serverStatusRow) return;
  const s = state.settings, st = state.server || {};
  const enabled = !!s.localServerEnabled;
  const port = st.port || s.localServerPort || 47821;
  const urls = serverUrls();
  for (const node of $$('.ep-url')) node.textContent = urls[node.dataset.ep] || '';
  for (const b of $$('[data-copy-ep]')) b.dataset.copy = urls[b.dataset.copyEp] || '';
  dom.serverModelExample.textContent = currentPack()?.file || 'fa.tzf';
  let tone = 'off', parts;
  if (!enabled) parts = ['سرور محلی خاموش است. برای استفاده در T3 Code روشنش کن.'];
  else if (st.running) {
    tone = 'ok';
    const url = document.createElement('span');
    url.className = 'server-url'; url.dir = 'ltr'; url.textContent = `http://127.0.0.1:${port}/v1`;
    parts = ['فعال روی ', url];
  } else if (st.error) {
    tone = 'err';
    parts = [`روشن نشد: پورت ${fa(port)} در استفاده است یا در دسترس نیست. پورت دیگری انتخاب کن.`];
  } else parts = ['در حال راه‌اندازی…'];
  dom.serverStatusRow.dataset.tone = tone;
  dom.serverStatusText.replaceChildren(...parts.map((p) => (typeof p === 'string' ? document.createTextNode(p) : p)));
}

function renderInfo() {
  const ver = state.appInfo?.version || state.settings.version || '1.0.0';
  if (dom.infoVersion) dom.infoVersion.textContent = fa(ver);
  if (dom.aboutVersion) dom.aboutVersion.textContent = fa(ver);
  if (dom.infoDataDir) dom.infoDataDir.textContent = state.appInfo?.dataDir || '—';
  if (dom.infoFeedUrl) dom.infoFeedUrl.textContent = state.appInfo?.updateFeed || '';
  if (dom.btnFeed) dom.btnFeed.disabled = !state.appInfo?.updateFeed;
}

function renderSettings() {
  if (!dom.themeSeg) return;
  const s = state.settings;
  themeSegCtl?.select(s.theme || 'system', { silent: true });
  dom.autoDetectSetting.checked = !!s.autoDetect;
  dom.autoUpdate.checked = !!s.autoUpdate;
  dom.startWithWindows.checked = !!s.startWithWindows;
  dom.trayEnabled.checked = !!s.trayEnabled;
  dom.localServerEnabled.checked = !!s.localServerEnabled;
  if (document.activeElement !== dom.serverPort) {
    dom.serverPort.value = String(s.localServerPort || 47821);
    dom.serverPort.removeAttribute('aria-invalid');
    dom.serverPortError.hidden = true;
  }
  if (dom.modelDefault && !dom.modelDefault.options.length) renderModelSelects();
  renderUpdatePanel(); renderServer(); renderInfo();
  requestAnimationFrame(() => themeSegCtl?.place());
}

function syncStageAutoDetect() { dom.autoDetectToggle.checked = !!state.settings.autoDetect; }

async function applySetting(patch) {
  if (!goftar?.setSettings) return;
  const prev = { ...state.settings };
  state.settings = { ...state.settings, ...patch };
  if ('theme' in patch) applyTheme(state.settings.theme);
  try {
    const saved = await goftar.setSettings(patch);
    if (saved) {
      state.settings = { ...state.settings, ...saved };
      if ('theme' in patch) applyTheme(state.settings.theme);
    }
    if ('localServerEnabled' in patch || 'localServerPort' in patch) {
      try { state.server = await goftar.getServerStatus(); } catch { /* ignore */ }
    }
    if ('defaultModel' in patch) {
      state.modelFile = state.settings.defaultModel;
      LS.set('goftar.model', state.modelFile);
    }
    syncStageAutoDetect();
    renderModelSelects(); renderSettings(); renderSidebar();
    scheduleSavedToast();
  } catch (err) {
    console.error('[goftar] setSettings failed:', err);
    state.settings = prev;
    applyTheme(prev.theme);
    syncStageAutoDetect();
    renderModelSelects(); renderSettings(); renderSidebar();
    showToast('تنظیم ذخیره نشد. دوباره تلاش کن.', 'error');
  }
}

function commitPort() {
  const raw = toLatinDigits(dom.serverPort.value.trim());
  const n = Number(raw);
  const valid = /^\d+$/.test(raw) && Number.isInteger(n) && n >= 1024 && n <= 65535;
  const errEl = dom.serverPortError;
  if (!valid) {
    dom.serverPort.setAttribute('aria-invalid', 'true');
    errEl.textContent = 'شمارهٔ پورت باید عددی بین ۱۰۲۴ تا ۶۵۵۳۵ باشد.';
    errEl.hidden = false;
    return;
  }
  dom.serverPort.removeAttribute('aria-invalid');
  errEl.hidden = true; errEl.textContent = '';
  dom.serverPort.value = String(n);
  if (n !== state.settings.localServerPort) applySetting({ localServerPort: n });
}

/* ---------------------------------------------------------------- models view */
const searchNorm = (s) => String(s || '').replace(/[\u200c\u0640]/g, '').replace(/[يئى]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').toLowerCase();
function packSearchText(p) {
  return [p.nameFa, p.nameEn, p.file, ...(p.langs || []), ...(p.langNamesFa || [])].join(' ');
}
function progressLabel(d) {
  if (d.phase === 'extract') return 'در حال استخراج بسته…';
  if (d.phase === 'verify') return 'در حال بررسی فایل…';
  if (d.total > 0) return `در حال دانلود… ${faDec(d.received / 1048576, 1)} از ${faDec(d.total / 1048576, 1)} مگابایت`;
  return 'در حال دانلود…';
}

function packRowHTML(p) {
  const inst = state.installed.find((m) => m.file === p.file);
  const dl = state.downloads.get(p.file);
  const manual = !!p.manual;
  let badge = '';
  if (inst) badge = (p.bundled && inst.source !== 'imported') ? '<span class="badge badge--brand">همراه برنامه</span>' : '<span class="badge badge--ok">نصب‌شده</span>';
  const subParts = [];
  if (!manual) { subParts.push(`<bdi dir="ltr">${esc(p.nameEn)}</bdi>`); if (Number.isFinite(p.downloadMb)) subParts.push(`${faDec(p.downloadMb, 1)} مگابایت`); }
  if (!manual && p.langs.length > 1) subParts.push(`${faInt(p.langs.length)} زبان`);
  if (manual) subParts.push('بستهٔ دستی');
  let side = '';
  if (inst && !dl) side += `<button class="icon-btn icon-btn--danger" type="button" data-action="delete" data-file="${esc(p.file)}" title="حذف بسته" aria-label="حذف بستهٔ ${esc(p.nameFa)}">${icon('trash', 18)}</button>`;
  if (!inst && !dl) side += `<button class="btn btn--tonal btn--sm" type="button" data-action="download" data-file="${esc(p.file)}">${icon('download', 16)}<span>دانلود</span></button>`;
  let progress = '';
  if (dl) {
    const ratio = dl.phase === 'download' && dl.total > 0 ? Math.min(1, dl.received / dl.total) : null;
    const indet = ratio == null;
    progress = `<div class="pack-progress" data-progress-for="${esc(p.file)}">
      <div class="bar${indet ? ' bar--indet' : ''}"><span class="bar-fill"${ratio == null ? '' : ` style="width:${Math.round(ratio * 100)}%"`}></span></div>
      <div class="pack-progress-meta">
        <span class="pp-label">${esc(progressLabel(dl))}</span>
        <span class="pp-pct">${ratio == null ? '' : faPct(ratio)}</span>
        <button class="btn btn--ghost btn--sm" type="button" data-action="cancel-download" data-file="${esc(p.file)}">لغو</button>
      </div>
    </div>`;
  }
  return `<article class="pack-row" data-file="${esc(p.file)}">
    <div class="pack-main"><h3 class="pack-name">${esc(p.nameFa)}</h3><p class="pack-sub">${subParts.join(' · ')}</p></div>
    <div class="pack-side">${badge}${side}</div>
    ${progress}
  </article>`;
}

function renderModels() {
  if (!dom.packList) return;
  const catalogFiles = new Set(state.catalog.models.map((p) => p.file));
  const manual = state.installed.filter((im) => !catalogFiles.has(im.file)).map((im) => importedPack(im.file));
  const all = [...manual, ...state.catalog.models];
  const q = searchNorm(state.search);
  const filtered = q ? all.filter((p) => searchNorm(packSearchText(p)).includes(q)) : all;
  dom.packCount.textContent = `${faInt(filtered.length)} بسته`;
  dom.packSearchClear.hidden = !state.search;
  if (!filtered.length) {
    dom.packList.innerHTML = `<div class="list-empty">
      <span class="list-empty-ico">${icon('search', 22)}</span>
      <p class="list-empty-title">بسته‌ای با این نام پیدا نشد</p>
      <p class="list-empty-text">نام دیگری را امتحان کن یا نام انگلیسی زبان را بنویس؛ مثلاً «فرانسوی» یا French.</p>
      <button class="btn btn--outline btn--sm" type="button" data-action="clear-search">پاک کردن جست‌وجو</button>
    </div>`;
    return;
  }
  dom.packList.innerHTML = filtered.map(packRowHTML).join('');
}

function updateProgressDOM(file) {
  const d = state.downloads.get(file);
  if (!d) return;
  for (const node of $$(`[data-progress-for="${cssEsc(file)}"]`)) {
    const ratio = d.phase === 'download' && d.total > 0 ? Math.max(0, Math.min(1, d.received / d.total)) : null;
    const bar = $('.bar', node), fill = $('.bar-fill', node), lab = $('.pp-label', node), pct = $('.pp-pct', node);
    if (bar) bar.classList.toggle('bar--indet', ratio == null);
    if (fill) fill.style.width = ratio == null ? '' : `${Math.round(ratio * 100)}%`;
    if (lab) lab.textContent = progressLabel(d);
    if (pct) pct.textContent = ratio == null ? '' : faPct(ratio);
  }
  renderDlChip();
}

function onModelProgress(p) {
  if (!p || !state.downloads.has(p.file)) return;
  const d = state.downloads.get(p.file);
  d.phase = p.phase || 'download';
  d.received = Number(p.received) || 0;
  d.total = Number(p.total) || 0;
  if (d.phase === 'download' && d.total > 0) d.ratio = Math.min(1, d.received / d.total);
  updateProgressDOM(p.file);
}

async function startDownload(file) {
  if (!goftar?.downloadModel || state.downloads.has(file)) return;
  const pack = packByFile(file);
  const name = pack?.nameFa || file;
  state.downloads.set(file, { phase: 'download', received: 0, total: 0, ratio: 0, name });
  renderModels(); renderDlChip();
  let res;
  try { res = await goftar.downloadModel(file); }
  catch (err) { res = { ok: false, error: String(err?.message || err) }; }
  state.downloads.delete(file);
  await refreshModels();
  renderModels(); renderDlChip();
  if (res?.ok) showToast(`بستهٔ «${name}» نصب شد.`, 'success');
  else {
    const msg = res?.error || 'دانلود بسته کامل نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.';
    if (/لغو/.test(msg)) showToast('دانلود لغو شد.', 'default');
    else showToast(msg, 'error');
  }
}

async function cancelDownload(file) {
  if (!goftar?.cancelModelDownload) return;
  try { await goftar.cancelModelDownload(file); } catch (err) { console.warn('[goftar] cancel download failed:', err); }
}

async function askDelete(file) {
  const pack = packByFile(file);
  const name = pack?.nameFa || file;
  const isLast = state.installed.length <= 1;
  const body = isLast
    ? 'این آخرین بستهٔ نصب‌شده است. بعد از حذف، تا وقتی دوباره بسته‌ای دانلود نکنی رونویسی ممکن نیست.'
    : 'بعد از حذف، برای استفادهٔ دوباره باید بسته را از نو دانلود کنی.';
  const ok = await confirmDialog({ title: `بستهٔ «${name}» حذف شود؟`, body, confirmLabel: 'حذف بسته', cancelLabel: 'منصرف شدم', danger: true });
  if (!ok) return;
  let res;
  try { res = await goftar.deleteModel(file); } catch (err) { res = { ok: false, error: String(err?.message || err) }; }
  if (!res?.ok) { showToast(res?.error || 'حذف بسته انجام نشد. دوباره تلاش کن.', 'error'); return; }
  if (state.modelFile === file) state.modelFile = null;
  try { const s = await goftar.getSettings(); if (s) state.settings = { ...state.settings, ...s }; } catch { /* ignore */ }
  await refreshModels();
  renderSettings(); renderModels(); renderDeck(); renderSheet();
  showToast(`بستهٔ «${name}» حذف شد.`, 'success');
}

async function importPack() {
  if (!goftar?.importModel) return;
  let res;
  try { res = await goftar.importModel(); } catch (err) { res = { ok: false, error: String(err?.message || err) }; }
  if (res?.ok) {
    await refreshModels(); renderModels(); renderSettings(); renderDeck(); renderSheet();
    showToast(`بستهٔ «${res.file}» اضافه شد.`, 'success');
  } else if (res?.error && !/لغو/.test(res.error)) showToast(res.error, 'error');
}

/* ---------------------------------------------------------------- modes & deck */
function isFileRunning() { return ['preparing', 'detecting', 'loading', 'transcribing'].includes(tx.filePhase); }
function isBusyAny() { return isFileRunning() || tx.live.active || tx.live.starting || tx.live.stopping; }
function syncModeSeg() { modeSegCtl?.select(tx.mode, { silent: true }); }
function setMode(mode) {
  tx.mode = mode === 'mic' ? 'mic' : 'file';
  LS.set('goftar.mode', tx.mode);
  syncModeSeg(); renderDeck();
}
function onModeChange(value) {
  if (value === tx.mode) return;
  if (tx.live.active || tx.live.starting || tx.live.stopping) { syncModeSeg(); showToast('اول ضبط را متوقف کن.', 'info'); return; }
  if (isFileRunning()) cancelFileRun(false);
  setMode(value);
}

function renderDeck() {
  if (!dom.deck) return;
  const fileMode = tx.mode === 'file';
  dom.deck.dataset.mode = tx.mode;
  dom.dropzone.hidden = !(fileMode && !tx.file);
  dom.fileCard.hidden = !(fileMode && !!tx.file);
  dom.micDeck.hidden = fileMode;

  if (tx.file) {
    dom.fileName.textContent = tx.file.name;
    dom.fileName.title = tx.file.name;
    const ext = (tx.file.name.split('.').pop() || '').toUpperCase();
    dom.fileMeta.textContent = [faBytes(tx.file.size), /^[A-Z0-9]{1,5}$/.test(ext) ? ext : ''].filter(Boolean).join(' · ');
  }
  const running = isFileRunning();
  const phase = tx.filePhase;
  const showCard = fileMode && !!tx.file;
  dom.btnRemoveFile.hidden = !showCard || running;
  dom.fileRun.hidden = !(showCard && running);
  dom.fileError.hidden = !(showCard && phase === 'error' && !!tx.fileError);
  dom.btnCancelRun.hidden = !(showCard && running);
  dom.btnTranscribe.hidden = !showCard || running;
  dom.btnTranscribe.disabled = running;
  dom.btnGoModels.hidden = !(showCard && phase === 'error' && !!tx.fileError?.goModels);
  dom.fileReadyHint.hidden = !(showCard && !running && phase !== 'error');
  dom.fileReadyHint.textContent = phase === 'done' ? 'متن آماده است؛ می‌توانی دوباره هم رونویسی کنی.' : 'آمادهٔ رونویسی است.';
  dom.btnTranscribeLabel.textContent = phase === 'error' ? 'تلاش دوباره' : (phase === 'done' ? 'رونویسی دوباره' : 'رونویسی فایل');

  if (showCard && running) {
    let label = 'در حال آماده‌سازی…', ratio = null;
    if (phase === 'detecting') label = 'در حال تشخیص زبان…';
    else if (phase === 'loading') { label = 'در حال بارگذاری بستهٔ زبان…'; ratio = tx.fileProgress; }
    else if (phase === 'transcribing') {
      if (tx.fileGotProgress) { label = 'در حال رونویسی…'; ratio = tx.fileProgress; }
      else label = 'در حال رمزگشایی صدا…';
    }
    dom.fileRunLabel.textContent = label;
    dom.fileBar.classList.toggle('bar--indet', ratio == null);
    dom.fileBarFill.style.width = ratio == null ? '' : `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
    dom.fileRunPct.textContent = ratio == null ? '' : faPct(ratio);
  }
  if (showCard && phase === 'error' && tx.fileError) {
    dom.fileErrorText.textContent = tx.fileError.text || '';
    dom.fileErrorDetail.hidden = !tx.fileError.detail;
    dom.fileErrorDetail.textContent = tx.fileError.detail || '';
  }

  // microphone deck
  const L = tx.live;
  dom.micDeck.classList.toggle('is-recording', !!L.active);
  dom.recBtn.classList.toggle('is-recording', !!L.active);
  dom.recBtn.classList.toggle('is-busy', !!(L.starting || L.stopping));
  dom.recBtn.disabled = !!(L.starting || L.stopping);
  dom.recBtn.setAttribute('aria-pressed', L.active ? 'true' : 'false');
  dom.recBtn.setAttribute('aria-label', L.active ? 'توقف ضبط و دریافت متن' : (L.starting ? 'ضبط در حال آماده‌سازی' : 'شروع ضبط'));
  dom.wave.classList.toggle('is-live', !!L.active);
  if (L.active) {
    dom.micState.textContent = 'در حال شنیدن…';
    dom.micHint.textContent = 'برای پایان بزن یا Esc را فشار بده.';
  } else if (L.starting) {
    dom.micState.textContent = L.loadRatio != null && L.loadRatio < 1 ? `در حال آماده‌سازی موتور… ${faPct(L.loadRatio)}` : 'در حال آماده‌سازی موتور…';
    dom.micHint.textContent = 'چند لحظه صبر کن…';
  } else if (L.stopping) {
    dom.micState.textContent = 'در حال نوشتن متن…';
    dom.micHint.textContent = 'صبر کن تا جملهٔ آخر کامل شود.';
  } else {
    dom.micState.textContent = 'آمادهٔ ضبط';
    dom.micHint.innerHTML = 'برای شروع بزن یا <kbd class="kbd" dir="ltr">Ctrl+Shift+R</kbd> را فشار بده.';
  }
  const micErr = (!L.active && !L.starting && !L.stopping) ? L.error : null;
  dom.micError.hidden = !micErr;
  if (micErr) {
    dom.micErrorText.textContent = micErr.text || '';
    dom.micGoModels.hidden = !micErr.goModels;
  }
}

/* ---------------------------------------------------------------- sheet & transcript rendering */
function buildEmptySheet(kind = 'idle') {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-empty';
  wrap.dataset.kind = kind;
  const title = kind === 'no-speech' ? 'متنی شنیده نشد' : 'هنوز متنی نیست';
  const text = kind === 'no-speech'
    ? 'چیزی شبیه گفتار در این صدا نبود. بلندتر و نزدیک‌تر به میکروفون امتحان کن یا فایل دیگری را امتحان کن.'
    : 'یک فایل انتخاب کن یا ضبط را شروع کن؛ متن همان لحظه اینجا نوشته می‌شود.';
  wrap.innerHTML = `<svg class="empty-art" width="96" height="62" viewBox="0 0 96 62" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M10 46h76" stroke="currentColor" stroke-width="1.75"/>
      <g stroke="currentColor" stroke-width="1.75">
        <path class="art-bar" d="M24 46V37"/><path class="art-bar" d="M33 46V28"/><path class="art-bar art-bar--tall" d="M42 46V15"/><path class="art-bar" d="M51 46V26"/><path class="art-bar" d="M60 46V34"/>
      </g>
      <path class="art-caret" d="M72 30v16" stroke="currentColor" stroke-width="2.5"/>
    </svg>
    <p class="empty-title"></p>
    <p class="empty-text"></p>`;
  $('.empty-title', wrap).textContent = title;
  $('.empty-text', wrap).textContent = text;
  return wrap;
}

function renderTranscript() {
  if (!dom.sheetBody) return;
  const body = dom.sheetBody;
  const committed = tx.committed, open = tx.open || [], tail = tx.tail || [];
  if (!committed.length && !open.length && !tail.length) {
    const kind = tx.hasResult && !isBusyAny() ? 'no-speech' : 'idle';
    const cur = body.querySelector('.sheet-empty');
    if (!cur || cur.dataset.kind !== kind) body.replaceChildren(buildEmptySheet(kind));
    tx.speaking = -1;
    return;
  }
  const seekable = !!(tx.result?.audioUrl && tx.hasResult && !open.length && !tail.length && !isBusyAny());
  const frag = document.createDocumentFragment();
  let prevBreak = true;
  const appendGroup = (list, classFn, indexBase) => {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w) continue;
      const txt = w.text == null ? '' : String(w.text);
      if (!txt) continue;
      if (/^\n+$/.test(txt)) {
        if (txt.length >= 2) { const brk = document.createElement('span'); brk.className = 'para-break'; frag.appendChild(brk); }
        else frag.appendChild(document.createElement('br'));
        prevBreak = true;
        continue;
      }
      if (!prevBreak && !w.join) frag.appendChild(document.createTextNode(' '));
      const s = document.createElement('span');
      const extra = classFn ? classFn(i, w, list) : '';
      s.className = 'w' + (extra ? ` ${extra}` : '');
      s.textContent = txt;
      if (seekable && indexBase != null && typeof w.start === 'number') {
        s.dataset.i = String(indexBase + i);
        s.dataset.start = String(w.start);
        s.classList.add('w--seek');
        s.title = `پخش از ${faClock(w.start)}`;
      }
      frag.appendChild(s);
      prevBreak = false;
    }
  };
  appendGroup(committed, null, 0);
  appendGroup(open, (i, w, list) => (i === list.length - 1 ? 'w--open w--current' : 'w--open'), null);
  appendGroup(tail, () => 'w--tail', null);
  body.replaceChildren(frag);
  tx.speaking = -1;
  if (tx.follow) body.scrollTop = body.scrollHeight;
}

function renderSheet() {
  if (!dom.sheetState) return;
  const running = isBusyAny();
  let stateText = 'آماده', stateTone = 'idle';
  if (tx.live.active) { stateText = 'در حال شنیدن…'; stateTone = 'live'; }
  else if (tx.live.starting) { stateText = 'در حال آماده‌سازی…'; stateTone = 'busy'; }
  else if (tx.live.stopping) { stateText = 'در حال نوشتن متن…'; stateTone = 'busy'; }
  else if (isFileRunning()) {
    stateText = tx.filePhase === 'transcribing' && tx.fileGotProgress ? 'در حال رونویسی…' : (tx.filePhase === 'detecting' ? 'در حال تشخیص زبان…' : 'در حال آماده‌سازی…');
    stateTone = 'busy';
  } else if (tx.hasResult) { stateText = 'انجام شد'; stateTone = 'done'; }
  else if (tx.mode === 'file' && tx.filePhase === 'error') { stateText = 'انجام نشد'; stateTone = 'error'; }
  else if (tx.mode === 'mic' && tx.live.error) { stateText = 'شروع نشد'; stateTone = 'error'; }
  dom.sheetState.dataset.tone = stateTone;
  dom.sheetStateText.textContent = stateText;

  const r = tx.result, det = tx.detected;
  let langText = '';
  if (tx.hasResult && r) {
    if (det && det.confident) langText = `تشخیص زبان: ${det.langName}${det.p != null ? ` (${faPct(det.p)})` : ''}`;
    else if (r.lang) langText = langNameFa(r.lang);
  }
  dom.langChip.hidden = !langText; dom.langChip.textContent = langText;

  let speedText = '';
  if (tx.hasResult && r && Number.isFinite(r.rtf) && r.rtf > 0) {
    const speed = 1 / r.rtf;
    if (speed >= 0.05) speedText = `×${faDec(speed, speed >= 10 ? 0 : 1)} سریع‌تر از زمان واقعی`;
  }
  dom.speedChip.hidden = !speedText; dom.speedChip.textContent = speedText;

  let countText = '';
  if (tx.hasResult && r) {
    const wc = tx.committed.filter((w) => w && w.text && !/^\n+$/.test(w.text)).length;
    const cc = (r.text || '').length;
    if (wc) countText = `${faInt(wc)} کلمه · ${faInt(cc)} نویسه`;
  }
  dom.countChip.hidden = !countText; dom.countChip.textContent = countText;

  const showReoffer = !!(tx.reoffer && tx.hasResult && !running);
  dom.reoffer.hidden = !showReoffer;
  if (showReoffer) {
    const ro = tx.reoffer;
    dom.reofferText.textContent = `به نظر می‌رسد زبان این ضبط ${ro.langName} باشد${ro.p != null ? ` (${faPct(ro.p)} اطمینان)` : ''}.`;
  }

  dom.playerRow.hidden = !(tx.hasResult && !!tx.result?.audioUrl && !running);

  const canAct = !!(tx.hasResult && tx.result?.text && tx.result.text.trim() && !running);
  dom.btnCopy.disabled = !canAct; dom.btnSaveTxt.disabled = !canAct; dom.btnSaveSrt.disabled = !canAct;
  const hasAnything = tx.hasResult || tx.committed.length > 0 || tx.open.length > 0 || tx.tail.length > 0 || !!tx.fileError || !!tx.live.error || tx.filePhase === 'done';
  dom.btnClear.disabled = !(hasAnything && !running);
  dom.sheetBody.setAttribute('aria-live', tx.hasResult && !running ? 'polite' : 'off');
}

let trRaf = 0;
function scheduleTranscript() { if (trRaf) return; trRaf = requestAnimationFrame(() => { trRaf = 0; renderTranscript(); }); }
let deckRaf = 0;
function scheduleDeck() { if (deckRaf) return; deckRaf = requestAnimationFrame(() => { deckRaf = 0; renderDeck(); }); }

/* ---------------------------------------------------------------- playback & word highlight */
function joinWords(words) {
  let out = '';
  for (let i = 0; i < (words || []).length; i++) {
    const w = words[i];
    if (!w || typeof w.text !== 'string') continue;
    if (w.text === '\n' || w.text === '\n\n') out += w.text;
    else out += (out && !w.join ? ' ' : '') + w.text;
  }
  return out;
}

function clearSpeakingClass() {
  const prev = dom.sheetBody.querySelector('.w--speaking');
  if (prev) prev.classList.remove('w--speaking');
}
function setSpeaking(idx) {
  if (idx === tx.speaking) return;
  clearSpeakingClass();
  tx.speaking = idx;
  if (idx < 0) return;
  const el = dom.sheetBody.querySelector(`.w[data-i="${idx}"]`);
  if (!el) return;
  el.classList.add('w--speaking');
  if (tx.playing) {
    const br = dom.sheetBody.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < br.top + 10 || r.bottom > br.bottom - 10) {
      const target = dom.sheetBody.scrollTop + (r.top - br.top) - dom.sheetBody.clientHeight / 2 + r.height / 2;
      dom.sheetBody.scrollTo({ top: Math.max(0, target), behavior: prefersReduced ? 'auto' : 'smooth' });
    }
  }
}
let playerSeeking = false;
function setPlayIcon(playing) {
  if (!dom.playIco) return;
  dom.playIco.innerHTML = icon(playing ? 'pause' : 'play', 16);
  dom.btnPlay.setAttribute('aria-label', playing ? 'توقف پخش' : 'پخش');
  dom.btnPlay.title = playing ? 'توقف پخش' : 'پخش';
}
function resetPlayerUI() {
  if (!dom.playerSeek) return;
  playerSeeking = false;
  dom.playerSeek.value = '0';
  dom.playerCur.textContent = faClock(0);
  dom.playerDur.textContent = faClock(0);
  setPlayIcon(false);
}
function syncPlayerTime() {
  if (!dom.playerSeek) return;
  const a = dom.audio;
  const dur = Number.isFinite(a.duration) ? a.duration : 0;
  const cur = Number.isFinite(a.currentTime) ? a.currentTime : 0;
  dom.playerDur.textContent = faClock(dur || 0);
  if (!playerSeeking) {
    dom.playerCur.textContent = faClock(cur);
    dom.playerSeek.value = dur > 0 ? String(Math.round(Math.max(0, Math.min(1, cur / dur)) * 1000)) : '0';
  }
}
function onAudioTime() {
  if (!tx.hasResult || !tx.result?.audioUrl) return;
  const t = dom.audio.currentTime || 0;
  const ws = tx.committed;
  let idx = -1, lastEnd = -1;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w || typeof w.start !== 'number') continue;
    if (w.start > t + 0.02) break;
    idx = i;
    lastEnd = typeof w.end === 'number' ? Math.max(w.end, w.start) : w.start + 0.35;
  }
  // Hold the highlight through short word gaps; clear it in real pauses.
  if (idx >= 0 && t > lastEnd + 0.45) idx = -1;
  setSpeaking(idx);
}
function stopPlayback(clearHighlight = true) {
  try { dom.audio.pause(); } catch { /* ignore */ }
  tx.playing = false;
  if (clearHighlight) setSpeaking(-1);
}
function revokeAudio() {
  const old = tx.result?.audioUrl;
  try { dom.audio.pause(); } catch { /* ignore */ }
  dom.audio.removeAttribute('src');
  try { dom.audio.load(); } catch { /* ignore */ }
  if (old) { try { URL.revokeObjectURL(old); } catch { /* ignore */ } }
  resetPlayerUI();
}
function resetTranscript() {
  stopPlayback(true);
  revokeAudio();
  tx.committed = []; tx.open = []; tx.tail = [];
  tx.hasResult = false; tx.result = null; tx.detected = null; tx.reoffer = null;
  tx.speaking = -1; tx.playing = false; tx.follow = true;
  renderTranscript(); renderSheet();
}

function finishResult(r) {
  const words = Array.isArray(r.words) ? r.words.filter(Boolean) : [];
  stopPlayback(true);
  revokeAudio();
  tx.committed = words; tx.open = []; tx.tail = [];
  const text = (engineMod?.wordsToText ? engineMod.wordsToText(words) : joinWords(words)) || r.text || '';
  let audioUrl = null;
  const audioBlob = r.audioFile || r.audioBlob || null;
  if (audioBlob) {
    try { audioUrl = URL.createObjectURL(audioBlob); dom.audio.src = audioUrl; dom.audio.load(); } catch (err) { console.warn('[goftar] audio preview failed:', err); }
  }
  tx.hasResult = true; tx.speaking = -1; tx.follow = true; tx.playing = false;
  tx.detected = r.detected || null; tx.reoffer = null;
  tx.result = {
    text, lang: r.lang || '', rtf: Number.isFinite(r.rtf) ? r.rtf : null,
    source: r.source || 'file', audioUrl, wavBlob: r.audioBlob || null,
    fileName: r.audioName || 'goftar-audio',
  };
  renderTranscript(); renderSheet();
}

/* ---------------------------------------------------------------- error mapping */
function mapError(err, fallbackText) {
  const code = err?.code || '';
  const name = err?.name || '';
  const msg = String(err?.message || err || '').slice(0, 220);
  const detail = msg && !/engine unavailable|no-model|missing-model/.test(msg) ? msg : '';
  if (code === 'engine-unavailable') return { text: 'موتور تشخیص گفتار راه نیفتاد. دوباره تلاش کن؛ اگر درست نشد برنامه را دوباره باز کن.', retryBoot: true };
  if (code === 'no-model') return { text: 'هنوز بستهٔ زبانی نصب نیست. از بخش بسته‌های زبانی یکی را دانلود کن.', goModels: true };
  if (code === 'missing-model') return { text: 'بستهٔ زبان انتخاب‌شده نصب نیست. از بخش بسته‌های زبانی دانلودش کن.', goModels: true };
  if (name === 'EncodingError' || /decode|decoding|unable to decode|not supported|unsupported|no audio|empty audio|audio track/i.test(msg)) {
    return { text: 'صدای این فایل خوانده نشد. یک فایل WAV یا MP3 را امتحان کن؛ اگر فرمت دیگری است، با ffmpeg به WAV تبدیلش کن.', detail };
  }
  if (name === 'TypeError' || /fetch|404|not found|network|load/i.test(msg)) {
    return { text: 'بستهٔ زبان بارگذاری نشد. از بخش بسته‌های زبانی مطمئن شو نصب است و دوباره تلاش کن.', detail };
  }
  return { text: fallbackText || 'رونویسی کامل نشد. دوباره تلاش کن؛ اگر تکرار شد فایل را به WAV یا MP3 تبدیل کن.', detail };
}

function mapMicError(err) {
  const code = err?.code || '';
  const name = err?.name || '';
  const detail = String(err?.message || err || '').slice(0, 220);
  if (code === 'engine-unavailable') return { text: 'موتور تشخیص گفتار راه نیفتاد. دوباره تلاش کن؛ اگر درست نشد برنامه را دوباره باز کن.' };
  if (code === 'no-model') return { text: 'هنوز بستهٔ زبانی نصب نیست. از بخش بسته‌های زبانی یکی را دانلود کن.', goModels: true };
  if (code === 'missing-model') return { text: 'بستهٔ زبان انتخاب‌شده نصب نیست. از بخش بسته‌های زبانی دانلودش کن.', goModels: true };
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return { text: 'دسترسی به میکروفون داده نشد. در تنظیمات ویندوز، حریم خصوصی › میکروفون را برای برنامه روشن کن و دوباره بزن.' };
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return { text: 'میکروفونی پیدا نشد. یک میکروفون وصل کن و دوباره بزن.' };
  if (name === 'NotReadableError' || name === 'AbortError') return { text: 'میکروفون در دست برنامهٔ دیگری است یا خوانده نشد. برنامهٔ دیگر را ببند و دوباره بزن.' };
  if (!navigator.mediaDevices?.getUserMedia) return { text: 'دسترسی به میکروفون در این محیط ممکن نیست. برنامه را دوباره باز کن.' };
  return { text: 'ضبط شروع نشد. دوباره تلاش کن.', detail };
}

/* ---------------------------------------------------------------- file flow */
async function transcribeFileFlow(file, name, opts = {}) {
  if (!file) return;
  const runId = ++tx.runSeq;
  stopPlayback(true);
  resetTranscript();
  tx.mode = 'file'; LS.set('goftar.mode', 'file'); syncModeSeg();
  tx.file = { file, name: name || file.name || 'audio', size: Number.isFinite(file.size) ? file.size : 0 };
  tx.filePhase = 'preparing'; tx.fileProgress = null; tx.fileGotProgress = false; tx.fileError = null; tx.retryOpts = null;
  renderDeck(); renderSheet();

  const still = () => runId === tx.runSeq;
  try {
    let eng;
    try { eng = await ensureEngine(); } catch (err) { if (!err.code) err.code = 'engine-unavailable'; throw err; }
    if (!still()) return;

    let pack = opts.pack || currentPack();
    if (!pack) { const e = new Error('no model'); e.code = 'no-model'; throw e; }
    let langs = opts.langs || currentLangs(pack);
    let detected = opts.detection || null;

    if (opts.detect !== false && state.settings.autoDetect && !opts.pack) {
      tx.filePhase = 'detecting'; tx.fileProgress = null; scheduleDeck();
      try {
        const pcm = await engineMod.decodeAudioTo16k(file);
        if (!still()) return;
        const seconds = pcm.length / 16000;
        if (seconds >= 1) {
          const det = await eng.detectLanguage(pcm).catch(() => null);
          if (!still()) return;
          const info = interpretDetection(det, seconds);
          if (info && info.confident && info.pack) {
            detected = info;
            if (info.packInstalled) { pack = info.pack; langs = info.variant; }
            else {
              showToast(`این صدا ${info.langName} به نظر می‌رسد؛ بستهٔ آن نصب نیست. برای دانلود به بسته‌های زبانی برو.`, 'info', { duration: 7000, action: { label: 'دیدن بسته‌ها', onClick: () => goto('models') } });
            }
          }
        }
      } catch (err) { console.warn('[goftar] language detection skipped:', err); }
    }
    if (!still()) return;

    if (!isInstalled(pack.file)) { const e = new Error('missing model'); e.code = 'missing-model'; throw e; }
    const modelUrl = `models/${pack.file}`;

    tx.filePhase = 'loading'; tx.fileProgress = null; tx.fileStatus = 'loading'; scheduleDeck();
    await eng.loadModel(modelUrl, (p) => {
      if (!still()) return;
      tx.fileProgress = typeof p?.ratio === 'number' ? p.ratio : (p?.total ? p.loaded / p.total : null);
      scheduleDeck();
    });
    if (!still()) return;

    tx.filePhase = 'transcribing'; tx.fileProgress = 0; tx.fileGotProgress = false; scheduleDeck(); scheduleSheetSoon();
    let seenLang = null;
    const onEvent = (ev) => {
      if (!still() || !ev) return;
      if (ev.type === 'progress') {
        tx.fileGotProgress = true;
        tx.fileProgress = Math.max(0, Math.min(1, Number(ev.done) || 0));
        scheduleDeck(); scheduleSheetSoon();
      } else if (ev.type === 'commit') {
        const ws = Array.isArray(ev.words) ? ev.words : [];
        if (ws.length) { tx.committed.push(...ws); tx.open = []; tx.tail = []; scheduleTranscript(); }
      } else if (ev.type === 'replace') {
        const ws = Array.isArray(ev.words) ? ev.words : [];
        let start = tx.committed.length;
        while (start > 0 && !/^\n+$/.test(String(tx.committed[start - 1]?.text || ''))) start--;
        tx.committed.splice(start); tx.committed.push(...ws);
        tx.open = []; tx.tail = []; scheduleTranscript();
      } else if (ev.type === 'partial') {
        tx.open = Array.isArray(ev.open) ? ev.open : []; tx.tail = Array.isArray(ev.tail) ? ev.tail : [];
        scheduleTranscript();
      } else if (ev.type === 'language' && ev.lang) {
        seenLang = ev.lang;
      }
    };
    const res = await eng.transcribeFile({ modelUrl, file, langs, onEvent });
    if (!still()) return;

    tx.filePhase = 'done'; tx.fileProgress = 1; tx.fileError = null;
    finishResult({
      words: res?.words || tx.committed.slice(), text: res?.text, lang: res?.lang || seenLang || langs,
      rtf: res?.rtf, source: 'file', audioFile: file, audioName: name || file.name || 'goftar-audio',
      usedDetected: !!(detected && detected.confident && pack && detected.pack?.file === pack.file), detected,
    });
    renderDeck(); renderSheet();
  } catch (err) {
    if (!still()) return;
    tx.retryOpts = opts;
    tx.filePhase = 'error'; tx.fileProgress = null; tx.fileGotProgress = false;
    tx.fileError = mapError(err, (err && err.pack) ? 'بستهٔ زبان انتخاب‌شده نصب نیست. از بخش بسته‌های زبانی دانلودش کن.' : undefined);
    if (err && err.code === 'missing-model') tx.fileError = { text: 'بستهٔ زبان انتخاب‌شده نصب نیست. از بخش بسته‌های زبانی دانلودش کن.', goModels: true };
    if (isFileRunning() && !tx.fileError) tx.filePhase = 'error';
    scheduleTranscript(); renderDeck(); renderSheet();
  }
}
let sheetSoonRaf = 0;
function scheduleSheetSoon() { if (sheetSoonRaf) return; sheetSoonRaf = requestAnimationFrame(() => { sheetSoonRaf = 0; renderSheet(); }); }

function cancelFileRun(notify = false) {
  tx.runSeq++;
  tx.filePhase = 'idle'; tx.fileProgress = null; tx.fileGotProgress = false; tx.fileError = null; tx.retryOpts = null;
  resetTranscript(); renderDeck(); renderSheet();
  if (notify) showToast('رونویسی لغو شد.', 'default');
}

function removeFileSelection() {
  if (isFileRunning()) return;
  tx.runSeq++;
  tx.file = null; tx.filePhase = 'idle'; tx.fileError = null; tx.fileProgress = null; tx.fileGotProgress = false; tx.retryOpts = null;
  resetTranscript(); renderDeck(); renderSheet();
}

function clearTranscript() {
  if (isBusyAny()) return;
  tx.runSeq++;
  tx.filePhase = tx.filePhase === 'error' || tx.filePhase === 'done' ? 'idle' : tx.filePhase;
  tx.fileError = null; tx.fileProgress = null; tx.fileGotProgress = false; tx.retryOpts = null;
  tx.live.error = null;
  resetTranscript(); renderDeck(); renderSheet();
}

function openFilePicker() {
  if (tx.live.active || tx.live.starting) { showToast('اول ضبط را متوقف کن، بعد فایل انتخاب کن.', 'info'); return; }
  if (isFileRunning()) { showToast('صبر کن رونویسی فعلی تمام شود یا لغوش کن.', 'info'); return; }
  dom.fileInput.value = '';
  dom.fileInput.click();
}

function selectFile(file, opts = {}) {
  if (!file) return;
  if (tx.live.active || tx.live.starting) { showToast('اول ضبط را متوقف کن، بعد فایل انتخاب کن.', 'info'); return; }
  tx.runSeq++;
  tx.file = { file, name: file.name || 'audio', size: Number.isFinite(file.size) ? file.size : 0 };
  tx.filePhase = 'idle'; tx.fileProgress = null; tx.fileGotProgress = false; tx.fileError = null; tx.retryOpts = null;
  tx.mode = 'file'; LS.set('goftar.mode', 'file'); syncModeSeg();
  goto('transcribe');
  resetTranscript(); renderDeck(); renderSheet();
  if (opts.autoStart) transcribeFileFlow(file, file.name, {});
}

async function onTranscribeClick() {
  if (!tx.file || isFileRunning()) return;
  const opts = tx.fileError?.retryBoot ? (tx.retryOpts || {}) : (tx.filePhase === 'done' ? {} : {});
  if (tx.fileError?.retryBoot) {
    tx.fileError = null; tx.filePhase = 'preparing'; renderDeck();
    await bootEngine();
    if (!engine) { tx.filePhase = 'error'; tx.fileError = mapError(Object.assign(new Error('engine unavailable'), { code: 'engine-unavailable' })); tx.retryOpts = opts; renderDeck(); return; }
  }
  transcribeFileFlow(tx.file.file, tx.file.name, opts);
}

async function acceptAndRun(file) {
  if (!file) return;
  if (tx.live.active || tx.live.starting) { showToast('اول ضبط را متوقف کن، بعد فایل بده.', 'info'); return; }
  tx.runSeq++;
  tx.file = { file, name: file.name || 'audio', size: Number.isFinite(file.size) ? file.size : 0 };
  tx.filePhase = 'idle'; tx.fileError = null; tx.fileProgress = null; tx.retryOpts = null;
  tx.mode = 'file'; LS.set('goftar.mode', 'file'); syncModeSeg();
  goto('transcribe');
  resetTranscript(); renderDeck(); renderSheet();
  await transcribeFileFlow(file, file.name, {});
}

async function handleDroppedFile(file) {
  if (!file) return;
  let f = file;
  try {
    if (goftar?.readDroppedFile) {
      const real = await goftar.readDroppedFile(file);
      if (real && real.data) f = new File([real.data], real.name || file.name || 'audio', { type: file.type || '' });
    }
  } catch (err) { console.warn('[goftar] readDroppedFile failed:', err); }
  await acceptAndRun(f);
}

/* ---------------------------------------------------------------- microphone & live flow */
// Same resampling worklet as the official TinyASR demo: device-rate input → 16 kHz, 40 ms pieces.
const MIC_WORKLET = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;

async function openMic(raw, onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true });
  let ctx = null;
  try {
    ctx = new AudioContext();
    const moduleUrl = URL.createObjectURL(new Blob([MIC_WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(moduleUrl);
    setTimeout(() => { try { URL.revokeObjectURL(moduleUrl); } catch { /* ignore */ } }, 5000);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'p');
    node.port.onmessage = (ev) => { try { onChunk(ev.data); } catch (err) { console.error('[goftar] mic chunk:', err); } };
    src.connect(node);
    if (ctx.state === 'suspended') await ctx.resume();
    return { stream, ctx, node, src, raw };
  } catch (err) {
    try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { ctx?.close(); } catch { /* ignore */ }
    throw err;
  }
}
function closeMic(mic) {
  if (!mic) return;
  try { mic.node && (mic.node.port.onmessage = null); } catch { /* ignore */ }
  try { mic.node?.disconnect(); } catch { /* ignore */ }
  try { mic.src?.disconnect(); } catch { /* ignore */ }
  try { mic.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  try { mic.ctx?.close(); } catch { /* ignore */ }
}

const WAVE_BARS = 72;
const waveLevels = new Float32Array(WAVE_BARS);
let meterRaf = 0;
let meterSecShown = -1;

function initWave() {
  dom.wave.innerHTML = '';
  for (let i = 0; i < WAVE_BARS; i++) { const b = document.createElement('span'); b.className = 'wave-bar'; dom.wave.appendChild(b); }
  restWave();
}
function restWave() {
  for (let i = 0; i < WAVE_BARS; i++) {
    const t = i / (WAVE_BARS - 1);
    waveLevels[i] = 0.1 + 0.12 * Math.abs(Math.sin(t * Math.PI * 4));
  }
  paintWave(false);
}
function paintWave(active) {
  const bars = dom.wave.children;
  for (let i = 0; i < bars.length; i++) {
    const v = Math.max(0.07, Math.min(1, Number(waveLevels[i]) || 0));
    bars[i].style.transform = `scaleY(${v.toFixed(3)})`;
  }
  dom.wave.classList.toggle('is-live', !!active);
}
function startMeter() {
  stopMeter();
  const L = tx.live;
  for (let i = 0; i < WAVE_BARS; i++) waveLevels[i] = 0.07;
  meterSecShown = -1;
  dom.micClock.textContent = faClock(0);
  let lastPaint = 0;
  const tick = (now) => {
    if (!L.active) return;
    const sec = Math.floor((now - L.startedAt) / 1000);
    if (sec !== meterSecShown) { meterSecShown = sec; dom.micClock.textContent = faClock(sec); }
    if (now - lastPaint > 30) {
      lastPaint = now;
      for (let i = 0; i < WAVE_BARS; i++) waveLevels[i] *= i === WAVE_BARS - 1 ? 0.9 : 0.965;
      paintWave(true);
    }
    meterRaf = requestAnimationFrame(tick);
  };
  meterRaf = requestAnimationFrame(tick);
}
function stopMeter() {
  if (meterRaf) cancelAnimationFrame(meterRaf);
  meterRaf = 0;
  dom.micClock.textContent = faClock(0);
  restWave();
}

function onLiveEvent(ev, runId) {
  const L = tx.live;
  if (L.runSeq !== runId || runId !== tx.runSeq || !ev) return;
  if (ev.type === 'commit') {
    const ws = Array.isArray(ev.words) ? ev.words : [];
    if (ws.length) tx.committed.push(...ws);
    tx.open = []; tx.tail = [];
    scheduleTranscript();
  } else if (ev.type === 'replace') {
    const ws = Array.isArray(ev.words) ? ev.words : [];
    let start = tx.committed.length;
    while (start > 0 && !/^\n+$/.test(String(tx.committed[start - 1]?.text || ''))) start--;
    tx.committed.splice(start); tx.committed.push(...ws);
    tx.open = []; tx.tail = [];
    scheduleTranscript();
  } else if (ev.type === 'partial') {
    tx.open = Array.isArray(ev.open) ? ev.open : []; tx.tail = Array.isArray(ev.tail) ? ev.tail : [];
    scheduleTranscript();
  } else if (ev.type === 'language' && ev.lang) {
    L.lang = ev.lang;
  }
}

async function startLiveFlow() {
  const L = tx.live;
  if (L.starting || L.active || L.stopping) return;
  const runId = ++tx.runSeq;
  L.runSeq = runId;
  stopPlayback(true); resetTranscript();
  L.error = null; L.starting = true; L.active = false; L.chunks = []; L.peak = 0; L.level = 0; L.loadRatio = null; L.lang = null; L.startedAt = 0;
  tx.mode = 'mic'; LS.set('goftar.mode', 'mic'); syncModeSeg();
  goto('transcribe'); renderDeck(); renderSheet();
  try {
    let eng;
    try { eng = await ensureEngine(); } catch (err) { if (!err.code) err.code = 'engine-unavailable'; throw err; }
    if (runId !== tx.runSeq) { L.starting = false; return; }
    const pack = currentPack();
    if (!pack) { const e = new Error('no model'); e.code = 'no-model'; throw e; }
    if (!isInstalled(pack.file)) { const e = new Error('missing model'); e.code = 'missing-model'; throw e; }
    const langs = currentLangs(pack);
    const modelUrl = `models/${pack.file}`;
    await eng.loadModel(modelUrl, (p) => {
      if (runId !== tx.runSeq || !L.starting) return;
      L.loadRatio = typeof p?.ratio === 'number' ? p.ratio : (p?.total ? p.loaded / p.total : null);
      scheduleDeck();
    });
    if (runId !== tx.runSeq) { L.starting = false; return; }
    if (!navigator.mediaDevices?.getUserMedia) { const e = new Error('no getUserMedia'); e.name = 'NotFoundError'; throw e; }

    const onChunk = (chunk) => {
      if (!L.active || L.runSeq !== tx.runSeq || !chunk || !chunk.length) return;
      let sum = 0, peak = 0;
      for (let i = 0; i < chunk.length; i++) { const v = chunk[i]; sum += v * v; const a = v < 0 ? -v : v; if (a > peak) peak = a; }
      if (peak > L.peak) L.peak = peak;
      L.level = Math.min(1, Math.sqrt(sum / chunk.length) * 6.5);
      waveLevels.copyWithin(0, 1);
      waveLevels[WAVE_BARS - 1] = Math.max(0.05, L.level);
      L.chunks.push(chunk);
      try { eng.pushAudio(chunk); } catch (err) { console.error('[goftar] pushAudio:', err); }
    };

    const mic = await openMic(true, onChunk);
    if (runId !== tx.runSeq) { closeMic(mic); L.starting = false; return; }
    L.mic = mic;
    await eng.startLive({ modelUrl, langs, onEvent: (ev) => onLiveEvent(ev, runId) });
    if (runId !== tx.runSeq) { closeMic(L.mic); L.mic = null; L.starting = false; return; }

    L.starting = false; L.active = true; L.startedAt = performance.now();
    // Muted / silent device: fall back to the browser-processed microphone, as the demo does.
    L.silenceTimer = setTimeout(async () => {
      if (!L.active || L.runSeq !== tx.runSeq || L.peak > 0 || !L.mic || !L.mic.raw) return;
      try {
        const mic2 = await openMic(false, onChunk);
        if (!L.active || L.runSeq !== tx.runSeq) { closeMic(mic2); return; }
        const old = L.mic; L.mic = mic2; closeMic(old);
      } catch (err) { console.warn('[goftar] microphone fallback failed:', err); }
    }, 900);
    startMeter();
    renderDeck(); renderSheet();
  } catch (err) {
    if (L.mic) { closeMic(L.mic); L.mic = null; }
    if (runId === tx.runSeq) {
      L.starting = false; L.active = false; L.error = mapMicError(err); renderDeck(); renderSheet();
    }
  }
}

async function stopLiveFlow() {
  const L = tx.live;
  if (L.starting) { tx.runSeq++; L.starting = false; if (L.mic) { closeMic(L.mic); L.mic = null; } stopMeter(); renderDeck(); renderSheet(); return; }
  if (!L.active || L.stopping) return;
  L.active = false; L.stopping = true;
  clearTimeout(L.silenceTimer);
  const runId = L.runSeq;
  const chunks = L.chunks;
  if (L.mic) { closeMic(L.mic); L.mic = null; }
  stopMeter(); renderDeck(); renderSheet(); scheduleSheetSoon();
  try {
    const res = await (engine ? engine.stopLive() : Promise.resolve({ text: '', words: [], lang: null }));
    if (runId !== tx.runSeq) { L.stopping = false; renderDeck(); return; }
    let blob = null;
    if (chunks.length) { try { blob = engineMod.encodeWav16k(chunks); } catch (err) { console.warn('[goftar] wav encode failed:', err); } }
    const words = Array.isArray(res?.words) ? res.words : tx.committed.slice();
    const livePack = currentPack();
    const lang = res?.lang || L.lang || currentLangs(livePack) || '';
    L.stopping = false;
    finishResult({ words, text: res?.text, lang, rtf: null, source: 'mic', audioBlob: blob, audioName: 'ضبط میکروفون.wav' });
    renderDeck(); renderSheet();
    if (state.settings.autoDetect && chunks.length) detectLiveLanguage(runId, chunks, lang);
  } catch (err) {
    if (runId === tx.runSeq) {
      L.stopping = false;
      L.error = { text: 'متن ضبط آماده نشد. دوباره تلاش کن.', detail: String(err?.message || err || '').slice(0, 200) };
      renderDeck(); renderSheet();
    }
  }
}

async function detectLiveLanguage(runId, chunks, liveLang) {
  try {
    const total = chunks.reduce((a, c) => a + c.length, 0);
    if (total < 16000 || !engine) return;
    const len = Math.min(total, 16000 * 30);
    const pcm = new Float32Array(len);
    let off = 0;
    for (const c of chunks) { const take = Math.min(c.length, len - off); pcm.set(c.subarray(0, take), off); off += take; if (off >= len) break; }
    const det = await engine.detectLanguage(pcm).catch(() => null);
    if (runId !== tx.runSeq || !tx.hasResult || tx.result?.source !== 'mic') return;
    const info = interpretDetection(det, len / 16000);
    if (!info) return;
    tx.detected = info;
    const livePack = packForLang(liveLang) || currentPack();
    const samePack = info.pack && livePack && info.pack.file === livePack.file;
    const sameVariant = samePack && (!livePack.langs.length || info.variant === (liveLang || livePack.langs[0]));
    if (info.confident && info.pack && info.packInstalled && !(samePack && sameVariant)) {
      tx.reoffer = { pack: info.pack, langs: info.variant, langName: info.langName, p: info.p, code: info.code };
      showToast(`به نظر می‌رسد زبان این ضبط ${info.langName} باشد.`, 'info', { duration: 7000, action: { label: 'رونویسی دوباره', onClick: reofferLive } });
    } else if (info.confident && info.pack && !info.packInstalled && !samePack) {
      showToast(`این ضبط ${info.langName} به نظر می‌رسد؛ بستهٔ آن نصب نیست. برای دانلود به بسته‌های زبانی برو.`, 'info', { duration: 7000, action: { label: 'دیدن بسته‌ها', onClick: () => goto('models') } });
    }
    renderSheet();
  } catch (err) { console.warn('[goftar] live language detection skipped:', err); }
}

async function reofferLive() {
  const ro = tx.reoffer, res = tx.result;
  if (!ro || !res?.wavBlob) return;
  const file = new File([res.wavBlob], 'recording.wav', { type: 'audio/wav' });
  await transcribeFileFlow(file, 'ضبط میکروفون.wav', {
    pack: ro.pack, langs: ro.langs, detect: false,
    detection: { code: ro.code, langName: ro.langName, variant: ro.langs, p: ro.p, confident: true, pack: ro.pack, packInstalled: true },
  });
}

function toggleRecord() {
  const L = tx.live;
  if (state.tab !== 'transcribe') goto('transcribe');
  if (L.active) { stopLiveFlow(); return; }
  if (L.starting || L.stopping) return;
  if (isFileRunning()) { showToast('صبر کن رونویسی فایل تمام شود یا لغوش کن.', 'info'); return; }
  if (tx.mode !== 'mic') { tx.mode = 'mic'; LS.set('goftar.mode', 'mic'); syncModeSeg(); renderDeck(); }
  startLiveFlow();
}

/* ---------------------------------------------------------------- copy / save / srt */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

function srtTime(sec) {
  const ms = Math.max(0, Math.round((Number(sec) || 0) * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}
function buildSrt(words) {
  const items = (words || []).filter((w) => w && w.text && !/^\n+$/.test(w.text)).map((w) => {
    const start = Math.max(0, Number(w.start) || 0);
    const end = Math.max(start, Number(w.end) || start);
    return { text: w.text, join: !!w.join, start, end };
  });
  const groups = [];
  let cur = [];
  const flush = () => { if (cur.length) { groups.push(cur); cur = []; } };
  for (const w of items) {
    if (cur.length) {
      const first = cur[0], prev = cur[cur.length - 1];
      const gap = w.start - prev.end, dur = w.end - first.start;
      if (gap > 1.1 || dur > 5.5 || cur.length >= 10 || (/[.!?؟…]$/.test(prev.text) && cur.length >= 3 && w.start - first.start > 1.4)) flush();
    }
    cur.push(w);
  }
  flush();
  const cues = groups.map((g, i) => {
    const first = g[0], last = g[g.length - 1];
    let start = first.start;
    let end = Math.max(last.end, start + 0.35);
    const next = groups[i + 1]?.[0];
    if (next && end > next.start - 0.01) end = Math.max(start + 0.2, next.start - 0.01);
    const text = g.map((w, j) => (j && !w.join ? ' ' : '') + w.text).join('');
    return `${i + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}\n`;
  });
  return cues.join('\n');
}

async function saveText(defaultName, content, okMessage) {
  if (!goftar?.saveTextFile) { showToast('ذخیره در این محیط ممکن نیست.', 'error'); return; }
  let res;
  try { res = await goftar.saveTextFile({ defaultName, content }); }
  catch (err) { res = { ok: false, error: String(err?.message || err) }; }
  if (res?.ok) showToast(okMessage || 'ذخیره شد.', 'success');
  else if (res?.error) showToast('ذخیره نشد: ' + res.error, 'error');
}

async function saveTxt() {
  if (!tx.hasResult || !tx.result?.text?.trim() || isBusyAny()) return;
  await saveText(`goftar-${todayStamp()}.txt`, tx.result.text, 'متن ذخیره شد.');
}
async function saveSrt() {
  if (!tx.hasResult || !tx.committed.length || isBusyAny()) return;
  const srt = buildSrt(tx.committed);
  if (!srt.trim()) { showToast('کلمه‌ای برای ساختن SRT نیست.', 'error'); return; }
  await saveText(`goftar-${todayStamp()}.srt`, srt, 'زیرنویس SRT ذخیره شد.');
}

/* ---------------------------------------------------------------- event wiring */
function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  if (t.tagName === 'INPUT') { const type = (t.type || '').toLowerCase(); return !['checkbox', 'radio', 'button', 'submit', 'file'].includes(type); }
  return false;
}

function bindDomEvents() {
  // nav & tabs
  for (const b of $$('.nav-item')) b.addEventListener('click', () => goto(b.dataset.tab));
  window.addEventListener('goftar:goto', (e) => {
    const detail = e.detail;
    const tab = typeof detail === 'string' ? detail : detail?.tab;
    if (tab) goto(tab);
  });
  window.addEventListener('hashchange', () => goto(location.hash.replace(/^#/, '') || 'transcribe'));

  // sidebar
  dom.sideStatus.addEventListener('click', () => goto('settings'));
  dom.dlChip.addEventListener('click', () => goto('models'));
  dom.engineRetry.addEventListener('click', () => bootEngine());

  // stage controls
  dom.modelSelect.addEventListener('change', () => {
    state.modelFile = dom.modelSelect.value || null;
    if (state.modelFile) LS.set('goftar.model', state.modelFile);
    renderModelSelects();
    renderSettings();
  });
  dom.variantSelect.addEventListener('change', () => {
    const pack = currentPack();
    if (pack) LS.set(`goftar.lang.${pack.file}`, dom.variantSelect.value);
  });
  dom.autoDetectToggle.addEventListener('change', () => applySetting({ autoDetect: dom.autoDetectToggle.checked }));

  // deck: file
  dom.btnPick.addEventListener('click', (e) => { e.stopPropagation(); openFilePicker(); });
  dom.dropzone.addEventListener('click', (e) => { if (!e.target.closest('button')) openFilePicker(); });
  dom.fileInput.addEventListener('change', () => {
    const f = dom.fileInput.files && dom.fileInput.files[0];
    if (f) selectFile(f, { autoStart: false });
  });
  dom.btnTranscribe.addEventListener('click', onTranscribeClick);
  dom.btnCancelRun.addEventListener('click', () => cancelFileRun(true));
  dom.btnRemoveFile.addEventListener('click', removeFileSelection);
  dom.btnGoModels.addEventListener('click', () => goto('models'));
  dom.micGoModels.addEventListener('click', () => goto('models'));

  // deck: mic
  dom.recBtn.addEventListener('click', () => toggleRecord());

  // sheet actions
  dom.btnCopy.addEventListener('click', async () => {
    if (!tx.result?.text) return;
    if (await copyText(tx.result.text)) showToast('متن کپی شد.', 'success');
    else showToast('کپی نشد. متن را انتخاب کن و Ctrl+C را بزن.', 'error');
  });
  dom.btnSaveTxt.addEventListener('click', saveTxt);
  dom.btnSaveSrt.addEventListener('click', saveSrt);
  dom.btnClear.addEventListener('click', clearTranscript);
  dom.btnReoffer.addEventListener('click', reofferLive);

  // sheet playback
  dom.sheetBody.addEventListener('scroll', () => {
    tx.follow = dom.sheetBody.scrollTop + dom.sheetBody.clientHeight >= dom.sheetBody.scrollHeight - 40;
  });
  dom.sheetBody.addEventListener('click', (e) => {
    const w = e.target.closest('.w--seek');
    if (!w || !tx.result?.audioUrl) return;
    const t = Number(w.dataset.start);
    if (!Number.isFinite(t)) return;
    try { dom.audio.currentTime = Math.max(0, t); } catch { /* ignore */ }
    dom.audio.play().catch(() => {});
  });
  dom.btnPlay.addEventListener('click', () => {
    if (!tx.result?.audioUrl) return;
    if (dom.audio.paused) dom.audio.play().catch((err) => console.warn('[goftar] play failed:', err));
    else dom.audio.pause();
  });
  dom.playerSeek.addEventListener('input', () => {
    playerSeeking = true;
    const dur = dom.audio.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const t = (Number(dom.playerSeek.value) / 1000) * dur;
    try { dom.audio.currentTime = t; } catch { /* ignore */ }
    dom.playerCur.textContent = faClock(t);
    onAudioTime();
  });
  dom.playerSeek.addEventListener('change', () => { playerSeeking = false; syncPlayerTime(); onAudioTime(); });
  dom.audio.addEventListener('loadedmetadata', syncPlayerTime);
  dom.audio.addEventListener('durationchange', syncPlayerTime);
  dom.audio.addEventListener('play', () => { tx.playing = true; setPlayIcon(true); onAudioTime(); });
  dom.audio.addEventListener('pause', () => { if (dom.audio.ended) return; tx.playing = false; setPlayIcon(false); onAudioTime(); });
  dom.audio.addEventListener('ended', () => { tx.playing = false; setPlayIcon(false); setSpeaking(-1); syncPlayerTime(); });
  dom.audio.addEventListener('timeupdate', () => { syncPlayerTime(); onAudioTime(); });
  dom.audio.addEventListener('seeked', () => { syncPlayerTime(); onAudioTime(); });

  // models
  dom.btnImport.addEventListener('click', importPack);
  dom.packSearch.addEventListener('input', () => { state.search = dom.packSearch.value || ''; renderModels(); });
  dom.packSearchClear.addEventListener('click', () => { state.search = ''; dom.packSearch.value = ''; dom.packSearch.focus(); renderModels(); });
  dom.packList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const action = b.dataset.action, file = b.dataset.file;
    if (action === 'download' && file) startDownload(file);
    else if (action === 'cancel-download' && file) cancelDownload(file);
    else if (action === 'delete' && file) askDelete(file);
    else if (action === 'clear-search') { state.search = ''; dom.packSearch.value = ''; dom.packSearch.focus(); renderModels(); }
  });

  // settings
  dom.modelDefault.addEventListener('change', () => applySetting({ defaultModel: dom.modelDefault.value }));
  dom.autoDetectSetting.addEventListener('change', () => applySetting({ autoDetect: dom.autoDetectSetting.checked }));
  dom.autoUpdate.addEventListener('change', () => applySetting({ autoUpdate: dom.autoUpdate.checked }));
  dom.startWithWindows.addEventListener('change', () => applySetting({ startWithWindows: dom.startWithWindows.checked }));
  dom.trayEnabled.addEventListener('change', () => applySetting({ trayEnabled: dom.trayEnabled.checked }));
  dom.localServerEnabled.addEventListener('change', () => applySetting({ localServerEnabled: dom.localServerEnabled.checked }));
  dom.serverPort.addEventListener('change', commitPort);
  dom.serverPort.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dom.serverPort.blur(); } });
  dom.serverPort.addEventListener('input', () => { dom.serverPort.removeAttribute('aria-invalid'); dom.serverPortError.hidden = true; });
  dom.btnCheckUpdate.addEventListener('click', checkUpdateNow);
  dom.btnInstallUpdate.addEventListener('click', installUpdate);
  dom.btnFeed.addEventListener('click', () => { if (state.appInfo?.updateFeed) goftar?.openExternal?.(state.appInfo.updateFeed); });
  $('[data-view="settings"]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy-ep]');
    if (!b) return;
    const value = b.dataset.copy || '';
    if (!value) return;
    if (await copyText(value)) showToast('نشانی کپی شد.', 'success', { duration: 1800 });
    else showToast('کپی نشد.', 'error');
  });

  // about links
  $('[data-view="about"]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open-url]');
    if (b) goftar?.openExternal?.(b.dataset.openUrl);
  });

  // keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();
    if (ctrl && !e.shiftKey && !e.altKey && key === 'o') { e.preventDefault(); openFilePicker(); return; }
    if (ctrl && !e.shiftKey && !e.altKey && key === 's') {
      e.preventDefault();
      if (tx.hasResult && tx.result?.text?.trim() && !isBusyAny()) saveTxt();
      return;
    }
    if (ctrl && !e.shiftKey && !e.altKey && /^[1-4]$/.test(key)) { e.preventDefault(); goto(TABS[Number(key) - 1]); return; }
    if (ctrl && e.shiftKey && !e.altKey && key === 'r') {
      if (isTypingTarget(e.target) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      toggleRecord();
      return;
    }
    if (e.key === 'Escape') {
      if (dom.confirmDialog.open) return;
      if (tx.live.active) { e.preventDefault(); stopLiveFlow(); }
    }
  });

  // drag & drop anywhere on the page
  let dragDepth = 0;
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dom.dropOverlay.hidden = false; });
  window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dom.dropOverlay.hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; dom.dropOverlay.hidden = true;
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleDroppedFile(file);
  });
}

function bindGoftarEvents() {
  if (!goftar) return;
  goftar.onModelProgress?.(onModelProgress);
  goftar.onOpenFile?.((payload) => {
    if (!payload || !payload.name || !payload.data) return;
    let file;
    try { file = new File([payload.data], payload.name); } catch (err) { console.warn('[goftar] open-file failed:', err); return; }
    acceptAndRun(file);
  });
  goftar.onMenuAction?.((action) => {
    if (action === 'record') toggleRecord();
    else if (action === 'open-file') openFilePicker();
    else if (action === 'check-update') checkUpdateNow();
    else if (action === 'settings') goto('settings');
    else if (action === 'models') goto('models');
  });
  goftar.onUpdateStatus?.((info) => announceUpdate(info, true));
  goftar.onServerStatus?.((st) => {
    if (!st) return;
    state.server = st;
    renderServer();
  });
}

/* ---------------------------------------------------------------- boot */
function decorateIcons() {
  for (const node of $$('[data-icon]')) {
    const name = node.dataset.icon;
    const size = Number(node.dataset.size) || 20;
    node.innerHTML = icon(name, size);
  }
}

async function loadInitialData() {
  const [catRes, infoRes, settingsRes, modelsRes, serverRes] = await Promise.allSettled([
    fetch('./catalog.json').then((r) => { if (!r.ok) throw new Error(`catalog ${r.status}`); return r.json(); }),
    goftar?.getAppInfo?.(),
    goftar?.getSettings?.(),
    goftar?.listModels?.(),
    goftar?.getServerStatus?.(),
  ]);
  if (catRes.status === 'fulfilled' && catRes.value) state.catalog = { ...state.catalog, ...catRes.value };
  else console.warn('[goftar] catalog load failed:', catRes.reason);
  if (infoRes.status === 'fulfilled' && infoRes.value) state.appInfo = infoRes.value;
  if (settingsRes.status === 'fulfilled' && settingsRes.value) state.settings = { ...state.settings, ...settingsRes.value };
  if (modelsRes.status === 'fulfilled' && modelsRes.value) {
    state.installed = modelsRes.value.installed || [];
    if (!state.catalog.models.length && modelsRes.value.catalog?.length) state.catalog.models = modelsRes.value.catalog;
  }
  if (serverRes.status === 'fulfilled' && serverRes.value) state.server = serverRes.value;
  LS.set('goftar.mode', tx.mode);
  applyTheme(state.settings.theme);
  ensureModelSelection();
  renderSidebar(); renderModelSelects(); renderEngineStatus();
  syncModeSeg(); renderDeck(); renderSheet(); renderUpdatePanel();
  if (state.catalog.models.length) renderModels();
  renderSettings();
}

async function boot() {
  cacheDom();
  decorateIcons();
  dom.brandMark.innerHTML = brandMark();
  initWave();
  modeSegCtl = setupSegmented(dom.modeSeg, onModeChange);
  themeSegCtl = setupSegmented(dom.themeSeg, (value) => applySetting({ theme: value }));
  bindGoftarEvents(); // before first paint: main sends update:status / server:status on did-finish-load
  bindDomEvents();
  applyTheme(state.settings.theme);
  syncModeSeg();
  renderTranscript(); renderDeck(); renderSheet(); renderSidebar(); renderEngineStatus();
  bootEngine(); // background; never blocks the UI
  await loadInitialData();
  const initialTab = location.hash.replace(/^#/, '') || 'transcribe';
  goto(initialTab, { focus: false });
}

boot().catch((err) => { console.error('[goftar] boot failed:', err); });
