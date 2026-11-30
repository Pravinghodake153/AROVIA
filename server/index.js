// AROVIA server: serves the built React app and a small JSON API.
// Plain Node, no dependencies, no database, no API key needed to start.
//
//   npm start            -> http://localhost:3000        (patient intake)
//   http://localhost:3000/doctor                        (doctor queue)
//
// Every route under /api returns JSON. Unknown routes return 404 JSON so a
// typo is never mistaken for an empty answer.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLLM } from './engine/llm.js';
import { createStore } from './store.js';
import { publicSession } from './engine/dialogue.js';
import { MAX_QUESTIONS } from './engine/dialogue.js';
import { LANGUAGES, DEFAULT_LANGUAGE } from '../shared/constants.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PROJECT_ROOT = resolve(HERE, '..');
const DIST = join(PROJECT_ROOT, 'dist');

// A .env file is optional. With none, the app runs fully offline.
try {
  process.loadEnvFile(join(PROJECT_ROOT, '.env'));
} catch {
  // no .env file: defaults are fine
}

const PORT = Number(process.env.PORT) || 3000;
const SEED_DEMO = process.env.SEED_DEMO_PATIENTS !== '0';
const llm = createLLM(process.env);
const store = createStore({ llm, seedDemoPatients: SEED_DEMO });
const startedAt = Date.now();

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data)
  });
  res.end(data);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  } catch {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
}

const text = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bool = (v) => v === true || v === 'true';

// Wrap a store action so its reply and the public session travel together.
const withReply = ({ session, reply }) => (session ? { ...publicSession(session), reply } : null);
const needSession = async (id, fn) => {
  const result = await fn(id);
  if (!result) throw new HttpError(404, 'Session not found. Please start again.');
  return withReply(result);
};
const needPatient = (item) => {
  if (!item) throw new HttpError(404, 'Patient not found');
  return item;
};

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ["api", ...]
  const method = req.method;
  const route = `${method} ${url.pathname}`;

  if (route === 'GET /api/health') {
    return json(res, 200, {
      ok: true,
      service: 'arovia',
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      engine: llm.enabled ? 'llm+offline' : 'offline',
      sessions: store.sessions.size
    });
  }

  if (route === 'GET /api/config') {
    return json(res, 200, {
      languages: LANGUAGES,
      defaultLanguage: DEFAULT_LANGUAGE,
      maxQuestions: MAX_QUESTIONS,
      engine: { mode: llm.enabled ? 'llm' : 'offline', status: llm.status, model: llm.enabled ? llm.model : null },
      keyNotSet: !llm.enabled
    });
  }

  if (route === 'POST /api/session') {
    const body = await readJson(req);
    const session = store.create(text(body.lang, 20) || DEFAULT_LANGUAGE);
    return json(res, 201, { ...publicSession(session), greeting: session.transcript[0]?.text || '', reply: null });
  }

  if (route === 'POST /api/demo/reset') {
    await readJson(req).catch(() => ({}));
    return json(res, 200, { queue: store.reset() });
  }

  // /api/session/:id/<action>
  if (parts[0] === 'api' && parts[1] === 'session' && parts[2] && parts.length === 4) {
    const id = parts[2];
    if (parts[3] === 'turn' && method === 'POST') {
      const body = await readJson(req);
      return json(res, 200, await needSession(id, (sid) => store.turn(sid, {
        text: text(body.text, 1000),
        kind: ['voice', 'typed', 'chip'].includes(body.kind) ? body.kind : 'typed',
        value: body.value == null ? null : text(String(body.value), 40),
        confidence: num(body.confidence),
        confirmed: bool(body.confirmed)
      })));
    }
    if (parts[3] === 'confirm' && method === 'POST') {
      const body = await readJson(req);
      return json(res, 200, await needSession(id, (sid) => store.confirm(sid, {
        ok: bool(body.ok),
        correction: text(body.correction, 300)
      })));
    }
    if (parts[3] === 'nurse' && method === 'POST') {
      return json(res, 200, await needSession(id, (sid) => store.nurse(sid)));
    }
  }

  // /api/doctor/...
  if (parts[0] === 'api' && parts[1] === 'doctor') {
    if (route === 'GET /api/doctor/queue') {
      return json(res, 200, { queue: store.queue(), metrics: store.metrics() });
    }
    if (parts[2] === 'patient' && parts[3] && parts.length === 4 && method === 'GET') {
      return json(res, 200, needPatient(store.patient(parts[3])));
    }
    if (parts[2] === 'patient' && parts[3] && parts[4] === 'reviewed' && parts.length === 5 && method === 'POST') {
      return json(res, 200, needPatient(store.review(parts[3])));
    }
    if (parts[2] === 'patient' && parts[3] && parts[4] === 'edit' && parts.length === 5 && method === 'POST') {
      const body = await readJson(req);
      const summary = body.summary && typeof body.summary === 'object' ? body.summary : {};
      return json(res, 200, needPatient(store.edit(parts[3], summary)));
    }
  }

  if (route === 'GET /api/metrics') {
    return json(res, 200, store.metrics());
  }

  throw new HttpError(404, `No such API route: ${route}`);
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    pathname = '/';
  }
  const target = resolve(DIST, `.${normalize(pathname)}`);
  const inside = target === DIST || target.startsWith(DIST + sep);
  let file = inside ? target : join(DIST, 'index.html');
  if (!extname(file)) file = join(DIST, 'index.html'); // SPA fallback: /doctor, /token
  let data;
  try {
    data = await readFile(file);
  } catch {
    try {
      data = await readFile(join(DIST, 'index.html'));
      file = join(DIST, 'index.html');
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('AROVIA front-end is not built yet. Run "npm install && npm run build", then restart.');
    }
  }
  const type = TYPES[extname(file)] || 'application/octet-stream';
  const hashed = /[/\\]assets[/\\]/.test(file);
  const isHtml = type.startsWith('text/html');
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : isHtml ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!['GET', 'POST', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Method not allowed');
      return await api(req, res, url);
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Method not allowed');
    return await serveStatic(req, res, url);
  } catch (err) {
    if (err instanceof HttpError) return json(res, err.status, { error: err.message });
    console.error('[arovia] request failed:', err);
    return json(res, 500, { error: 'Something went wrong on our side. Please try again.' });
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.listen(PORT, () => {
  console.log(`AROVIA is running`);
  console.log(`  Patient intake : http://localhost:${PORT}`);
  console.log(`  Doctor queue   : http://localhost:${PORT}/doctor`);
  console.log(`  Language engine: ${llm.enabled ? `LLM (${llm.model}) with offline fallback` : 'offline (no key set, nothing else needed)'}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
process.on('unhandledRejection', (err) => console.error('[arovia] unhandled rejection:', err));
