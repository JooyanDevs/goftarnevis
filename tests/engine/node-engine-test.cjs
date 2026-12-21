// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine test — Node engine on the Persian fixture (transcript + WAV decoder checks).
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const { createNodeEngine, decodeWavTo16k } = require('../../app/engine/node-engine.cjs');
const { prepareFixtures } = require('./prepare.cjs');
const { normWords, wordOverlap } = require('./text-compare.cjs');

const REF_FILE = require('path').join(__dirname, '..', 'fixtures', 'sample_fa.txt');

function wavHeader({ rate, ch, bits, tag = 1, dataLen }) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(36 + dataLen, 4);
  b.write('WAVE', 8, 'latin1');
  b.write('fmt ', 12, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(tag, 20);
  b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * ch * (bits / 8), 28);
  b.writeUInt16LE(ch * (bits / 8), 32);
  b.writeUInt16LE(bits, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(dataLen, 40);
  return b;
}

function checkDecoder() {
  // non-WAV inputs are rejected with the exact message
  for (const bad of [Buffer.from('hello world, not a wav'), Buffer.alloc(0), Buffer.from('RIFFxxxxWAVEjunk'), 'nope', null]) {
    assert.throws(() => decodeWavTo16k(bad), /unsupported-wav/);
  }
  // 48 kHz stereo 16-bit -> 16 kHz mono, resampled duration, channels averaged
  const frames = 4800; // 0.1 s at 48k -> 1600 samples at 16k
  const data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    data.writeInt16LE(1000, i * 4);
    data.writeInt16LE(3000, i * 4 + 2);
  }
  const x = decodeWavTo16k(Buffer.concat([wavHeader({ rate: 48000, ch: 2, bits: 16, dataLen: data.length }), data]));
  assert.equal(x.length, 1600);
  assert.ok(Math.abs(x[0] - 2000 / 32768) < 1e-4, 'stereo average');
  // float32 mono
  const fd = Buffer.alloc(160 * 4);
  for (let i = 0; i < 160; i++) fd.writeFloatLE(0.25, i * 4);
  const f = decodeWavTo16k(Buffer.concat([wavHeader({ rate: 16000, ch: 1, bits: 32, tag: 3, dataLen: fd.length }), fd]));
  assert.equal(f.length, 160);
  assert.ok(Math.abs(f[10] - 0.25) < 1e-6);
  // 24-bit mono
  const d24 = Buffer.alloc(160 * 3);
  for (let i = 0; i < 160; i++) d24.writeIntLE(-4194304, i * 3, 3); // -0.5
  const m = decodeWavTo16k(Buffer.concat([wavHeader({ rate: 16000, ch: 1, bits: 24, dataLen: d24.length }), d24]));
  assert.ok(Math.abs(m[5] + 0.5) < 1e-4, '24-bit decode');
  // 32-bit PCM mono
  const d32 = Buffer.alloc(160 * 4);
  for (let i = 0; i < 160; i++) d32.writeInt32LE(1073741824, i * 4); // 0.5
  const m32 = decodeWavTo16k(Buffer.concat([wavHeader({ rate: 16000, ch: 1, bits: 32, dataLen: d32.length }), d32]));
  assert.ok(Math.abs(m32[5] - 0.5) < 1e-5, '32-bit PCM decode');
  // 8-bit PCM is unsupported
  const d8 = Buffer.alloc(160);
  assert.throws(() => decodeWavTo16k(Buffer.concat([wavHeader({ rate: 16000, ch: 1, bits: 8, dataLen: d8.length }), d8])), /unsupported-wav/);
  console.log('decodeWavTo16k checks: ok');
}

(async () => {
  checkDecoder();
  const fx = prepareFixtures();
  const wav = fs.readFileSync(fx.fixturePath);
  const ref = fs.readFileSync(REF_FILE, 'utf8').trim();

  const eng = createNodeEngine({ vendorDir: fx.vendorDir, modelsDir: fx.modelsDir });
  let t = Date.now();
  await eng.init();
  console.log(`init: ${Date.now() - t} ms`);
  t = Date.now();
  const res = await eng.transcribeWav(wav, { modelFile: 'fa.tzf', langs: 'fa' });
  const ms = Date.now() - t;
  const sec = decodeWavTo16k(wav).length / 16000;
  console.log(`transcribe: ${ms} ms for ${sec.toFixed(2)} s audio (rtf ${(ms / 1000 / sec).toFixed(2)})`);
  console.log(`lang: ${res.lang}`);
  console.log(`text: ${res.text}`);
  console.log(`ref : ${ref}`);
  console.log(`words: ${res.words.length}, first 3: ${JSON.stringify(res.words.slice(0, 3))}`);

  const { hit, ratio, refWords, hypWords } = wordOverlap(normWords(ref), normWords(res.text));
  console.log(`similarity: ${hit}/${Math.max(refWords, hypWords)} = ${(ratio * 100).toFixed(1)}% word overlap`);
  // second call must reuse the cached model; default langs ('') must behave the same as 'fa'
  t = Date.now();
  const res2 = await eng.transcribeWav(wav, { modelFile: 'fa.tzf' });
  console.log(`cached 2nd run: ${Date.now() - t} ms, same text: ${res2.text === res.text}`);

  assert.ok(res.words.length > 0, 'has words');
  assert.equal(res.text, res.text.trim());
  assert.ok(res.words.every(w => typeof w.text === 'string' && typeof w.start === 'number' && typeof w.end === 'number'), 'word shape');
  assert.ok(res.lang === 'fa', 'lang is fa');
  assert.equal(res2.text, res.text, 'default langs matches explicit fa');
  assert.ok(ratio >= 0.8, `word overlap ${(ratio * 100).toFixed(1)}% < 80%`);
  console.log('PASS');
})().catch(err => {
  console.error('FAIL', (err && err.stack) || err);
  process.exit(1);
});
