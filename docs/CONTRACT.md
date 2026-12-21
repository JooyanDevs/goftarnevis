# قرارداد فنی گفتارنویس (نسخهٔ ۱)

همهٔ مسیرها نسبت به ریشهٔ پروژه هستند. این سند مرز مالکیت فایل‌ها و APIهای مشترک را مشخص می‌کند تا کارها موازی و بدون تداخل جلو بروند.

## مالکیت فایل‌ها
| بخش | مالک | مسیرها |
|---|---|---|
| موتور رندرر + موتور Node + تست‌های موتور | ساب‌ایجنت «موتور» | `app/renderer/engine/**`, `app/engine/**`, `tests/engine/**`, `tests/fixtures/**` |
| رابط کاربری + DESIGN.md | ساب‌ایجنت «طراحی» | `app/renderer/index.html`, `app/renderer/styles.css`, `app/renderer/app.js`, `app/renderer/icons.js`, `DESIGN.md` |
| Electron main/preload، سرور محلی، اسکریپت‌های ساخت، نصب‌کننده، T3، انتشار | عامل اصلی | `app/main.cjs`, `app/preload.cjs`, `app/package.json`, `app/catalog.json`, `app/vendor/**`, `app/assets/**`, `app/server/**`, `tools/**`, `installer/**`, `PRODUCT.md`, `docs/CONTRACT.md` |

هیچ‌کس فایل‌های دیگری را بازنویسی نکند. برای تغییر در قرارداد، اول با عامل اصلی هماهنگ شود.

## آدرس‌دهی در رندرر
در Electron، شمای سفارشی `app://goftar/` ریشه‌اش `app/renderer/` است و هدرهای `Cross-Origin-Opener-Policy: same-origin` و `Cross-Origin-Embedder-Policy: require-corp` دارد؛ پس `crossOriginIsolated === true` و `SharedArrayBuffer` در دسترس است.
- `app://goftar/index.html`, `app.js`, `styles.css`, `engine/engine.js`, `fonts/*.ttf`
- `app://goftar/catalog.json` → `app/catalog.json`
- `app://goftar/vendor/<name>` → فایل‌های `app/vendor` (در تولید: `tinyasr.wasm`, `tinyasr-relaxed.wasm`, `tinyasr-mt.wasm`, `tinyasr-mt-relaxed.wasm`, `tinypar.tpar`, `tinylid.bin`, `silero_vad.onnx` به‌صورت بازشده؛ در توسعه ممکن است `.gz` باشند. موتور باید هر دو را بپذیرد: اگر دو بایت اول `1f 8b` بود، gunzip کند.)
- `app://goftar/models/<file>.tzf` → مدل‌های نصب‌شده در `%APPDATA%\GoftarNevis\models\` به‌صورت plain `.tzf` (فقط مدل‌های نصب‌شده ۲۰۰ می‌دهند؛ در تست موتور، هارنس خودش این مسیر را سرو کند).
- مدل‌های اولیه در `app/assets/models/fa.tzf.gz` و `app/assets/models/en-fa.tzf.gz` هستند؛ main در اولین اجرا آن‌ها را در `%APPDATA%\GoftarNevis\models\` باز می‌کند.

`catalog.json`: `{ models:[{file,nameEn,nameFa,downloadMb,langs,langNamesFa,bundled,url,urlFallback}], modelOf, lidAt, languagesFa, variantsFa }`.

## API موتور رندرر — `app/renderer/engine/engine.js` (ES module)
```js
export class TinyAsrEngine {
  constructor(opts = {})            // assetBase پیش‌فرض: '../vendor/' (نسبت به engine.js → app://goftar/vendor/)
  async init()                      // آماده‌سازی worker + wasm (relaxed در صورت پشتیبانی، mt اگر crossOriginIsolated و SharedArrayBuffer و threads>1)؛ tinylid را هم در پس‌زمینه راه بیندازد
  get threads()                     // تعداد تردهای استفاده‌شده (۱ یا بیشتر)
  async loadModel(modelUrl, onProgress?)   // مثال: 'models/fa.tzf' یا URL مطلق. دانلود (با کش) + load در worker. onProgress({loaded,total,ratio})
  async transcribeFile({ modelUrl, file, onEvent })  // file: File|Blob یا {name, data:ArrayBuffer}. خودش decodeAudioTo16k می‌کند. onEvent(event) برای commit/replace/partial/progress. خروجی: { text, lang, rtf, words }
  async startLive({ modelUrl, langs, onEvent })      // langs: 'fa' یا 'fa,en' (رشتهٔ کدهای مدل). سپس pushAudio
  pushAudio(float32)                // تکه‌های 16k mono (از میکروفون/ورک‌لت). کپی/انتقال به worker.
  async stopLive()                  // پایان نشست؛ خروجی { text, words, lang }
  async detectLanguage(float32)     // tinylid روی PCM 16k (حداقل ~۱ ثانیه گفتار)؛ خروجی { lang, p, top:[{lang,p}] } یا null
  async dispose()
}
export async function decodeAudioTo16k(arrayBufferOrFile) // → Float32Array (Web Audio + OfflineAudioContext، mono 16k)
export function encodeWav16k(chunks) // → Blob WAV 16k mono 16bit
export function wordsToText(words)   // چسباندن کلمات با قاعدهٔ join (قبل از کلمه‌ای که join:true است فاصله نگذار)
```
قالب `Word`: `{ text, start, end, join? }` (ثانیه). رویدادها:
- `{ type:'commit', words:[Word,...] }`
- `{ type:'replace', words:[Word,...] }`
- `{ type:'partial', open:[Word,...], tail:[Word,...] }`
- `{ type:'progress', done:0..1, lang:'fa' }`
- `{ type:'language', lang }`

نکات رفتاری مهم (از دموی رسمی):
- در حالت فایل، کل PCM را ۸۰٬۰۰۰ نمونه‌ای push و `tinyasr_file_next` را drain کن؛ رویداد commit برای هر خروجی؛ پس از `tinyasr_file_finish` دوباره drain. `text` نهایی = `wordsToText(words)`.
- در حالت زنده: `startLive` یک session با `tinyasr_session_new` می‌سازد؛ `pushAudio` → `tinyasr_session_push` و رویدادهای JSON برگشتی را به onEvent بده؛ `stopLive` → `tinyasr_session_finish` + `tinyasr_session_free`. متن نهایی = اجتماع commit/replace ها.
- کد زبان‌ها: `langs` را همان‌طور که از UI می‌آید به worker بده (مثلاً `fa` یا `fa,en`). `codes()`/ترکیب انگلیسی کار UI است یا داخل engine اختیاری.
- `detectLanguage`: از منطق `lidBoot`/`detect`/`speechOnly` دموی رسمی (`app/vendor/web-demo-reference.html`) الگو بگیر؛ tinylid در همان wasm است (`tinylid_*`). اگر tinylid آماده نبود یا خطا داد، `null` برگردان (هرگز throw نکن).
- تشخیص خودکار کامل (LID_AT و candidates) در UI یا engine اختیاری است؛ حداقلِ لازم: `detectLanguage` درست کار کند.
- برای I/O فایل/مدل big: fetch در رندرر انجام می‌شود (همان مبدأ app://). مدل بارگذاری‌شده در worker کش شود (`loaded[url]`).

## API موتور Node — `app/engine/node-engine.cjs` (CommonJS، بدون Electron)
```js
const { createNodeEngine, decodeWavTo16k } = require('./node-engine.cjs');
const eng = createNodeEngine({ vendorDir, modelsDir }); // vendorDir شامل tinyasr*.wasm + silero_vad.onnx(.gz)
await eng.init(); // wasm تک‌رشته‌ای (tinyasr-relaxed.wasm اگر validate شد) + VAD
const { text, lang, words } = await eng.transcribeWav(wavBuffer, { modelFile: 'fa.tzf', langs: 'fa' });
// eng.listLoaded?() لازم نیست. مدل‌ها را کش کن. مسیر مدل: path.join(modelsDir, modelFile)
```
- `decodeWavTo16k(buf)` فقط WAV را می‌پذیرد (PCM16/PCM24/PCM32/F32، mono/stereo، هر نرخ نمونه‌برداری؛ resample خطی به 16k). برای ورودی غیر WAV خطای `unsupported-wav` بدهد.
- این موتور در Electron main برای سرور محلی OpenAI-سازگار استفاده می‌شود؛ باید بدون وابستگی npm و با Node 22+ کار کند.

## API پری‌لود — `window.goftar` (عامل اصلی)
```ts
type ModelPack = { file:string, nameEn:string, nameFa:string, downloadMb:number, langs:string[], langNamesFa:string[], bundled:boolean };
type InstalledModel = { file:string, sizeBytes:number, installedAt:number, source:'bundled'|'download'|'imported' };
type Settings = { theme:'system'|'light'|'dark', defaultModel:string, autoDetect:boolean, autoUpdate:boolean, startWithWindows:boolean, trayEnabled:boolean, localServerEnabled:boolean, localServerPort:number };
type UpdateInfo = { status:'idle'|'checking'|'available'|'not-available'|'downloading'|'downloaded'|'error', currentVersion:string, latestVersion?:string, notes?:string, progress?:number, error?:string };

window.goftar = {
  getAppInfo(): Promise<{version:string, name:string, isPackaged:boolean, dataDir:string, updateFeed:string}>,
  listModels(): Promise<{catalog:ModelPack[], installed:InstalledModel[]}>,
  downloadModel(file:string): Promise<{ok:boolean, error?:string}>,
  cancelModelDownload(file:string): Promise<void>,
  deleteModel(file:string): Promise<{ok:boolean, error?:string}>,
  importModel(): Promise<{ok:boolean, file?:string, error?:string}>,
  onModelProgress(cb:(p:{file:string, phase:'download'|'extract'|'verify', received:number, total:number, ratio:number})=>void): () => void,
  getSettings(): Promise<Settings>,
  setSettings(patch:Partial<Settings>): Promise<Settings>,
  getServerStatus(): Promise<{running:boolean, port:number, error?:string}>,
  checkForUpdate(silent?:boolean): Promise<UpdateInfo>,
  downloadAndInstallUpdate(): Promise<{ok:boolean, error?:string}>,
  onUpdateStatus(cb:(info:UpdateInfo)=>void): () => void,
  openExternal(url:string): Promise<void>,
  saveTextFile(opts:{defaultName:string, content:string}): Promise<{ok:boolean, path?:string}>,
  onOpenFile(cb:(file:{name:string, data:Uint8Array})=>void): () => void,  // فایل از خط فرمان / Open with / دراپ‌شده روی آیکون
  readDroppedFilePath?(path:string): Promise<{name:string, data:Uint8Array}|null>, // اختیاری؛ دراپ فایل در Electron مسیر واقعی می‌دهد
  setWindowTitle?(title:string): void,
  onMenuAction(cb:(action:'record'|'open-file'|'check-update'|'settings'|'models')=>void): () => void,
};
```
اگر لازم شد میدان جدیدی به API اضافه شود، عامل اصلی آن را در `app/preload.cjs` و همین سند به‌روز می‌کند و به طراحی خبر می‌دهد.

## تست موتور
- فیکسچر: `tests/fixtures/sample_fa_16k.wav` (مونو ۱۶ کیلوهرتز) از یک نمونهٔ صوتی فارسی ساخته شده؛ متن مرجع در `tests/fixtures/sample_fa.txt` است.
- تست رندرر: `npx electron tests/engine/run-renderer-test.cjs` (هارنس خودت) که صفحه‌ای با پروتکل app:// و هدرهای COOP/COEP باز کند، `transcribeFile` روی فایل نمونه را اجرا و نتیجه را در stdout چاپ کند؛ خروج باید شامل متن فارسی قابل‌قبول (حداقل شباهت بالا با مرجع) باشد.
- تست Node: `node tests/engine/node-engine-test.cjs` → چاپ متن و مقایسه با مرجع.
- تست LID: `detectLanguage` روی نمونهٔ فارسی باید `fa` بدهد (اگر tinylid کار کند).
