// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis renderer engine: TinyASR / TinyLID in Web Workers + Web Audio helpers (ES module).

const SR = 16000;
const LID_MAX_SEC = 30;
const LID_MIN_SAMPLES = SR; // at least ~1 s of speech before asking tinylid
const LID_TIMEOUT_MS = 60000;

// ---------- exports: audio + text helpers ----------

export function wordsToText(words) {
  let out = '';
  for (let i = 0; i < (words ? words.length : 0); i++) {
    const w = words[i];
    if (!w || typeof w.text !== 'string') continue;
    if (w.text === '\n' || w.text === '\n\n') out += w.text;
    else out += (out && !w.join ? ' ' : '') + w.text;
  }
  return out;
}

export function encodeWav16k(chunks) {
  const list = Array.isArray(chunks) ? chunks : [chunks];
  let n = 0;
  for (const c of list) n += c.length;
  const b = new DataView(new ArrayBuffer(44 + 2 * n));
  const put = (o, t) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
  put(0, 'RIFF'); b.setUint32(4, 36 + 2 * n, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true);
  b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, SR, true); b.setUint32(28, SR * 2, true);
  b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, 'data'); b.setUint32(40, 2 * n, true);
  let o = 44;
  for (const c of list) {
    for (let i = 0; i < c.length; i++) {
      b.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true);
      o += 2;
    }
  }
  return new Blob([b], { type: 'audio/wav' });
}

async function inputToArrayBuffer(input) {
  if (!input) throw new Error('no audio input');
  if (typeof Blob !== 'undefined' && input instanceof Blob) return input.arrayBuffer();
  let data = input;
  if (typeof input === 'object' && !(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input) && 'data' in input) data = input.data;
  // decodeAudioData detaches its input, so never hand it a buffer the caller still owns
  if (data instanceof ArrayBuffer) return data.slice(0);
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  throw new Error('unsupported audio input');
}

// Decode any browser-supported audio (File/Blob, ArrayBuffer, {name,data}) to mono 16 kHz Float32 via Web Audio.
export async function decodeAudioTo16k(input) {
  const buf = await inputToArrayBuffer(input);
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!AC || !Offline) throw new Error('Web Audio is not available');
  const tmp = new AC();
  let dec;
  try {
    dec = await tmp.decodeAudioData(buf);
  } finally {
    try { tmp.close(); } catch {}
  }
  const len = Math.max(1, Math.ceil(dec.duration * SR));
  const off = new Offline(1, len, SR);
  const s = off.createBufferSource();
  s.buffer = dec;
  s.connect(off.destination);
  s.start();
  return (await off.startRendering()).getChannelData(0).slice();
}

// Only the speech, as in the tinylid demo: 30 ms frames louder than the clip's own noise floor
// (+12 dB, at least -55 dBFS), plus 200 ms around them. Pauses and room noise never reach tinylid.
function speechOnly(a) {
  const hop = 480, nf = Math.floor(a.length / hop);
  if (!nf) return a.subarray(0, 0);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += a[i] * a[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const floor = [...db].sort((x, y) => x - y)[Math.floor(nf * 0.1)];
  const thr = Math.max(floor + 12, -55), pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) if (db[f] > thr) for (let g = Math.max(0, f - pad); g <= Math.min(nf - 1, f + pad); g++) keep[g] = 1;
  let count = 0;
  for (let f = 0; f < nf; f++) count += keep[f];
  const out = new Float32Array(count * hop);
  let o = 0;
  for (let f = 0; f < nf; f++) if (keep[f]) { out.set(a.subarray(f * hop, (f + 1) * hop), o); o += hop; }
  return out;
}

// ---------- asset + worker plumbing ----------

let scriptsPromise = null;
function loadScripts() {
  if (!scriptsPromise) {
    const read = rel => fetch(new URL(rel, import.meta.url)).then(r => {
      if (!r.ok) throw new Error(`${rel}: ${r.status} ${r.statusText}`);
      return r.text();
    });
    scriptsPromise = Promise.all([read('./worker.js'), read('./helper.js')]).then(([worker, helper]) => ({ worker, helper }));
    scriptsPromise.catch(() => { scriptsPromise = null; });
  }
  return scriptsPromise;
}

function workerHandshake(w, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const id = Math.random().toString(36).slice(2);
    const finish = err => {
      clearTimeout(timer);
      w.onmessage = w.onerror = w.onmessageerror = null;
      err ? reject(err) : resolve(w);
    };
    const timer = setTimeout(() => finish(new Error('worker startup timed out')), timeoutMs);
    w.onmessage = ev => { if (ev.data && ev.data.type === 'pong' && ev.data.id === id) finish(null); };
    w.onerror = ev => { ev.preventDefault?.(); finish(ev.error || new Error('worker failed to start: ' + (ev.message || 'load error'))); };
    w.onmessageerror = () => finish(new Error('worker handshake message error'));
    w.postMessage({ type: 'ping', id });
  });
}

// Creates a worker from the same-origin URL first (works under a strict `worker-src 'self'` CSP), and falls back to
// a Blob worker built from the fetched worker.js text (works where only blob: workers are allowed).
async function spawnWorker(srcText, forceBlob) {
  let directErr = null;
  if (!forceBlob) {
    let w = null;
    try {
      w = new Worker(new URL('./worker.js', import.meta.url));
      return { worker: await workerHandshake(w), mode: 'url' };
    } catch (err) {
      directErr = err;
      try { w?.terminate(); } catch {}
    }
  }
  const url = URL.createObjectURL(new Blob([srcText], { type: 'text/javascript' }));
  let w;
  try {
    w = new Worker(url);
    return { worker: await workerHandshake(w), mode: 'blob' };
  } catch (err) {
    try { w?.terminate(); } catch {}
    URL.revokeObjectURL(url);
    throw err || directErr;
  }
}

async function gunzip(buf) {
  if (!(buf instanceof ArrayBuffer)) buf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// Fetches `url`; with tryGz, a 404 also tries `url + '.gz'` (dev layout keeps aux files gzip-compressed).
async function fetchOk(url, tryGz = false) {
  let r = await fetch(url);
  if (!r.ok && tryGz && !/\.gz(\?|$)/.test(url)) r = await fetch(url + '.gz');
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r;
}

async function fetchAux(url) {
  const r = await fetchOk(url, true);
  return gunzip(await r.arrayBuffer());
}

// Relaxed-SIMD build where the browser supports it, else the plain one.
async function pickWasm(base, name) {
  try {
    const b = await (await fetchOk(base + name + '-relaxed.wasm')).arrayBuffer();
    if (WebAssembly.validate(b)) return b;
  } catch {}
  return (await fetchOk(base + name + '.wasm')).arrayBuffer();
}

// ---------- engine facade ----------

export class TinyAsrEngine {
  constructor(opts = {}) {
    const base = opts.assetBase ? String(opts.assetBase) : new URL('../vendor/', import.meta.url).href;
    this._assetBase = base.endsWith('/') ? base : base + '/';
    const qs = typeof location !== 'undefined' && location.search ? new URLSearchParams(location.search) : null;
    const forced = opts.single === true || opts.threads === 1 || (qs && qs.has('single') && qs.get('single') !== '0');
    const hw = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 1;
    const maxT = Math.max(1, Math.floor(Number(opts.threads)) || 4);
    const isolated = globalThis.crossOriginIsolated === true;
    const canMt = !forced && isolated && typeof SharedArrayBuffer === 'function';
    this._useMt = canMt && Math.min(maxT, hw) > 1;
    this._plannedThreads = this._useMt ? Math.min(maxT, hw) : 1;
    this._threads = this._plannedThreads;

    this._worker = null;
    this._lidWorker = null;
    this._ready = false;
    this._initPromise = null;
    this._resolveReady = null;
    this._rejectReady = null;
    this._seq = 0;
    this._pending = new Map();
    this._models = new Map(); // resolved url -> Promise<url>
    this._loaded = new Set();
    this._fileChain = Promise.resolve();
    this._file = null;
    this._live = null;
    this._lidReady = null;
    this._lidLangs = null;
    this._lidSettle = null;
    this._lidWait = new Map();
    this._lidSeq = 0;
    this._lidDead = false;
    this._disposed = false;
    this._forceBlob = opts.blobWorkers === true;
    this._workerSrc = null;
    this._helperSrc = null;
    this._helperUrl = new URL('./helper.js', import.meta.url).href;
    this._workerMode = null;
    this._wasm = null;
    this._mtWasm = null;
  }

  get threads() {
    return this._threads;
  }

  init() {
    if (this._disposed) return Promise.reject(new Error('engine disposed'));
    if (!this._initPromise) {
      this._initPromise = this._doInit().catch(err => {
        this._initPromise = null;
        this._ready = false;
        this._resolveReady = this._rejectReady = null;
        this._killWorkers();
        this._failPending(err);
        throw err;
      });
    }
    return this._initPromise;
  }

  async _doInit() {
    const [scripts, wasm, mtWasm, vad, para] = await Promise.all([
      loadScripts(),
      pickWasm(this._assetBase, 'tinyasr'),
      this._useMt ? pickWasm(this._assetBase, 'tinyasr-mt').catch(() => null) : null,
      fetchAux(this._assetBase + 'silero_vad.onnx'),
      fetchAux(this._assetBase + 'tinypar.tpar').catch(() => null),
    ]);
    if (this._disposed) throw new Error('engine disposed');
    this._workerSrc = scripts.worker;
    this._helperSrc = scripts.helper;
    this._wasm = wasm;
    this._mtWasm = mtWasm;

    const ready = new Promise((resolve, reject) => {
      this._resolveReady = resolve;
      this._rejectReady = reject;
    });
    const spawned = await spawnWorker(scripts.worker, this._forceBlob);
    if (this._disposed) {
      try { spawned.worker.terminate(); } catch {}
      throw new Error('engine disposed');
    }
    this._workerMode = spawned.mode;
    const w = spawned.worker;
    this._worker = w;
    w.onmessage = ev => this._onWorkerMessage(ev.data);
    w.onerror = ev => {
      ev.preventDefault?.();
      this._onWorkerCrash(new Error('engine worker error: ' + (ev.message || 'failed to load worker')));
    };
    w.onmessageerror = () => this._onWorkerCrash(new Error('engine worker message error'));

    // Copies go to the recognition worker; the originals are kept for the LID worker.
    const wWasm = wasm.slice(0), wVad = vad.slice(0);
    const wPara = para ? para.slice(0) : null, wMt = mtWasm ? mtWasm.slice(0) : null;
    const transfer = [wWasm, wVad].concat(wPara ? [wPara] : [], wMt ? [wMt] : []);
    w.postMessage({
      type: 'init', wasm: wWasm, mt: wMt, threads: this._plannedThreads, vad: wVad, para: wPara,
      helper: scripts.helper, helperUrl: this._helperUrl,
    }, transfer);

    const actual = await ready;
    if (this._disposed) throw new Error('engine disposed');
    this._threads = Number(actual) || 1;
    this._ready = true;
    // tinylid boots in the background; detectLanguage awaits it.
    this._lidReady = this._initLid().catch(err => {
      console.warn('tinylid:', err);
      return false;
    });
  }

  async _initLid() {
    const wasm = this._wasm.slice(0), mt = this._mtWasm ? this._mtWasm.slice(0) : null;
    const r = await fetchOk(this._assetBase + 'tinylid.bin', true);
    const model = await gunzip(await r.arrayBuffer());
    if (this._disposed) return false;
    const spawned = await spawnWorker(this._workerSrc, this._forceBlob);
    if (this._disposed) {
      try { spawned.worker.terminate(); } catch {}
      return false;
    }
    const w = spawned.worker;
    this._lidWorker = w;
    w.onmessage = ev => this._onLidMessage(ev.data);
    w.onerror = ev => {
      ev.preventDefault?.();
      this._onLidFail(new Error('lid worker error'));
    };
    w.onmessageerror = () => this._onLidFail(new Error('lid worker message error'));
    return await new Promise((resolve, reject) => {
      this._lidSettle = { resolve, reject };
      const transfer = [wasm, model].concat(mt ? [mt] : []);
      w.postMessage({
        type: 'lid-init', wasm, mt, threads: this._threads, model,
        helper: this._helperSrc, helperUrl: this._helperUrl,
      }, transfer);
    });
  }

  _onLidMessage(m) {
    if (m.type === 'ready') {
      this._lidLangs = Array.isArray(m.langs) ? m.langs : null;
      const s = this._lidSettle;
      this._lidSettle = null;
      s?.resolve(true);
    } else if (m.type === 'probs') {
      const wait = this._lidWait.get(m.id);
      this._lidWait.delete(m.id);
      wait?.(m.probs || null);
    } else if (m.type === 'error') {
      const s = this._lidSettle;
      this._lidSettle = null;
      s?.reject(new Error(m.text || 'tinylid init failed'));
    }
  }

  _onLidFail(err) {
    this._lidDead = true;
    this._lidLangs = null;
    const s = this._lidSettle;
    this._lidSettle = null;
    s?.reject(err);
    for (const wait of [...this._lidWait.values()]) wait(null);
    this._lidWait.clear();
    try { this._lidWorker?.terminate(); } catch {}
    this._lidWorker = null;
  }

  _onWorkerCrash(err) {
    this._ready = false;
    const rej = this._rejectReady;
    this._resolveReady = this._rejectReady = null;
    rej?.(err);
    const w = this._worker;
    this._worker = null;
    try { w?.terminate(); } catch {}
    if (this._live) this._live.error = this._live.error || err;
    this._failPending(err);
  }

  _failPending(err) {
    const pend = [...this._pending.values()];
    this._pending.clear();
    for (const p of pend) {
      try { p.reject(err); } catch {}
    }
  }

  _rejectPending(id, err) {
    const p = this._pending.get(id);
    this._pending.delete(id);
    p?.reject(err);
  }

  _killWorkers() {
    for (const w of [this._worker, this._lidWorker]) {
      try { w?.terminate(); } catch {}
    }
    this._worker = null;
    this._lidWorker = null;
  }

  _post(msg, transfer) {
    const w = this._worker;
    if (!w) throw new Error('engine worker is not running');
    w.postMessage(msg, transfer || []);
  }

  _request(type, msg, transfer) {
    const id = ++this._seq;
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
      try {
        this._post({ type, id, ...msg }, transfer);
      } catch (err) {
        this._pending.delete(id);
        reject(err);
      }
    });
  }

  _emit(cb, e) {
    if (typeof cb !== 'function') return;
    try { cb(e); } catch (err) { console.warn('engine onEvent:', err); }
  }

  _onWorkerMessage(m) {
    switch (m.type) {
      case 'ready': {
        const r = this._resolveReady;
        this._resolveReady = this._rejectReady = null;
        r?.(Number(m.threads) || 1);
        break;
      }
      case 'error': {
        const err = new Error(m.text || 'engine error');
        if (!this._ready) {
          const rej = this._rejectReady;
          this._resolveReady = this._rejectReady = null;
          rej?.(err);
        } else if (m.id != null) {
          this._rejectPending(m.id, err);
        } else if (m.live) {
          if (this._live) this._live.error = this._live.error || err;
        } else if (this._file) {
          this._rejectPending(this._file.id, err);
        } else if (this._live) {
          this._live.error = this._live.error || err;
        }
        break;
      }
      case 'events': {
        const evs = Array.isArray(m.ev) ? m.ev : [];
        if (m.id != null) {
          const f = this._file;
          if (f && f.id === m.id) {
            for (const e of evs) {
              if (e && e.type === 'commit' && Array.isArray(e.words)) f.words.push(...e.words);
              this._emit(f.onEvent, e);
            }
          }
        } else {
          this._applyLive(evs);
        }
        break;
      }
      case 'progress': {
        const f = this._file;
        if (f && f.id === m.id) this._emit(f.onEvent, { type: 'progress', done: m.done, lang: m.lang });
        break;
      }
      case 'filedone': {
        const f = this._file;
        const p = this._pending.get(m.id);
        this._pending.delete(m.id);
        if (f && f.id === m.id) {
          const words = f.words.slice();
          p?.resolve({ text: wordsToText(words), lang: m.lang || null, rtf: m.rtf, words });
        }
        break;
      }
      case 'loaded':
      case 'started':
      case 'stopped': {
        const p = this._pending.get(m.id);
        this._pending.delete(m.id);
        p?.resolve(m);
        break;
      }
    }
  }

  _applyLive(evs) {
    const live = this._live;
    if (!live) return;
    for (const e of evs) {
      if (!e || typeof e !== 'object') continue;
      if (e.type === 'commit' && Array.isArray(e.words)) live.words.push(...e.words);
      else if (e.type === 'replace' && Array.isArray(e.words)) live.words.splice(0, live.words.length, ...e.words);
      else if (e.type === 'language' && e.lang) live.lang = e.lang;
      this._emit(live.onEvent, e);
    }
  }

  _resolveModelUrl(modelUrl) {
    const s = modelUrl instanceof URL ? modelUrl.href : String(modelUrl || '');
    try {
      return new URL(s, typeof location !== 'undefined' ? location.href : import.meta.url).href;
    } catch {
      return s;
    }
  }

  // Downloads (with progress) and loads a model; cached per resolved URL, concurrent calls share one download.
  loadModel(modelUrl, onProgress) {
    const url = this._resolveModelUrl(modelUrl);
    let p = this._models.get(url);
    if (!p) {
      p = (async () => {
        await this.init();
        if (!this._loaded.has(url)) await this._fetchAndLoad(url, onProgress);
        return url;
      })();
      this._models.set(url, p);
      p.catch(() => {
        if (this._models.get(url) === p) this._models.delete(url);
      });
    }
    return p;
  }

  async _fetchAndLoad(url, onProgress) {
    const cb = typeof onProgress === 'function' ? onProgress : null;
    const emit = p => { if (cb) try { cb(p); } catch (err) { console.warn('engine onProgress:', err); } };
    const r = await fetchOk(url, true);
    let total = Number(r.headers.get('content-length')) || 0;
    let got = 0, raw;
    if (r.body && typeof r.body.getReader === 'function') {
      const rd = r.body.getReader(), parts = [];
      emit({ loaded: 0, total, ratio: 0 });
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        emit({ loaded: got, total: total || got, ratio: total ? Math.min(1, got / total) : 0 });
      }
      raw = await new Blob(parts).arrayBuffer();
    } else {
      raw = await r.arrayBuffer();
      got = raw.byteLength;
      emit({ loaded: got, total: total || got, ratio: 1 });
    }
    if (!total) {
      total = got;
      emit({ loaded: got, total, ratio: 1 });
    }
    const buf = await gunzip(raw);
    await this._request('model', { file: url, buf }, [buf]);
    this._loaded.add(url);
    return url;
  }

  // File transcription: decodes the input to 16 kHz mono, pushes 80,000-sample chunks, drains per chunk.
  transcribeFile(opts = {}) {
    const run = () => this._transcribeFile(opts);
    const p = this._fileChain.then(run, run);
    this._fileChain = p.catch(() => {});
    return p;
  }

  async _transcribeFile({ modelUrl, file, onEvent, langs } = {}) {
    await this.init();
    const url = await this.loadModel(modelUrl);
    const pcm = await decodeAudioTo16k(file);
    if (!this._worker) throw new Error('engine worker is not running');
    const x = pcm instanceof Float32Array ? pcm : new Float32Array(pcm);
    const id = ++this._seq;
    const ctrl = { id, words: [], onEvent: typeof onEvent === 'function' ? onEvent : null };
    const req = new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
      this._file = ctrl;
      try {
        this._post({ type: 'file', id, file: url, x, langs: String(langs == null ? '' : langs) }, [x.buffer]);
      } catch (err) {
        this._pending.delete(id);
        if (this._file === ctrl) this._file = null;
        reject(err);
      }
    });
    try {
      return await req;
    } finally {
      if (this._file === ctrl) this._file = null;
    }
  }

  async startLive({ modelUrl, langs, onEvent } = {}) {
    await this.init();
    if (this._live) throw new Error('live session already active');
    const url = await this.loadModel(modelUrl);
    const L = String(langs == null ? '' : langs);
    const live = { lang: L.split(',')[0] || null, words: [], onEvent: typeof onEvent === 'function' ? onEvent : null, error: null };
    this._live = live;
    try {
      await this._request('start', { file: url, langs: L, start: live.lang || '' });
    } catch (err) {
      if (this._live === live) this._live = null;
      throw err;
    }
  }

  // Copy of the caller's chunk, transferred to the worker (safe to call rapidly and to reuse the input buffer).
  pushAudio(float32) {
    const live = this._live;
    if (!live || !this._worker) return;
    try {
      const src = float32 instanceof Float32Array ? float32 : new Float32Array(float32 || 0);
      if (!src.length) return;
      const x = src.slice();
      this._worker.postMessage({ type: 'audio', x }, [x.buffer]);
    } catch (err) {
      live.error = live.error || err;
    }
  }

  async stopLive() {
    const live = this._live;
    if (!live) return { text: '', words: [], lang: null };
    try {
      if (this._worker && this._ready) {
        try {
          await this._request('stop', {});
        } catch (err) {
          live.error = live.error || err;
        }
      }
    } finally {
      if (this._live === live) this._live = null;
    }
    if (live.error) throw live.error;
    const words = live.words.slice();
    return { text: wordsToText(words), words, lang: live.lang };
  }

  // tinylid on raw 16 kHz PCM: filters to speech internally (like the demo's speechOnly), needs ~1 s of speech.
  // Resolves { lang, p, top:[{lang,p},...] } or null; never throws.
  async detectLanguage(pcm) {
    try {
      if (this._disposed || this._lidDead) return null;
      const ok = await (this._initPromise || this.init()).then(() => this._lidReady, () => false);
      if (!ok) return null;
      const lid = this._lidWorker;
      if (!lid || !this._lidLangs || !this._lidLangs.length) return null;
      const src = pcm instanceof Float32Array ? pcm : new Float32Array(pcm || 0);
      const sp = speechOnly(src);
      if (sp.length < LID_MIN_SAMPLES) return null;
      const y = sp.slice(0, Math.min(sp.length, LID_MAX_SEC * SR));
      const probs = await new Promise(resolve => {
        const id = ++this._lidSeq;
        const timer = setTimeout(() => {
          this._lidWait.delete(id);
          resolve(null);
        }, LID_TIMEOUT_MS);
        this._lidWait.set(id, p => {
          clearTimeout(timer);
          resolve(p);
        });
        try {
          lid.postMessage({ type: 'predict', id, x: y }, [y.buffer]);
        } catch {
          clearTimeout(timer);
          this._lidWait.delete(id);
          resolve(null);
        }
      });
      if (!probs || !probs.length) return null;
      const top = Array.from(probs, (p, i) => ({ lang: this._lidLangs[i], p })).sort((a, b) => b.p - a.p).slice(0, 5);
      if (!top.length || !top[0].lang) return null;
      return { lang: top[0].lang, p: top[0].p, top };
    } catch {
      return null;
    }
  }

  async dispose() {
    this._disposed = true;
    this._ready = false;
    const err = new Error('engine disposed');
    const rej = this._rejectReady;
    this._resolveReady = this._rejectReady = null;
    rej?.(err);
    this._failPending(err);
    if (this._live) {
      this._live.error = this._live.error || err;
      this._live = null;
    }
    this._file = null;
    const s = this._lidSettle;
    this._lidSettle = null;
    s?.reject(err);
    for (const wait of [...this._lidWait.values()]) wait(null);
    this._lidWait.clear();
    this._killWorkers();
    this._loaded.clear();
    this._models.clear();
    this._initPromise = null;
  }
}
