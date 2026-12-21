// Self-check for the local OpenAI-compatible server (GPL-3.0-or-later).
// Run: node tests/server-test.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TMP = path.join(__dirname, '.tmp', 'server');
const vendorDir = path.join(TMP, 'vendor');
const modelsDir = path.join(TMP, 'models');
fs.mkdirSync(vendorDir, { recursive: true });
fs.mkdirSync(modelsDir, { recursive: true });

for (const f of ['tinyasr.wasm', 'tinyasr-relaxed.wasm', 'tinyasr-mt.wasm', 'tinyasr-mt-relaxed.wasm']) {
  fs.copyFileSync(path.join(ROOT, 'app', 'vendor', f), path.join(vendorDir, f));
}
for (const [gz, plain] of [['silero_vad.onnx.gz', 'silero_vad.onnx'], ['tinypar.tpar.gz', 'tinypar.tpar']]) {
  const dst = path.join(vendorDir, plain);
  if (!fs.existsSync(dst)) fs.writeFileSync(dst, zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'app', 'vendor', gz))));
}
const modelPath = path.join(modelsDir, 'fa.tzf');
if (!fs.existsSync(modelPath)) fs.writeFileSync(modelPath, zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'app', 'assets', 'models', 'fa.tzf.gz'))));

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'catalog.json'), 'utf8'));
const { createLocalServer } = require(path.join(ROOT, 'app', 'server', 'local-server.cjs'));
const wav = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample_fa_16k.wav'));
const reference = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample_fa.txt'), 'utf8').trim();

function normalize(s) {
  return String(s).replace(/[\u064A\u0649]/g, 'ی').replace(/\u0643/g, 'ک').replace(/[\u200c\u200f\u200e]/g, ' ').replace(/[،.,!?؛:()"'«»]/g, ' ').replace(/\s+/g, ' ').trim();
}
function overlap(a, b) {
  const A = new Set(normalize(a).split(' ')); const B = new Set(normalize(b).split(' '));
  let hit = 0; for (const w of A) if (B.has(w)) hit++;
  return hit / Math.max(1, B.size);
}

(async () => {
  const srv = createLocalServer({ port: 47899, vendorDir, modelsDir, catalog, getDefaultModel: () => 'fa.tzf', log: (m) => console.log('[server]', m) });
  const st = await srv.start();
  assert.strictEqual(st.running, true, 'server started');
  try {
    const health = await (await fetch('http://127.0.0.1:47899/health')).json();
    assert.strictEqual(health.ok, true);
    assert.ok(health.data.some((m) => m.id === 'fa.tzf'));

    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'dictation.wav');
    form.append('model', 'gpt-transcribe');
    form.append('languages[]', 'fa');
    const res = await fetch('http://127.0.0.1:47899/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer sk-local' }, body: form });
    assert.strictEqual(res.status, 200, 'status 200');
    const data = await res.json();
    console.log('server text:', data.text);
    console.log('reference  :', reference);
    const sim = overlap(data.text, reference);
    console.log('word overlap:', (sim * 100).toFixed(0) + '%', 'model:', data.model, 'lang:', data.language);
    assert.ok(sim >= 0.8, 'expected Persian transcript close to reference');
    assert.strictEqual(data.model, 'fa.tzf');

    // plain text format + no language field (T3 with "auto")
    const form2 = new FormData();
    form2.append('file', new Blob([wav], { type: 'audio/wav' }), 'dictation.wav');
    form2.append('response_format', 'text');
    const res2 = await fetch('http://127.0.0.1:47899/v1/audio/transcriptions', { method: 'POST', body: form2 });
    assert.strictEqual(res2.status, 200);
    const txt = await res2.text();
    assert.ok(overlap(txt, reference) >= 0.8, 'auto/text path works');
    console.log('text-format path ok, length', txt.length);

    console.log('PASS local-server');
  } finally {
    await srv.stop();
  }
})().catch((err) => { console.error('FAIL', err); process.exit(1); });
