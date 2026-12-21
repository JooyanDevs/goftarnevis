// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine tests — prepares plain (gunzipped) vendor runtime + model files under tests/.tmp.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'app');
const TMP = path.join(ROOT, 'tests', '.tmp');

function gunzipFile(src, dst) {
  if (fs.existsSync(dst) && fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs) return;
  const buf = fs.readFileSync(src);
  const isGz = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  fs.writeFileSync(dst, isGz ? zlib.gunzipSync(buf) : buf);
}

function copyIfMissing(src, dst) {
  if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) return;
  fs.copyFileSync(src, dst);
}

function prepareFixtures() {
  const vendorDir = path.join(TMP, 'vendor');
  const modelsDir = path.join(TMP, 'models');
  fs.mkdirSync(vendorDir, { recursive: true });
  fs.mkdirSync(modelsDir, { recursive: true });

  const srcVendor = path.join(APP, 'vendor');
  for (const f of ['tinyasr.wasm', 'tinyasr-relaxed.wasm', 'tinyasr-mt.wasm', 'tinyasr-mt-relaxed.wasm']) {
    copyIfMissing(path.join(srcVendor, f), path.join(vendorDir, f));
  }
  for (const f of ['silero_vad.onnx', 'tinypar.tpar', 'tinylid.bin']) {
    gunzipFile(path.join(srcVendor, f + '.gz'), path.join(vendorDir, f));
  }
  gunzipFile(path.join(APP, 'assets', 'models', 'fa.tzf.gz'), path.join(modelsDir, 'fa.tzf'));

  return {
    root: ROOT,
    appDir: APP,
    rendererDir: path.join(APP, 'renderer'),
    tmpDir: TMP,
    vendorDir,
    modelsDir,
    fixturePath: path.join(ROOT, 'tests', 'fixtures', 'sample_fa_16k.wav'),
  };
}

module.exports = { ROOT, APP, TMP, prepareFixtures };
