// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine worker: TinyASR (recognition) and TinyLID (language ID) on WebAssembly.
// WASM interaction is ported from the official tinyasr web demo (app/vendor/web-demo-reference.html).
'use strict';

// ---- shared WASM bootstrap (threads-src of the demo) ----
let MEM = null, H = 0, ctl = null, runTask = null;
const dec = new TextDecoder();
const enc = new TextEncoder();
const mem = () => new Uint8Array(MEM.buffer);
function str(p) {
  if (!p) return null;
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return dec.decode(m.slice(p, e));
}
function errText(err) {
  return String((err && err.stack) || err);
}
const SPIN = 2000; // checks before sleeping (the next step usually comes within microseconds)
function parallel_for(n, task, ctx) {
  ctl[1] = n; ctl[4] = task; ctl[5] = ctx; Atomics.store(ctl, 2, 0); Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1); Atomics.notify(ctl, 0);
  for (;;) { const i = Atomics.add(ctl, 2, 1); if (i >= n) break; runTask(task, ctx, i); }
  // every helper reports once per step (all of them started before the first): ctx is not used after this returns
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}
// Starts one helper thread from the first URL that works (same-origin URL, else Blob source) and resolves once it is up.
async function startHelper(msg, urls) {
  let lastErr = null;
  for (const url of urls) {
    try {
      return await new Promise((resolve, reject) => {
        let w;
        try { w = new Worker(url); } catch (err) { reject(err); return; }
        const timer = setTimeout(() => { try { w.terminate(); } catch {} reject(new Error('helper startup timed out')); }, 10000);
        const fail = err => { clearTimeout(timer); try { w.terminate(); } catch {} reject(err); };
        w.onerror = e => { e.preventDefault?.(); fail(e.error || new Error('helper failed to load')); };
        w.onmessageerror = e => fail(e);
        w.onmessage = () => { clearTimeout(timer); w.onerror = w.onmessageerror = w.onmessage = null; resolve(w); };
        w.postMessage(msg);
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('helper failed to start');
}

async function instantiate(m, name) {
  const now = () => performance.now() / 1000;
  H = 0; runTask = null; ctl = null;
  if (m.mt && m.threads > 1 && self.crossOriginIsolated && typeof SharedArrayBuffer === 'function') {
    const helpers = [];
    let blobUrl = null;
    try {
      MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64)); // step, n, next task, helpers done, task, ctx
      const mod = new WebAssembly.Module(m.mt);
      const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, now, parallel_for } }).exports;
      runTask = ex[name + '_web_task'];
      if (!runTask) throw new Error('not a threaded build');
      const STACK = 1 << 20, alloc = ex[name + '_alloc'];
      const urls = [];
      if (m.helperUrl) urls.push(m.helperUrl);
      if (m.helper) {
        blobUrl = URL.createObjectURL(new Blob([m.helper], { type: 'text/javascript' }));
        urls.push(blobUrl);
      }
      for (let k = 1; k < m.threads; k++) {
        const w = await startHelper({ mod, name, memory: MEM, ctl, top: alloc(STACK) + STACK, tls: alloc(ex.__tls_size.value), spin: SPIN }, urls);
        helpers.push(w);
      }
      H = helpers.length;
      return ex;
    } catch (err) {
      helpers.forEach(w => { try { w.terminate(); } catch {} });
      runTask = null;
      console.warn(name + ': using one thread', err);
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }
  }
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
  MEM = ex.memory;
  return ex;
}

// ---- recognition role (worker-src of the demo) ----
let x = null;
const models = Object.create(null); // model key -> tinyasr_models pointer
const BEAM = 1; // greedy full-context pass (same as the demo)
let S = 0, M = 0;
let vad = null, para = null;

function put(b) {
  const p = x.tinyasr_alloc(b.length);
  if (!p && b.length) throw new Error('tinyasr_alloc failed');
  mem().set(b, p);
  return [p, b.length];
}
function cstr(s) {
  return put(enc.encode(s + '\0'));
}
function free([p, n]) {
  x.tinyasr_dealloc(p, n);
}
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  if (!p && a.length) throw new Error('tinyasr_alloc failed');
  new Float32Array(MEM.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
}

function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf)), v = put(vad), err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  const e = str(err);
  x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || 'could not load ' + file);
  if (para) {
    const pb = put(para), pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
    free(pb); x.tinyasr_dealloc(pe, 256);
  }
  if (H) x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, H + 1);
  models[file] = m;
}

function stopSession() {
  if (!S) return;
  const s = S;
  try {
    postMessage({ type: 'events', ev: JSON.parse(str(x.tinyasr_session_finish(s))) });
  } finally {
    x.tinyasr_session_free(s);
    if (S === s) S = 0;
  }
}

// ---- language ID role (lid-src of the demo) ----
let lid = null;

async function handle(m) {
  switch (m.type) {
    case 'ping': {
      postMessage({ type: 'pong', id: m.id });
      break;
    }
    case 'init': {
      try {
        vad = new Uint8Array(m.vad);
        para = m.para ? new Uint8Array(m.para) : null;
        x = await instantiate(m, 'tinyasr');
        postMessage({ type: 'ready', threads: H + 1 });
      } catch (err) {
        postMessage({ type: 'error', text: errText(err) });
      }
      break;
    }
    case 'model': {
      try {
        const t = performance.now();
        load(m.file, m.buf);
        postMessage({ type: 'loaded', id: m.id, file: m.file, ms: performance.now() - t });
      } catch (err) {
        postMessage({ type: 'error', id: m.id, text: errText(err) });
      }
      break;
    }
    case 'start': {
      try {
        stopSession();
        M = models[m.file];
        if (!M) throw new Error('model not loaded: ' + m.file);
        const l = cstr(m.langs || ''), s0 = m.start ? cstr(m.start) : null;
        try {
          S = x.tinyasr_session_new(M, l[0], s0 ? s0[0] : 0, x.tinyasr_clock(), BEAM, 0);
        } finally {
          free(l);
          if (s0) free(s0);
        }
        if (!S) throw new Error('tinyasr_session_new failed');
        postMessage({ type: 'started', id: m.id });
      } catch (err) {
        postMessage({ type: 'error', id: m.id, text: errText(err) });
      }
      break;
    }
    case 'audio': {
      if (!S) break;
      try {
        const ev = JSON.parse(str(withPcm(m.x, p => x.tinyasr_session_push(S, p, m.x.length))));
        postMessage({ type: 'events', ev });
      } catch (err) {
        try { x.tinyasr_session_free(S); } catch {}
        S = 0;
        postMessage({ type: 'error', live: true, text: errText(err) });
      }
      break;
    }
    case 'stop': {
      try {
        stopSession();
        postMessage({ type: 'stopped', id: m.id });
      } catch (err) {
        postMessage({ type: 'error', id: m.id, text: errText(err) });
      }
      break;
    }
    case 'file': {
      const id = m.id;
      stopSession();
      let f = 0, l = null;
      try {
        const t = performance.now(), totalSec = m.x.length / 16000;
        l = cstr(m.langs || '');
        f = x.tinyasr_file_new(models[m.file], l[0], BEAM);
        free(l); l = null;
        if (!f) throw new Error('tinyasr_file_new failed: ' + m.file);
        const drain = () => {
          for (let r; (r = x.tinyasr_file_next(f)); ) {
            postMessage({ type: 'events', id, ev: [{ type: 'commit', words: JSON.parse(str(r)) }] });
            postMessage({ type: 'progress', id, done: totalSec > 0 ? Math.min(1, x.tinyasr_file_position(f) / totalSec) : 1, lang: str(x.tinyasr_file_lang(f)) });
          }
        };
        for (let off = 0; off < m.x.length; off += 80000) {
          const ch = m.x.subarray(off, Math.min(off + 80000, m.x.length));
          withPcm(ch, p => x.tinyasr_file_push(f, p, ch.length));
          drain();
        }
        x.tinyasr_file_finish(f);
        drain();
        const lang = str(x.tinyasr_file_lang(f));
        x.tinyasr_file_free(f); f = 0;
        postMessage({ type: 'filedone', id, rtf: totalSec > 0 ? (performance.now() - t) / 1000 / totalSec : 0, lang });
      } catch (err) {
        if (l) { try { free(l); } catch {} }
        if (f) { try { x.tinyasr_file_free(f); } catch {} }
        postMessage({ type: 'error', id, text: errText(err) });
      }
      break;
    }
    case 'lid-init': {
      try {
        const ex = await instantiate(m, 'tinyasr');
        const b = new Uint8Array(m.model), p = ex.tinylid_alloc(b.length);
        mem().set(b, p);
        const h = ex.tinylid_load(p, b.length);
        ex.tinylid_dealloc(p, b.length);
        if (!h) throw new Error('tinylid_load failed');
        if (H) ex.tinylid_set_parallel_for(h, ex.tinyasr_web_parallel_for(), 0, H + 1);
        const n = ex.tinylid_num_languages(h);
        const langs = [];
        for (let i = 0; i < n; i++) langs.push(str(ex.tinylid_language(h, i)));
        lid = { ex, h, n };
        postMessage({ type: 'ready', langs, threads: H + 1 });
      } catch (err) {
        postMessage({ type: 'error', text: errText(err) });
      }
      break;
    }
    case 'predict': {
      try {
        if (!lid) {
          postMessage({ type: 'probs', id: m.id, probs: null });
          break;
        }
        const { ex, h, n } = lid;
        const a = ex.tinylid_alloc(m.x.length * 4), o = ex.tinylid_alloc(n * 4);
        new Float32Array(MEM.buffer, a, m.x.length).set(m.x);
        const predict = H ? ex.tinylid_predict_parallel : ex.tinylid_predict;
        const rc = predict(h, a, m.x.length, 16000, 0, o);
        const probs = new Float32Array(MEM.buffer, o, n).slice();
        ex.tinylid_dealloc(a, m.x.length * 4);
        ex.tinylid_dealloc(o, n * 4);
        postMessage({ type: 'probs', id: m.id, probs: rc === 0 ? probs : null }, rc === 0 ? [probs.buffer] : []);
      } catch (err) {
        postMessage({ type: 'probs', id: m.id, probs: null });
      }
      break;
    }
  }
}

// Serialize every message on one chain so a request can never run while init (or a previous step) is still pending.
let chain = Promise.resolve();
self.onmessage = ev => {
  const m = ev.data;
  chain = chain.then(() => handle(m)).catch(err => { postMessage({ type: 'error', text: errText(err) }); });
};
