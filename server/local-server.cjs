// GoftarNevis — local OpenAI-compatible transcription server (GPL-3.0-or-later)
// Used by T3 Code (and any OpenAI-style client) to dictate through the local TinyASR engine.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const MAX_BODY = 400 * 1024 * 1024;

function loadNodeEngine(vendorDir, modelsDir) {
  const enginePath = path.join(__dirname, '..', 'app', 'engine', 'node-engine.cjs');
  const mod = require(enginePath);
  const eng = mod.createNodeEngine({ vendorDir, modelsDir });
  return { eng, decodeWavTo16k: mod.decodeWavTo16k };
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseMultipart(buffer, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) return null;
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const parts = [];
  let pos = buffer.indexOf(boundary);
  let guard = 0;
  while (pos >= 0 && guard++ < 2000) {
    pos += boundary.length;
    if (buffer.subarray(pos, pos + 2).toString() === '--') break;
    if (buffer[pos] === 13 && buffer[pos + 1] === 10) pos += 2;
    else if (buffer[pos] === 10) pos += 1;
    const headEnd = buffer.indexOf('\r\n\r\n', pos);
    if (headEnd < 0) break;
    const headerText = buffer.subarray(pos, headEnd).toString('utf8');
    const next = buffer.indexOf(boundary, headEnd + 4);
    if (next < 0) break;
    let dataEnd = next;
    if (buffer[dataEnd - 2] === 13 && buffer[dataEnd - 1] === 10) dataEnd -= 2;
    else if (buffer[dataEnd - 1] === 10) dataEnd -= 1;
    const disp = (/content-disposition:[^\r\n]*/i.exec(headerText) || [''])[0];
    const name = (/name="([^"]*)"/i.exec(disp) || [])[1];
    const filename = (/filename="([^"]*)"/i.exec(disp) || [])[1];
    const ct = (/content-type:\s*([^\r\n]+)/i.exec(headerText) || [])[1];
    parts.push({ name, filename, contentType: ct ? ct.trim() : '', data: buffer.subarray(headEnd + 4, dataEnd) });
    pos = next;
  }
  return parts;
}

function toPcm16k(buf, decodeWavTo16k) {
  const isWav = buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WAVE';
  if (isWav) {
    try { return decodeWavTo16k(buf); } catch (err) { if (err && err.message !== 'unsupported-wav') throw err; }
  }
  // m4a/webm/ogg/mp3 and other containers: convert with ffmpeg when available
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ar', '16000', '-ac', '1', '-f', 's16le', 'pipe:1'], {
    input: buf, maxBuffer: 1024 * 1024 * 1024, windowsHide: true,
  });
  if (r.error || r.status !== 0 || !r.stdout || !r.stdout.length) {
    throw Object.assign(new Error('unsupported audio format (send WAV, or install ffmpeg on PATH for m4a/mp3/webm)'), { status: 415 });
  }
  const out = new Float32Array(Math.floor(r.stdout.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = r.stdout.readInt16LE(i * 2) / 32768;
  return out;
}

function createLocalServer(opts) {
  const { port = 47821, host = '127.0.0.1', vendorDir, modelsDir, catalog, getDefaultModel, log = () => {} } = opts;
  let server = null;
  let engine = null;
  let engineError = null;
  let queue = Promise.resolve();
  let listening = false;

  function installedModels() {
    try { return new Set(fs.readdirSync(modelsDir).filter((f) => f.endsWith('.tzf'))); } catch { return new Set(); }
  }

  function pickModel(fields, headers) {
    const installed = installedModels();
    const requested = String(headers['x-goftar-model'] || fields.model || '').trim();
    const catalogModels = catalog.models || [];
    const byFile = catalogModels.find((m) => m.file === requested);
    if (byFile && installed.has(byFile.file)) return byFile;
    const langs = [];
    for (const key of ['languages[]', 'languages', 'language']) {
      const v = fields[key];
      if (!v) continue;
      for (const item of Array.isArray(v) ? v : [v]) {
        const code = String(item).split(',')[0].trim();
        if (code && code !== 'auto') langs.push(code);
      }
    }
    const first = langs[0];
    if (first) {
      const base = first.split('-')[0].toLowerCase();
      const idx = catalog.modelOf ? catalog.modelOf[base] : undefined;
      const mapped = idx !== undefined ? catalogModels[idx] : null;
      if (mapped && installed.has(mapped.file)) return mapped;
      const containing = catalogModels.find((m) => installed.has(m.file) && m.langs.some((l) => l === first || l.split('-')[0].toLowerCase() === base));
      if (containing) return containing;
    }
    const def = getDefaultModel && getDefaultModel();
    const defModel = catalogModels.find((m) => m.file === def && installed.has(m.file));
    if (defModel) return defModel;
    const any = catalogModels.find((m) => installed.has(m.file));
    return any || null;
  }

  function langCodes(model, fields) {
    const raw = [];
    for (const key of ['languages[]', 'languages', 'language']) {
      const v = fields[key];
      if (!v) continue;
      for (const item of Array.isArray(v) ? v : [v]) {
        const code = String(item).split(',')[0].trim();
        if (code && code !== 'auto' && code.toLowerCase() !== 'auto') raw.push(code);
      }
    }
    const modelLangs = model.langs || [];
    const out = [];
    for (const code of raw) {
      const base = code.split('-')[0].toLowerCase();
      const match = modelLangs.find((l) => l === code) || modelLangs.find((l) => l.split('-')[0].toLowerCase() === base);
      if (match && !out.includes(match)) out.push(match);
    }
    if (!out.length) {
      // keep the model's first language first, plus English when the pack carries it (code-switching, as in the upstream demo)
      out.push(modelLangs[0] || 'fa');
      if (modelLangs.includes('en') && !out.includes('en')) out.push('en');
    }
    return out.join(',');
  }

  function json(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store' });
    res.end(text);
  }

  async function ensureEngine() {
    if (engine) return engine;
    if (engineError) throw engineError;
    try {
      const loaded = loadNodeEngine(vendorDir, modelsDir);
      await loaded.eng.init();
      engine = loaded; engine.decodeWavTo16k = loaded.decodeWavTo16k;
      return engine;
    } catch (err) {
      engineError = err;
      throw err;
    }
  }

  async function handleTranscription(req, res, url) {
    const ctype = req.headers['content-type'] || '';
    const body = await readBody(req);
    let fields = {};
    let audio = null;
    let filename = 'audio';
    if (/multipart\/form-data/i.test(ctype)) {
      const parts = parseMultipart(body, ctype);
      if (!parts) return json(res, 400, { error: { message: 'invalid multipart body' } });
      for (const p of parts) {
        if (p.filename !== undefined || p.name === 'file') { audio = p.data; filename = p.filename || 'audio'; }
        else if (p.name) {
          const val = p.data.toString('utf8');
          if (fields[p.name] === undefined) fields[p.name] = val;
          else fields[p.name] = [].concat(fields[p.name], val);
        }
      }
    } else if (/audio\/|application\/octet-stream/i.test(ctype)) {
      audio = body;
      for (const [k, v] of url.searchParams) fields[k] = v;
    } else if (/application\/json/i.test(ctype)) {
      try {
        const parsed = JSON.parse(body.toString('utf8'));
        for (const [k, v] of Object.entries(parsed)) if (k !== 'file' && k !== 'audio') fields[k] = v;
        const b64 = parsed.file || parsed.audio;
        if (typeof b64 === 'string') audio = Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64');
      } catch { return json(res, 400, { error: { message: 'invalid json body' } }); }
    } else {
      return json(res, 415, { error: { message: 'send multipart/form-data with a file field' } });
    }
    if (!audio || !audio.length) return json(res, 400, { error: { message: 'missing file field' } });
    const model = pickModel(fields, req.headers);
    if (!model) return json(res, 400, { error: { message: 'no speech model installed' } });
    const langs = langCodes(model, fields);
    log(`transcribe ${filename} (${audio.length} bytes) model=${model.file} langs=${langs}`);
    const run = async () => {
      const loaded = await ensureEngine();
      const pcm = toPcm16k(audio, loaded.decodeWavTo16k);
      const result = await loaded.eng.transcribeWav(audio, { modelFile: model.file, langs }).catch((err) => {
        // engine accepts WAV only; if it was another container, feed the converted PCM via a WAV wrapper
        return loaded.eng.transcribeWav(encodeWav(pcm), { modelFile: model.file, langs });
      });
      return { result, pcmLen: pcm.length };
    };
    const resultPromise = queue.then(run, run);
    queue = resultPromise.catch(() => {});
    const { result } = await resultPromise;
    const fmt = String(fields.response_format || url.searchParams.get('response_format') || 'json');
    if (fmt === 'text' || fmt === 'srt' || fmt === 'vtt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(result.text || '');
      return;
    }
    json(res, 200, { text: result.text || '', model: model.file, language: result.lang || undefined });
  }

  function encodeWav(pcm) {
    const n = pcm.length;
    const buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(16000, 24);
    buf.writeUInt32LE(32000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-1, Math.min(1, pcm[i])) * 32767, 44 + i * 2);
    return buf;
  }

  const handler = async (req, res) => {
    try {
      const hostHeader = String(req.headers.host || '');
      const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
      if (!allowedHosts.includes(hostHeader)) return json(res, 403, { error: { message: 'forbidden host' } });
      const url = new URL(req.url, `http://${hostHeader}`);
      if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/v1/models')) {
        return json(res, 200, { ok: true, engine: 'tinyasr', object: 'list', data: [...installedModels()].map((f) => ({ id: f, object: 'model' })) });
      }
      if (req.method === 'POST' && (url.pathname === '/v1/audio/transcriptions' || url.pathname === '/transcribe' || url.pathname === '/v1/transcribe')) {
        return await handleTranscription(req, res, url);
      }
      return json(res, 404, { error: { message: 'not found' } });
    } catch (err) {
      const status = (err && err.status) || 500;
      log('error: ' + (err && err.stack || err));
      if (!res.headersSent) json(res, status, { error: { message: String(err && err.message || err) } });
      else try { res.end(); } catch {}
    }
  };

  function start() {
    return new Promise((resolve) => {
      server = http.createServer(handler);
      server.keepAliveTimeout = 65000;
      server.requestTimeout = 0;
      server.headersTimeout = 70000;
      server.once('error', (err) => {
        listening = false;
        resolve({ running: false, port, error: err.code === 'EADDRINUSE' ? `port ${port} in use` : String(err.message || err) });
      });
      server.listen(port, host, () => { listening = true; resolve({ running: true, port }); });
    });
  }

  function stop() {
    if (!server) return Promise.resolve();
    listening = false;
    return new Promise((resolve) => { server.close(() => resolve()); setTimeout(resolve, 800); });
  }

  return { start, stop, status: () => ({ running: listening, port, error: engineError ? String(engineError.message) : undefined }) };
}

module.exports = { createLocalServer, parseMultipart };
