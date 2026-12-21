// Keeps the TinyASR redirect patch applied to T3 Code across T3 Code updates.
// T3 Code updates replace resources\server.asar; this hidden watcher re-applies the 46-byte URL swap.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DIR = __dirname;
const ASAR = process.env.T3_SERVER_ASAR || path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'Programs', 't3code', 'resources', 'server.asar');
const LOG = path.join(DIR, 'watcher.log');
const ONCE = process.env.T3_WATCH_ONCE === '1';
const stdio = process.env.T3_WATCH_STDIO === '1';

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try { fs.appendFileSync(LOG, line); } catch {}
  if (stdio) process.stdout.write(line);
}
function statKey() {
  try { const st = fs.statSync(ASAR, { bigint: true }); return `${st.size}:${st.mtimeNs}:${st.ino}`; } catch { return ''; }
}
function runPatch() {
  const r = spawnSync(process.execPath, [path.join(DIR, 'patch-t3.cjs')], { encoding: 'utf8', timeout: 180000 });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  return { ok: r.status === 0, out, line: out.split('\n').filter(Boolean).pop() || '' };
}
let timer = null; let retries = 0;
function schedule(reason, delay) { if (timer) clearTimeout(timer); timer = setTimeout(() => check(reason), delay); }
function check(reason) {
  timer = null;
  const k1 = statKey();
  if (!k1) { schedule(reason, 1500); return; }
  timer = setTimeout(() => {
    timer = null;
    const k2 = statKey();
    if (k2 !== k1) { schedule(reason, 200); return; }
    // Give the other T3 patch watcher a moment to finish its own in-place patch before we read/write.
    const r = runPatch();
    const k = statKey();
    if (r.ok) {
      lastKey = k; retries = 0;
      if (!/Already patched/.test(r.line)) log(`check ok (${reason}): ${r.line}`);
      return;
    }
    if (retries < 10) { retries++; schedule(reason + ' retry', 900); }
    else { log(`giving up (${reason}): ${r.out.slice(0, 300)}`); retries = 0; lastKey = k; }
  }, 700);
}

log('tinyasr watcher starting for ' + ASAR);
const first = runPatch();
log(`startup: ${first.ok ? 'ok' : 'FAILED'} ${first.line}`);
let lastKey = statKey();
if (ONCE) process.exit(first.ok ? 0 : 1);
try {
  fs.watch(path.dirname(ASAR), (_ev, filename) => {
    if (!filename || /server\.asar/i.test(String(filename))) {
      const k = statKey();
      if (k && k !== lastKey) schedule('file event', 900);
    }
  }).on('error', (e) => log('fs.watch error: ' + e.message));
} catch (e) { log('fs.watch unavailable: ' + e.message); }
setInterval(() => {
  if (timer) return;
  const k = statKey();
  if (k && k !== lastKey) schedule('poll', 500);
}, 2500);
