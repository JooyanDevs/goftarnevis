# GoftarNevis engine API

Matches `docs/CONTRACT.md`; additions/deviations are listed at the bottom.

## Files

| File | Role |
|---|---|
| `app/renderer/engine/engine.js` | ES module facade: `TinyAsrEngine`, `decodeAudioTo16k`, `encodeWav16k`, `wordsToText` |
| `app/renderer/engine/worker.js` | Classic worker: TinyASR (`init`, `model`, `start`, `audio`, `stop`, `file`) + TinyLID (`lid-init`, `predict`) |
| `app/renderer/engine/helper.js` | Helper thread for the multi-thread WASM build (shared memory + `parallel_for`) |
| `app/engine/node-engine.cjs` | CommonJS Node engine: `createNodeEngine`, `decodeWavTo16k`, `wordsToText` (no Electron, no npm deps) |

## Renderer — `app/renderer/engine/engine.js`

```js
import { TinyAsrEngine, decodeAudioTo16k, encodeWav16k, wordsToText } from './engine/engine.js';
const engine = new TinyAsrEngine();          // optional: { assetBase, threads, single }
await engine.init();                         // loads WASM + Silero VAD (+ tinypar), starts tinylid in background
console.log(engine.threads);                 // actual threads in use (1..4)
await engine.loadModel('models/fa.tzf', p => {});   // p = { loaded, total, ratio }
const { text, lang, rtf, words } = await engine.transcribeFile({ modelUrl: 'models/fa.tzf', file, onEvent });
```

### `new TinyAsrEngine(opts?)`
- `assetBase` — base URL of the vendor runtime. Default: `new URL('../vendor/', import.meta.url)` → `app://goftar/vendor/`.
- `threads` — max threads (default 4). Effective count = `min(threads, navigator.hardwareConcurrency)` when multi-threading is possible; `threads: 1` forces single-thread.
- `single: true` — force single-thread. Also forced by page query `?single=1` (handy for tests/diagnostics).
- `blobWorkers: true` — test-only: skip the same-origin worker URL and use Blob workers immediately.
- Multi-thread is used only when `crossOriginIsolated === true`, `SharedArrayBuffer` exists and threads > 1: the worker instantiates `tinyasr-mt-relaxed.wasm` (or `tinyasr-mt.wasm`) with helper workers; if helper startup fails it silently falls back to single-thread and `threads` reports the real number (from the ready message).

### Methods
| Method | Notes |
|---|---|
| `async init()` | Idempotent; retryable after failure. Fetches WASM (relaxed if `WebAssembly.validate` passes, else plain), `silero_vad.onnx`, optional `tinypar.tpar`, then spawns the recognition worker. TinyLID boots in the background. |
| `get threads` | Planned thread count before `init()` resolves, actual count after. |
| `async loadModel(modelUrl, onProgress?)` | Resolves `modelUrl` against the document URL (`'models/fa.tzf'` → `app://goftar/models/fa.tzf`; absolute URLs pass through), streams it with `onProgress({loaded,total,ratio})`, gunzips if the bytes start with `1f 8b`, loads into the worker. Cached per resolved URL (concurrent calls share one download; a failed load is evicted). Resolves to the resolved URL. |
| `async transcribeFile({modelUrl, file, onEvent?, langs?})` | `file`: `File`/`Blob`, `ArrayBuffer`, typed array or `{name, data}`. Decodes via Web Audio to 16 kHz mono, ensures the model is loaded, pushes 80,000-sample chunks, drains `tinyasr_file_next`, calls `tinyasr_file_finish`, drains again. Resolves `{ text, lang, rtf, words }` (`text = wordsToText(words)`). Concurrent calls are serialized in call order. `langs` defaults to `''` (tinyasr then uses the model's languages; `fa` for `fa.tzf`). |
| `async startLive({modelUrl, langs?, onEvent?})` | Ensures model loaded, creates a session (`tinyasr_session_new`, beam 1, start language = first code of `langs`). Resolves once the worker confirms the session exists. |
| `pushAudio(float32)` | Copies the chunk, posts it to the worker (transferred). Safe to call as fast as you like and to reuse the caller's buffer. No-op when no live session is active. |
| `async stopLive()` | `tinyasr_session_finish` + `tinyasr_session_free`; finish events are forwarded to `onEvent` first. Resolves `{ text, words, lang }` from the accumulated commit/replace events. Returns `{text:'', words:[], lang:null}` if no session is active. |
| `async detectLanguage(float32)` | TinyLID on 16 kHz PCM. Applies the demo's `speechOnly` filter internally, so pass raw recording PCM. Needs ≥ 1 s of speech after filtering (max first 30 s) else `null`. Resolves `{ lang, p, top:[{lang,p} ×5] }` or `null`; never throws and never rejects. Works right after `init()` (awaits the background tinylid boot). |
| `async dispose()` | Terminates workers/helpers, rejects pending work with `Error('engine disposed')`, resolves pending LID waits with `null`. Subsequent `init()` rejects. |

### Events (forwarded to `onEvent`)
`{type:'commit', words}`, `{type:'replace', words}`, `{type:'partial', open, tail}`, `{type:'progress', done, lang}`, `{type:'language', lang}`. Exceptions thrown by `onEvent` are caught and logged, never break the engine.

### Worker & CSP notes
- Workers are spawned from the same-origin URL `engine/worker.js` first (works with `worker-src 'self'` and no `blob:`), falling back to a Blob worker built from the fetched text (works where only `blob:` is allowed). The helper of the multi-thread build does the same (`engine/helper.js` first, then Blob source).
- Verified under CSP `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'`.
- Vendor aux files (`silero_vad.onnx`, `tinypar.tpar`, `tinylid.bin`): plain or gzip is detected by magic bytes; on 404 the engine retries `<name>.gz` (dev layout with only gzipped aux files works). Models get the same `.gz` fallback and gunzip sniff.

### Helpers
- `decodeAudioTo16k(input)` → `Promise<Float32Array>` — `AudioContext.decodeAudioData` + `OfflineAudioContext(1, ceil(duration*16000), 16000)`. Accepts `File`/`Blob`, `ArrayBuffer`, typed arrays and `{name, data}`. Never detaches caller-owned ArrayBuffers (decode input is copied).
- `encodeWav16k(chunks)` → `Blob` (`audio/wav`, 16 kHz mono 16-bit). `chunks` is a `Float32Array` or an array of them.
- `wordsToText(words)` → string. Space before each word except when `word.join === true`; `"\n"` / `"\n\n"` words are emitted verbatim (same rule as the demo's `spans`).

## Node — `app/engine/node-engine.cjs`

```js
const { createNodeEngine, decodeWavTo16k } = require('./node-engine.cjs');
const eng = createNodeEngine({ vendorDir, modelsDir });
await eng.init();
const { text, lang, words } = await eng.transcribeWav(wavBuffer, { modelFile: 'fa.tzf', langs: 'fa' });
```

- `init()`: single-thread WASM — `tinyasr-relaxed.wasm` when `WebAssembly.validate` passes, else `tinyasr.wasm`; env import `now` (seconds). Loads `silero_vad.onnx` (or `.onnx.gz`) and optional `tinypar.tpar` (or `.gz`) from `vendorDir`.
- `transcribeWav(wavBuffer, {modelFile = 'fa.tzf', langs = ''})`: loads `path.join(modelsDir, modelFile)` (cached per `modelFile`, gzip tolerated), applies tinypar if present, runs `tinyasr_file_new` / `tinyasr_file_push` (80,000-sample chunks) / `tinyasr_file_next` / `tinyasr_file_finish` / `tinyasr_file_lang` / `tinyasr_file_free` exactly like the demo worker. Resolves `{ text, lang, words }`. Calls are synchronous after `init()` (no interleaving). Auto-initializes if `init()` was not called.
- `decodeWavTo16k(buf)`: RIFF/WAVE only. PCM 16/24/32-bit and IEEE float32 (incl. `WAVE_FORMAT_EXTENSIBLE`), mono/stereo, any sample rate; downmixes to mono, clamps to [-1, 1], linear resampling to 16 kHz. Anything else throws `Error('unsupported-wav')`.
- `wordsToText(words)` is also exported.

## Additions / deviations from CONTRACT
- `transcribeFile` accepts optional `langs`; `new TinyAsrEngine` accepts optional `threads` / `single` / `assetBase` / `blobWorkers`, and `?single=1` forces single-thread.
- `loadModel` resolves to the resolved URL and also tries `<url>.gz` on 404.
- Worker scripts are fetched text + Blob fallback in addition to the same-origin worker URL (CSP resilient).
- No full auto-detect (`LID_AT` / candidates / model switching) inside the engine — only `detectLanguage`; model selection stays in the UI as the contract allows.

## Tests
```
node tests/engine/node-engine-test.cjs
app\node_modules\.bin\electron.cmd tests\engine\run-renderer-test.cjs
```
Both prepare plain vendor + model files under `tests/.tmp/` themselves (gunzip from `app/vendor/*.gz` and `app/assets/models/fa.tzf.gz`). The renderer harness exits `0` only if all passes succeed: multi-thread (`threads > 1`), forced single-thread, gzip vendor/model layout with Blob workers, and strict-CSP multi-thread.
