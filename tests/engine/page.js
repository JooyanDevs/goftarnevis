// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine test page — exercises TinyAsrEngine through app:// (read by run-renderer-test.cjs).
// Query: ?single=1 forces single-thread, ?gz=1 uses the compressed dev layout + reduced checks, ?blob=1 forces Blob workers.
import { TinyAsrEngine, decodeAudioTo16k, encodeWav16k, wordsToText } from './engine/engine.js';

const qs = new URLSearchParams(location.search);
const GZ = qs.get('gz') === '1';
const REDUCED = GZ;
const MODEL = GZ ? 'models-gz/fa.tzf' : 'models/fa.tzf';

async function getBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

async function run() {
  const out = {
    href: location.href,
    reduced: REDUCED,
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
    hardwareConcurrency: navigator.hardwareConcurrency,
  };
  const t0 = performance.now();
  const eng = new TinyAsrEngine({
    assetBase: GZ ? new URL('vendor-gz/', location.href).href : undefined,
    blobWorkers: qs.get('blob') === '1',
  });
  out.plannedThreads = eng.threads;
  await eng.init();
  out.threads = eng.threads;
  out.workerMode = eng._workerMode;
  out.initMs = Math.round(performance.now() - t0);

  const wavBuf = await getBuffer('fixture/sample_fa_16k.wav');
  const file = new File([wavBuf], 'sample_fa_16k.wav', { type: 'audio/wav' });
  const pcm = await decodeAudioTo16k(file);
  // detectLanguage immediately after init: waits for the background tinylid boot itself, needs no model loaded
  const lidEarly = await eng.detectLanguage(pcm);
  if (!REDUCED) out.lidEarly = lidEarly && { lang: lidEarly.lang, p: Math.round(lidEarly.p * 1000) / 1000 };

  // ---- loadModel: streaming progress + cache ----
  const progress = [];
  let t = performance.now();
  await eng.loadModel(MODEL, p => progress.push({ loaded: p.loaded, total: p.total, ratio: Math.round(p.ratio * 1000) / 1000 }));
  out.loadMs = Math.round(performance.now() - t);
  out.progress = { count: progress.length, first: progress[0] || null, last: progress[progress.length - 1] || null };
  let extraCallbacks = 0;
  await eng.loadModel(MODEL, () => extraCallbacks++);
  out.cachedLoadCallbacks = extraCallbacks;

  // ---- error propagation (and engine still healthy afterwards) ----
  out.errors = {};
  if (!REDUCED) {
    out.errors.badModelFile = await eng.transcribeFile({ modelUrl: 'models/nope.tzf', file }).then(() => 'resolved', e => 'rejected: ' + e.message);
    out.errors.badModelLive = await eng.startLive({ modelUrl: 'models/nope.tzf', langs: 'fa' }).then(() => 'resolved', e => 'rejected: ' + e.message);
    const badAudio = new File([new Uint8Array(256)], 'not-audio.bin', { type: 'application/octet-stream' });
    out.errors.badAudio = await eng.transcribeFile({ modelUrl: MODEL, file: badAudio }).then(() => 'resolved', e => 'rejected: ' + e.message);
  }

  // ---- encodeWav16k / decodeAudioTo16k variants ----
  out.pcm = { length: pcm.length, seconds: Math.round((pcm.length / 16000) * 100) / 100, ctor: pcm.constructor.name };
  const wavOut = encodeWav16k([pcm]);
  out.wav = { type: wavOut.type, size: wavOut.size, expected: 44 + 2 * pcm.length };
  const pcm2 = await decodeAudioTo16k(await wavOut.arrayBuffer());
  out.wav.roundtripDelta = Math.abs(pcm2.length - pcm.length);
  const pcmObj = await decodeAudioTo16k({ name: 'x.wav', data: wavBuf });
  out.decodeFromObjectLength = pcmObj.length;

  // ---- transcribeFile (File/Blob) ----
  const ev = { commit: 0, progress: 0, other: [] };
  t = performance.now();
  const res = await eng.transcribeFile({
    modelUrl: MODEL,
    file,
    onEvent: e => {
      if (e.type === 'commit') ev.commit++;
      else if (e.type === 'progress') ev.progress++;
      else ev.other.push(e.type);
    },
  });
  out.fileMs = Math.round(performance.now() - t);
  out.file = {
    text: res.text,
    lang: res.lang,
    rtf: Math.round(res.rtf * 1000) / 1000,
    wordCount: res.words.length,
    textMatchesWords: res.text === wordsToText(res.words),
    wordShapeOk: res.words.every(w => typeof w.text === 'string' && typeof w.start === 'number' && typeof w.end === 'number'),
    firstWord: res.words[0] || null,
    events: ev,
  };
  if (!REDUCED) {
    // {name, data} input variant, on a second serialized call
    const resObj = await eng.transcribeFile({ modelUrl: MODEL, file: { name: 'sample_fa_16k.wav', data: await getBuffer('fixture/sample_fa_16k.wav') } });
    out.fileObjectInput = { text: resObj.text, sameText: resObj.text === res.text };
    // concurrent calls must serialize cleanly
    const [c1, c2] = await Promise.all([
      eng.transcribeFile({ modelUrl: MODEL, file: { name: 'a.wav', data: wavBuf.slice(0) } }),
      eng.transcribeFile({ modelUrl: MODEL, file: { name: 'b.wav', data: wavBuf.slice(0) } }),
    ]);
    out.concurrent = { same: c1.text === res.text && c2.text === res.text };
  }

  // ---- detectLanguage (tinylid) ----
  t = performance.now();
  const lid = await eng.detectLanguage(pcm);
  out.lidMs = Math.round(performance.now() - t);
  out.lid = lid && { lang: lid.lang, p: Math.round(lid.p * 1000) / 1000, top: lid.top.map(x => ({ lang: x.lang, p: Math.round(x.p * 1000) / 1000 })) };
  if (!REDUCED) {
    out.lidSilence = await eng.detectLanguage(new Float32Array(16000 * 2));
    out.lidShort = await eng.detectLanguage(pcm.slice(0, 8000)); // < 1 s of speech
    out.lidEmpty = await eng.detectLanguage(new Float32Array(0));
  }

  if (!REDUCED) {
    // ---- live: startLive -> rapid pushAudio -> stopLive ----
    const lev = { commit: 0, replace: 0, partial: 0, language: [], other: [] };
    await eng.startLive({
      modelUrl: MODEL,
      langs: 'fa',
      onEvent: e => {
        if (e.type === 'commit') lev.commit++;
        else if (e.type === 'replace') lev.replace++;
        else if (e.type === 'partial') lev.partial++;
        else if (e.type === 'language') lev.language.push(e.lang);
        else lev.other.push(e.type);
      },
    });
    // Push all chunks synchronously (much faster than real time), reusing one scratch buffer to prove the engine copies.
    const CH = 640;
    const scratch = new Float32Array(CH);
    t = performance.now();
    for (let off = 0; off < pcm.length; off += CH) {
      const n = Math.min(CH, pcm.length - off);
      scratch.set(pcm.subarray(off, off + n));
      eng.pushAudio(n === CH ? scratch : scratch.subarray(0, n));
      if (n === CH) scratch.fill(0); // mutate after pushing: a non-copied engine would feed zeros
    }
    out.pushMs = Math.round(performance.now() - t);
    const live = await eng.stopLive();
    out.liveMs = Math.round(performance.now() - t);
    out.live = {
      text: live.text,
      lang: live.lang,
      wordCount: live.words.length,
      textMatchesWords: live.text === wordsToText(live.words),
      events: { commit: lev.commit, replace: lev.replace, partial: lev.partial, language: lev.language.slice(0, 5), other: lev.other },
    };
    out.stopWithoutLive = await eng.stopLive();
    // pushing after stop must be a harmless no-op
    eng.pushAudio(new Float32Array(640).fill(0.1));
    // live can start again on the same engine
    await eng.startLive({ modelUrl: MODEL, langs: 'fa' });
    eng.pushAudio(pcm.subarray(0, 16000));
    const live2 = await eng.stopLive();
    out.liveRestart = { lang: live2.lang, text: live2.text };
  }

  // ---- dispose ----
  await eng.dispose();
  out.afterDispose = {
    detectLanguage: await eng.detectLanguage(pcm),
    init: await eng.init().then(() => 'resolved', e => 'rejected: ' + e.message),
  };
  return out;
}

window.__goftarTest = (async () => {
  try {
    return await run();
  } catch (err) {
    return { ok: false, error: String((err && err.stack) || err) };
  }
})();
