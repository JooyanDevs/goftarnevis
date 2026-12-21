<div dir="rtl">

# گفتارنویس

**تبدیل گفتار به متن، کاملاً آفلاین، روی ویندوز — با موتور متن‌باز TinyASR تلگرام.**

گفتارنویس یک برنامهٔ دسکتاپ سبک برای ویندوز است که فایل صوتی/تصویری یا صدای زندهٔ میکروفون را روی خودِ دستگاه به متن فارسی (و ۷۵ زبان دیگر) تبدیل می‌کند. هیچ صدایی به اینترنت فرستاده نمی‌شود، حساب کاربری لازم نیست و بعد از نصب بسته‌های زبانی، بدون اینترنت کار می‌کند.

![صفحهٔ اصلی گفتارنویس](docs/screenshots/desktop-transcribe.png)

<table>
<tr>
<td><img src="docs/screenshots/transcribe-done.png" alt="رونویسی انجام‌شده" /></td>
<td><img src="docs/screenshots/desktop-models.png" alt="بسته‌های زبانی" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/desktop-settings.png" alt="تنظیمات" /></td>
<td><img src="docs/screenshots/dark-transcribe.png" alt="تم تاریک" /></td>
</tr>
</table>

## امکانات

- **فایل به متن**: فایل صوتی یا ویدیویی را بکش و رها کن؛ متن با علائم نگارشی، کپی، ذخیره به `.txt` و زیرنویس `.srt`.
- **صدای زنده**: با میکروفون حرف بزن و متن را هم‌زمان ببین؛ با توقف، متن نهایی آماده است.
- **بسته‌های زبانی**: ۳۸ بسته برای ۷۵ زبان؛ فارسی (`fa.tzf`) از اول همراه برنامه است. بقیه (از جمله بستهٔ دوزبانهٔ `en-fa.tzf`) را از تب «بسته‌های زبانی» دانلود کن؛ بعد از دانلود آفلاین می‌مانند. امکان افزودن فایل دستی هم هست.
- **تشخیص خودکار زبان** با `tinylid` وقتی زبان را انتخاب نکرده‌ای.
- **اتصال به T3 Code**: سرور محلی سازگار با OpenAI روی `http://127.0.0.1:47821/v1/audio/transcriptions` تا دیکتهٔ T3 Code هم از همین موتور استفاده کند.
- **به‌روزرسانی خودکار**: برنامه از انتشارهای گیت‌هاب نسخهٔ تازه را می‌گیرد و بی‌صدا نصب می‌کند؛ هنگام روشن شدن ویندوز هم در پس‌زمینه بررسی می‌شود.
- **رابط فارسی راست‌چین** با فونت وزیرمتن، حالت روشن/تاریک/سیستم، میان‌برهای صفحه‌کلید.

## نصب

فایل `GoftarNevis-Setup-<version>.exe` را از [انتشارهای گیت‌هاب](https://github.com/JooyanDevs/goftarnevis/releases) بگیر و اجرا کن. نصب برای کاربر عادی است (بدون نیاز به دسترسی ادمین) و در `%LOCALAPPDATA%\Programs\GoftarNevis` می‌نشیند.

## استفاده

| کار | روش |
| --- | --- |
| رونویسی فایل | تب «تبدیل گفتار» ← «فایل» ← فایل را بکش و رها کن یا انتخاب کن |
| ضبط زنده | تب «تبدیل گفتار» ← «میکروفون» ← «شروع ضبط» |
| دانلود زبان جدید | تب «بسته‌های زبانی» ← جست‌وجو ← «دانلود» |
| تنظیمات | تب «تنظیمات»: تم، مدل پیش‌فرض، تشخیص خودکار زبان، به‌روزرسانی، سرور محلی |
| میان‌برها | `Ctrl+O` باز کردن فایل، `Ctrl+S` ذخیرهٔ متن، `Ctrl+۱..۴` جابه‌جایی تب‌ها، `Ctrl+Shift+R` شروع/توقف ضبط |

## اتصال به T3 Code (اختیاری)

گفتارنویس وقتی باز است (حتی در سینی سیستم) یک سرور محلی روی پورت `47821` دارد:

```powershell
curl.exe -s http://127.0.0.1:47821/health
curl.exe -s -X POST http://127.0.0.1:47821/v1/audio/transcriptions -F "file=@voice.ogg" -F "language=fa"
```

برای دیکتهٔ T3 Code:

1. در تنظیمات گفتارنویس، «سرور محلی» روشن باشد (پیش‌فرض) و پورت `47821` بماند.
2. در T3 Code: `Settings → Voice → Transcribe with` گزینهٔ ابری OpenAI را انتخاب کن و به‌جای کلید `sk-local` بگذار.
3. اسکریپت `tools\t3-patch\patch-t3.cjs` (و watcher آن) آدرس OpenAI را با همان طول بایت به سرور محلی تغییر می‌دهد؛ بعد از هر به‌روزرسانی T3 Code خودکار دوباره اعمال می‌شود.

مدل محلی خود T3 (Nemotron فارسی) دست‌نخورده باقی می‌ماند.

## ساخت از سورس

پیش‌نیازها: Node.js 22+، [Inno Setup 6](https://jrsoftware.org/isinfo.php) (فقط برای ساخت نصب‌کننده).

```powershell
node tools/fetch-assets.cjs   # دانلود wasm و مدل‌های همراه از مخزن TinyASR
cd app; npm install; cd ..
node tools/build.cjs          # خروجی: dist\installer\GoftarNevis-Setup-<version>.exe
node tools/release.cjs        # انتشار در گیت‌هاب + ساخت تگ (نیاز به gh)
```

تست‌ها:

```powershell
node tests\engine\node-engine-test.cjs
app\node_modules\.bin\electron.cmd tests\engine\run-renderer-test.cjs
```

## ساختار پروژه

| مسیر | توضیح |
| --- | --- |
| `app/main.cjs` | پروسهٔ اصلی Electron: پروتکل `app://`، مدیریت بسته‌ها، تنظیمات، سینی، سرور محلی، به‌روزرسانی |
| `app/preload.cjs` | پل امن `window.goftar` بین رابط و main |
| `app/renderer/` | رابط کاربری فارسی (HTML/CSS/JS) و موتور WASM در `renderer/engine/` |
| `app/engine/node-engine.cjs` | همان موتور TinyASR در Node برای سرور محلی |
| `app/catalog.json` | فهرست بسته‌های زبانی (تولید با `tools/build-catalog.cjs`) |
| `app/server/local-server.cjs` | سرور سازگار با OpenAI روی `127.0.0.1:47821` |
| `tools/` | ساخت، انتشار، دانلود دارایی‌ها، وصلهٔ T3 Code، ساخت آیکون |
| `installer/GoftarNevis.iss` | نصب‌کنندهٔ Inno Setup |
| `PRODUCT.md`, `DESIGN.md` | سند محصول و سند طراحی |

## حریم خصوصی

- تشخیص صدا کاملاً داخل برنامه (WebAssembly) انجام می‌شود؛ هیچ درخواست شبکه‌ای هنگام رونویسی زده نمی‌شود.
- تنها تماس‌های شبکه‌ای: دانلود بستهٔ زبانی به درخواست تو، و بررسی/دریافت به‌روزرسانی از گیت‌هاب. هر دو در تنظیمات قابل خاموش کردن‌اند.
- فونت وزیرمتن، آیکون‌ها و همهٔ دارایی‌های رابط داخل برنامه‌اند.

## مجوز و اعتبارها

- کد برنامه: **GPL-3.0-or-later**.
- موتور تشخیص گفتار و مدل‌ها: [TinyASR](https://github.com/dkaraush/tinyasr) از Dmytro Karaush / Telegram، منتشرشده روی [Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR) با مجوز GPL-3.0 — بر پایهٔ دادهٔ YODAS v3 و Silero VAD (MIT).
- طراحی رابط با راهنمای مهارت [impeccable](https://github.com/pbakaus/impeccable) و [وایب‌فارسی](https://vibefarsi.ir).
- ساختهٔ [Jooyan](https://github.com/JooyanDevs).

</div>
