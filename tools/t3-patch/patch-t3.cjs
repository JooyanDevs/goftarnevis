// Redirect T3 Code's OpenAI cloud transcription URL to GoftarNevis's local TinyASR server.
// Same byte length, in-place edit of resources/server.asar (no asar repack), same technique as the earlier T3 patch tool.
// Usage: node patch-t3.cjs [--check]
'use strict';
const fs = require('fs');
const path = require('path');

const ASAR = process.env.T3_SERVER_ASAR || path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'Programs', 't3code', 'resources', 'server.asar');
const ORIGINAL = 'https://api.openai.com/v1/audio/transcriptions';
const LOCAL = 'http://127.0.0.1:47821/v1/audio/transcriptions';
const checkOnly = process.argv.includes('--check');

if (ORIGINAL.length !== LOCAL.length) { console.error('length mismatch', ORIGINAL.length, LOCAL.length); process.exit(2); }

function countOccurrences(s, sub) { let n = 0, p = -1; while ((p = s.indexOf(sub, p + 1)) >= 0) n++; return n; }

if (!fs.existsSync(ASAR)) { console.error('server.asar not found: ' + ASAR); process.exit(1); }
const buf = fs.readFileSync(ASAR);
const s = buf.toString('latin1');
const localCount = countOccurrences(s, LOCAL);
const origCount = countOccurrences(s, ORIGINAL);

if (checkOnly) {
  console.log(localCount === 1 ? 'patched' : origCount === 1 ? 'not-patched' : 'unknown-layout');
  process.exit(localCount === 1 ? 0 : 3);
}
if (localCount === 1 && origCount === 0) { console.log('Already patched: ' + ASAR); process.exit(0); }
if (localCount === 0 && origCount !== 1) {
  console.error(`unexpected catalog layout: original=${origCount} local=${localCount}; T3 Code bundle changed, update patch-t3.cjs`);
  process.exit(1);
}
if (localCount >= 1 && origCount >= 1) { console.log('Mixed state (already contains local URL and original); leaving file untouched'); process.exit(0); }

const idx = s.indexOf(ORIGINAL);
const patched = Buffer.from(s.slice(0, idx) + LOCAL + s.slice(idx + ORIGINAL.length), 'latin1');
if (patched.length !== buf.length) { console.error('internal error: size changed'); process.exit(1); }
// sanity: verify the replacement landed inside the speech URL table (`QJ={openai:{url:`...`) and only once
if (patched.toString('latin1').indexOf('openai:{url:`' + LOCAL + '`') < 0) { console.error('verification failed: replacement not in QJ.openai.url'); process.exit(1); }
fs.writeFileSync(ASAR, patched);
const after = fs.readFileSync(ASAR).toString('latin1');
if (countOccurrences(after, LOCAL) !== 1) { console.error('verification failed after write'); process.exit(1); }
console.log(`Patched ${ASAR}: OpenAI cloud transcription -> ${LOCAL} (${LOCAL.length} bytes, offset ${idx})`);
