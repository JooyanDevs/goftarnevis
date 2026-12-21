// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis — Node transcription engine (TinyASR WebAssembly, single thread; no Electron, no npm dependencies).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SR = 16000;
const CHUNK = 80000;
const BEAM = 1; // greedy full-context pass, same as the official demo
const enc = new TextEncoder();
const dec = new TextDecoder();

function unsupported() {
  return new Error('unsupported-wav');
}

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  throw unsupported();
}

// Linear-interpolation resampler (same method as the demo's worklet, simplified for offline use).
function resampleLinear(x, from, to) {
  if (from === to) return x;
  const n = x.length;
  if (!n) return x;
  const outLen = Math.max(1, Math.round((n * to) / from));
  const out = new Float32Array(outLen);
  const ratio = from / to;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const k = Math.floor(pos);
    const f = pos - k;
    const a = x[k < n ? k : n - 1];
    const b = x[k + 1 < n ? k + 1 : n - 1];
    out[i] = a + (b - a) * f;
  }
  return out;
}

/**
 * Decode a RIFF/WAVE buffer (PCM16/24/32 or float32, mono/stereo, any sample rate) to mono 16 kHz Float32.
 * Throws Error('unsupported-wav') for anything else.
 */
function decodeWavTo16k(input) {
  const buf = toBuffer(input);
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw unsupported();
  let fmt = null;
  let dataOff = -1;
  let dataLen = 0;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > buf.length) throw unsupported();
      let tag = buf.readUInt16LE(body);
      const ch = buf.readUInt16LE(body + 2);
      const rate = buf.readUInt32LE(body + 4);
      const bits = buf.readUInt16LE(body + 14);
      if (tag === 0xfffe) {
        // WAVE_FORMAT_EXTENSIBLE: real format tag is the first two bytes of the SubFormat GUID
        if (size < 40 || body + 26 > buf.length) throw unsupported();
        tag = buf.readUInt16LE(body + 24);
      }
      fmt = { tag, ch, rate, bits };
    } else if (id === 'data') {
      dataOff = body;
      dataLen = Math.max(0, Math.min(size, buf.length - body));
      if (fmt) break;
    }
    off = body + size + (size & 1);
  }
  if (!fmt || dataOff < 0) throw unsupported();
  const { tag, ch, rate, bits } = fmt;
  if (!ch || !rate) throw unsupported();
  const isPcm = tag === 1;
  const isFloat = tag === 3;
  if (!isPcm && !isFloat) throw unsupported();
  if (isPcm && bits !== 16 && bits !== 24 && bits !== 32) throw unsupported();
  if (isFloat && bits !== 32) throw unsupported();

  const bps = bits / 8;
  const frame = bps * ch;
  const frames = Math.floor(dataLen / frame);
  if (frames <= 0) return new Float32Array(0);

  const mono = new Float32Array(frames);
  let p = dataOff;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < ch; c++, p += bps) {
      let v;
      if (isFloat) v = buf.readFloatLE(p);
      else if (bits === 16) v = buf.readInt16LE(p) / 32768;
      else if (bits === 24) v = buf.readIntLE(p, 3) / 8388608;
      else v = buf.readInt32LE(p) / 2147483648;
      sum += v;
    }
    const v = sum / ch;
    mono[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
  return resampleLinear(mono, rate, SR);
}

function isGzip(buf) {
  return buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

function gunzipIfNeeded(buf) {
  return isGzip(buf) ? zlib.gunzipSync(buf) : buf;
}

// Reads `file`, or `file.gz` when only the compressed copy exists; transparently gunzips by magic bytes.
function readMaybeGz(file) {
  let p = file;
  if (!fs.existsSync(p)) {
    if (fs.existsSync(file + '.gz')) p = file + '.gz';
    else throw new Error('file not found: ' + file);
  }
  return gunzipIfNeeded(fs.readFileSync(p));
}

function readOptionalMaybeGz(file) {
  try {
    return readMaybeGz(file);
  } catch {
    return null;
  }
}

function wordsToText(words) {
  let out = '';
  for (let i = 0; i < (words ? words.length : 0); i++) {
    const w = words[i];
    if (!w || typeof w.text !== 'string') continue;
    if (w.text === '\n' || w.text === '\n\n') out += w.text;
    else out += (out && !w.join ? ' ' : '') + w.text;
  }
  return out;
}

/**
 * Create a Node engine bound to a vendor directory (tinyasr*.wasm + silero_vad.onnx(.gz) [+ tinypar.tpar(.gz)])
 * and a models directory (plain .tzf files).
 */
function createNodeEngine({ vendorDir, modelsDir } = {}) {
  if (!vendorDir || !modelsDir) throw new Error('vendorDir and modelsDir are required');
  let x = null; // wasm exports
  let MEM = null; // WebAssembly.Memory
  let vad = null;
  let para = null;
  let initPromise = null;
  const models = new Map(); // modelFile -> pointer

  const mem = () => new Uint8Array(MEM.buffer);
  function str(p) {
    if (!p) return null;
    const m = mem();
    let e = p;
    while (m[e]) e++;
    return dec.decode(m.slice(p, e));
  }
  function put(bytes) {
    const p = x.tinyasr_alloc(bytes.length);
    if (!p && bytes.length) throw new Error('tinyasr_alloc failed');
    mem().set(bytes, p);
    return [p, bytes.length];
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
    try {
      return f(p);
    } finally {
      x.tinyasr_dealloc(p, a.length * 4);
    }
  }

  async function init() {
    if (!initPromise) {
      initPromise = (async () => {
        const relaxed = readMaybeGz(path.join(vendorDir, 'tinyasr-relaxed.wasm'));
        const wasm = WebAssembly.validate(relaxed) ? relaxed : readMaybeGz(path.join(vendorDir, 'tinyasr.wasm'));
        const ex = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: { now: () => performance.now() / 1000 } }).exports;
        MEM = ex.memory;
        x = ex;
        vad = new Uint8Array(readMaybeGz(path.join(vendorDir, 'silero_vad.onnx')));
        const p = readOptionalMaybeGz(path.join(vendorDir, 'tinypar.tpar'));
        para = p ? new Uint8Array(p) : null;
      })().catch(err => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  }

  // Ported from the demo worker's load(): tinyasr_load(model, len, vad, len, err, 256) + optional tinypar.
  function loadModel(modelFile) {
    if (models.has(modelFile)) return models.get(modelFile);
    const bytes = gunzipIfNeeded(readMaybeGz(path.join(modelsDir, modelFile)));
    const a = put(new Uint8Array(bytes));
    const v = put(vad);
    const err = x.tinyasr_alloc(256);
    let m = 0;
    try {
      m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
      const e = str(err);
      if (!m) throw new Error(e || 'could not load ' + modelFile);
    } finally {
      free(a);
      free(v);
      x.tinyasr_dealloc(err, 256);
    }
    if (para) {
      const pb = put(para);
      const pe = x.tinyasr_alloc(256);
      try {
        x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
      } finally {
        free(pb);
        x.tinyasr_dealloc(pe, 256);
      }
    }
    models.set(modelFile, m);
    return m;
  }

  /**
   * Transcribe a WAV buffer with a model from modelsDir.
   * @param {Buffer|Uint8Array|ArrayBuffer} wavBuffer
   * @param {{modelFile?: string, langs?: string}} [opts]
   * @returns {Promise<{text: string, lang: string|null, words: Array}>}
   */
  async function transcribeWav(wavBuffer, opts = {}) {
    const modelFile = opts.modelFile || 'fa.tzf';
    const langs = opts.langs == null ? '' : String(opts.langs);
    const pcm = decodeWavTo16k(wavBuffer);
    if (!x) await init();
    const M = loadModel(modelFile);
    const l = cstr(langs);
    let f = 0;
    try {
      f = x.tinyasr_file_new(M, l[0], BEAM);
      if (!f) throw new Error('tinyasr_file_new failed: ' + modelFile);
      free(l);
      const words = [];
      const drain = () => {
        for (let r; (r = x.tinyasr_file_next(f)); ) {
          const got = JSON.parse(str(r));
          if (Array.isArray(got)) for (const w of got) words.push(w);
        }
      };
      for (let off = 0; off < pcm.length; off += CHUNK) {
        const ch = pcm.subarray(off, Math.min(off + CHUNK, pcm.length));
        withPcm(ch, p => x.tinyasr_file_push(f, p, ch.length));
        drain();
      }
      x.tinyasr_file_finish(f);
      drain();
      const lang = str(x.tinyasr_file_lang(f)) || (langs.split(',')[0] || null);
      return { text: wordsToText(words), lang, words };
    } finally {
      if (f) x.tinyasr_file_free(f);
    }
  }

  return { init, transcribeWav };
}

module.exports = { createNodeEngine, decodeWavTo16k, wordsToText };
