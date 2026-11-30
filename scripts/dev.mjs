// Development: API server on :3000 plus the Vite dev server on :5173 with
// hot reload. /api calls from the dev server are proxied to :3000.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const env = { ...process.env, PORT: process.env.PORT || '3000' };

const api = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: 'inherit' });
const vite = spawn(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), '--host'], { cwd: ROOT, env, stdio: 'inherit' });

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM');
  vite.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
api.on('exit', (code) => stop(code || 0));
vite.on('exit', (code) => stop(code || 0));
