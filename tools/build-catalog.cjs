// Builds app/catalog.json from the tinyasr web demo's model table (single source: upstream metadata).
const fs = require('fs');
const path = require('path');

const ref = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'web-demo-reference.html'), 'utf8');
const start = ref.indexOf('const MODELS = [');
const end = ref.indexOf('// tinylid runs once');
const block = ref.slice(start, end) + '\nreturn { MODELS, NAMES, MODEL_OF };';
const { MODELS, MODEL_OF } = new Function('navigator', block)({ language: 'fa' });
// The demo's table omits the older bilingual en-fa pack published in the repo/HF models folder; keep it downloadable.
if (!MODELS.some((m) => m.file === 'en-fa.tzf')) {
  MODELS.splice(4, 0, { file: 'en-fa.tzf', name: 'Persian + English (bilingual v1)', langs: ['en', 'fa'], mb: 30.1 });
}

const FA = {
  en: 'انگلیسی', ru: 'روسی', uk: 'اوکراینی', es: 'اسپانیایی', it: 'ایتالیایی', pt: 'پرتغالی', uz: 'ازبکی',
  fa: 'فارسی', km: 'خمری', ar: 'عربی', id: 'اندونزیایی', ms: 'مالایی', fr: 'فرانسوی', de: 'آلمانی', zh: 'چینی',
  tr: 'ترکی استانبولی', az: 'آذربایجانی', hi: 'هندی', mr: 'مراتی', ur: 'اردو', pl: 'لهستانی', cs: 'چکی', sk: 'اسلواکی',
  bg: 'بلغاری', sr: 'صربی', sr_latn: 'صربی (لاتین)', hr: 'کروات', bs: 'بوسنیایی', sl: 'اسلوونیایی', mk: 'مقدونی',
  gu: 'گجراتی', bn: 'بنگالی', pa: 'پنجابی', si: 'سینهالی', or: 'اودیا', as: 'آسامی', ta: 'تامیلی', te: 'تلوگو',
  kn: 'کانادا', ml: 'مالایالم', hu: 'مجاری', fi: 'فنلاندی', et: 'استونیایی', ro: 'رومانیایی', sq: 'آلبانیایی',
  el: 'یونانی', ka: 'گرجی', hy: 'ارمنی', yue: 'کانتونی', lt: 'لیتوانیایی', lv: 'لتونیایی', ku: 'کردی',
  kmr: 'کرمانجی', ckb: 'سورانی', tt: 'تاتاری', ba: 'باشقیری', mn: 'مغولی', tg: 'تاجیکی', tk: 'ترکمنی',
  am: 'امهری', be: 'بلاروسی', nl: 'هلندی', sv: 'سوئدی', no: 'نروژی', nn: 'نروژی نو', da: 'دانمارکی', is: 'ایسلندی',
  af: 'آفریقایی', ja: 'ژاپنی', he: 'عبری', kk: 'قزاقی', ky: 'قرقیزی', th: 'تایلندی', lo: 'لائوسی', my: 'برمه‌ای',
  ko: 'کره‌ای', vi: 'ویتنامی',
};
const base = (t) => t.split('-')[0].toLowerCase();
const VARIANTS = {
  'uz-Latn': 'لاتین', 'uz-Latin-Russian': 'لاتین و روسی', 'uz-Cyrl': 'سیریلیک',
  'ar-EG': 'مصری', 'ar-Levantine': 'شامی', 'ar-Gulf': 'خلیجی', 'ar-IQ': 'عراقی', 'ar-MA': 'مراکشی', 'ar-DZ': 'الجزایری',
  'ar-TN': 'تونسی', 'ar-LY': 'لیبیایی', 'ar-SD': 'سودانی', 'ar-YE': 'یمنی', 'ar-MR': 'موریتانی',
  'zh-Hans': 'ساده', 'zh-Hant': 'سنتی', 'hi-Deva': 'دیواناگری', 'mr-Deva': 'دیواناگری',
  'sr_latn': 'لاتین', 'no-Bokmål': 'بوکمول', 'no-Nynorsk': 'نینوشک', 'ja-Hira': 'هیراگانا', 'ja-Kana': 'کاتاکانا',
};
function langName(tag) {
  const code = tag.toLowerCase();
  if (VARIANTS[tag]) return FA[code] ? `${FA[code]} (${VARIANTS[tag]})` : `${tag} (${VARIANTS[tag]})`;
  return FA[base(tag)] || tag;
}
function modelName(m) {
  if (m.file === 'fa.tzf') return 'فارسی';
  const seen = new Set();
  const names = [];
  for (const l of m.langs) {
    const n = FA[base(l)] || langName(l);
    if (!seen.has(n)) { seen.add(n); names.push(n); }
  }
  if (m.file === 'en-fa.tzf') return 'فارسی و انگلیسی';
  return names.join('، ');
}
const catalog = MODELS.map((m) => ({
  file: m.file,
  nameEn: m.name,
  nameFa: modelName(m),
  downloadMb: m.mb,
  langs: m.langs,
  langNamesFa: m.langs.map(langName),
  bundled: m.file === 'fa.tzf',
  url: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/${m.file}.gz`,
  urlFallback: `https://raw.githubusercontent.com/dkaraush/tinyasr/main/models/${m.file}.gz`,
}));
const out = {
  upstream: 'https://github.com/dkaraush/tinyasr',
  models: catalog,
  modelOf: MODEL_OF,
  lidAt: [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]],
  languagesFa: FA,
  variantsFa: VARIANTS,
};
fs.writeFileSync(path.join(__dirname, '..', 'app', 'catalog.json'), JSON.stringify(out, null, 2));
console.log('catalog:', catalog.length, 'packs');
for (const c of catalog) console.log(' ', c.file.padEnd(24), c.nameFa);
