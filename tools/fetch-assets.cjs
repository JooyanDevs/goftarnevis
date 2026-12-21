// Fetch upstream TinyASR runtime + bundled model assets (GPL-3.0). Safe to re-run; skips files that exist.
// Usage: node tools/fetch-assets.cjs [--force]
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const force = process.argv.includes('--force');
const GH = 'https://raw.githubusercontent.com/dkaraush/tinyasr/main';
const HF = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models';
const files = [
  ['app/vendor/tinyasr.wasm', `${GH}/web/tinyasr.wasm`],
  ['app/vendor/tinyasr-relaxed.wasm', `${GH}/web/tinyasr-relaxed.wasm`],
  ['app/vendor/tinyasr-mt.wasm', `${GH}/web/tinyasr-mt.wasm`],
  ['app/vendor/tinyasr-mt-relaxed.wasm', `${GH}/web/tinyasr-mt-relaxed.wasm`],
  ['app/vendor/tinypar.tpar.gz', `${GH}/models/tinypar.tpar.gz`],
  ['app/vendor/tinylid.bin.gz', `${GH}/models/tinylid.bin.gz`],
  ['app/vendor/silero_vad.onnx.gz', `${GH}/models/silero_vad.onnx.gz`],
  ['app/vendor/tinyasr-LICENSE.txt', `${GH}/LICENSE`],
  ['app/vendor/web-demo-reference.html', `${GH}/web/index.html`],
  ['app/assets/models/fa.tzf.gz', `${HF}/fa.tzf.gz`],
];
for (const [rel, url] of files) {
  const dst = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (!force && fs.existsSync(dst) && fs.statSync(dst).size > 100) { console.log('ok    ' + rel); continue; }
  console.log('fetch ' + rel);
  const r = spawnSync('curl.exe', ['-sS', '-L', '--fail', '--retry', '3', '-o', dst + '.part', url], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('failed: ' + url); process.exit(1); }
  fs.renameSync(dst + '.part', dst);
}
console.log('assets ready');
