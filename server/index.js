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
import { createApp, HttpError, json } from './app.js';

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
const { llm, handleApi } = createApp(process.env);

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
  if (!extname(file)) file = join(DIST, 'index.html'); // SPA fallback: /doctor, /documentation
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
      return await handleApi(req, res, url);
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
