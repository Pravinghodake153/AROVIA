// End-to-end check against a real running server: no .env file, no API key,
// no microphone. Simulates exactly what a reviewer or the autonomous agent
// does: open the app, tap through an intake, check the doctor queue.
//
//   node scripts/smoke.mjs        (after "npm run build")

import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.SMOKE_PORT) || 3987;
const BASE = `http://127.0.0.1:${PORT}`;

// Deliberately minimal environment: no LLM_API_KEY, no .env values inherited.
const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), SEED_DEMO_PATIENTS: '1' };
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`ok    ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers };
}

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 125));
  }
  return false;
}

async function main() {
  check('server starts and /api/health answers', await waitForHealth(), log);

  // ── the app itself ───────────────────────────────────────────────────────
  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  check('GET / shows the built app (not a default server page)', home.status === 200 && html.includes('<div id="root">') && /AROVIA/.test(html));
  const doctor = await fetch(`${BASE}/doctor`);
  check('GET /doctor serves the app (SPA fallback)', doctor.status === 200 && (await doctor.text()).includes('<div id="root">'));
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/);
  if (asset) {
    const js = await fetch(BASE + asset[1]);
    check('hashed JS asset is served with a JS content type', js.status === 200 && /javascript/.test(js.headers.get('content-type')));
  } else {
    check('hashed JS asset is served with a JS content type', false, 'no script tag found in index.html');
  }
  const traversal = await fetch(`${BASE}/..%2F..%2Fpackage.json`);
  check('path traversal outside dist/ is not served', !(traversal.status === 200 && (await traversal.text()).includes('"name": "arovia"')));

  // ── config: works with no key ────────────────────────────────────────────
  const health = await api('GET', '/api/health');
  check('health: ok, offline engine (no key set)', health.json?.ok === true && health.json.engine === 'offline');
  const config = await api('GET', '/api/config');
  check('config: five languages, keyNotSet true, max 8 questions', config.json?.languages?.length === 5 && config.json.keyNotSet === true && config.json.maxQuestions === 8);

  // ── demo data ────────────────────────────────────────────────────────────
  let queue = (await api('GET', '/api/doctor/queue')).json;
  check('doctor queue shows the three demo patients, urgent first', queue.queue.length === 3 && queue.queue[0].priority === 'urgent' && queue.queue.every((p) => p.demo));

  // ── a full intake by voice transcript, then the correction path ──────────
  const created = await api('POST', '/api/session', { lang: 'hi-IN' });
  const id = created.json?.id;
  check('session created (201) with spoken greeting', created.status === 201 && id && /बुखार|AROVIA|नमस्ते/.test(created.json.greeting));
  const turns = ['मुझे बुखार है दो दिन से', 'बहुत तेज़ है', 'नहीं', 'हाँ', 'नहीं, किसी चीज़ से एलर्जी नहीं है', 'डोलो 650 लेता हूँ', 'नहीं'];
  let last = null;
  for (const text of turns) {
    last = await api('POST', `/api/session/${id}/turn`, { text, kind: 'voice', confidence: 0.92 });
  }
  check('seven turns reach the confirm step (max 8 questions)', last.json?.reply?.phase === 'confirm' && last.json?.questionCount <= 8, JSON.stringify(last.json?.reply?.phase));
  queue = (await api('GET', '/api/doctor/queue')).json;
  check('not in the doctor queue until the patient confirms', queue.queue.length === 3);
  const no = await api('POST', `/api/session/${id}/confirm`, { ok: false });
  check('"No, change something" asks what to change', no.json?.reply?.phase === 'correction');
  const fixed = await api('POST', `/api/session/${id}/turn`, { text: 'तीन दिन से, दो नहीं', kind: 'voice' });
  check('correction is applied and read back', fixed.json?.reply?.phase === 'confirm' && fixed.json?.summary?.duration === '3 days', JSON.stringify(fixed.json?.summary?.duration));
  const yes = await api('POST', `/api/session/${id}/confirm`, { ok: true });
  check('confirmation finishes with a token', yes.json?.reply?.phase === 'done' && yes.json?.reply?.token >= 101 && yes.json?.status === 'waiting');
  queue = (await api('GET', '/api/doctor/queue')).json;
  const mine = queue.queue.find((p) => p.id === id);
  check('REGRESSION CHECK: the new intake is now in the doctor queue', Boolean(mine) && mine.token === yes.json.reply.token && mine.corrections === 1);
  const patient = await api('GET', `/api/doctor/patient/${id}`);
  check('patient summary has the nine headings and corrected duration', patient.json && Object.keys(patient.json.summary).length === 9 && patient.json.summary.duration === '3 days');
  check('summary keeps the patient\'s own words', /बुखार/.test(patient.json?.summary?.patientOwnWords || ''));
  const reviewed = await api('POST', `/api/doctor/patient/${id}/reviewed`);
  check('Reviewed marks the patient', reviewed.json?.status === 'reviewed');
  const edited = await api('POST', `/api/doctor/patient/${id}/edit`, { summary: { allergies: 'Penicillin (edited by doctor)' } });
  check('Edit changes a summary field', edited.json?.edited === true && edited.json.summary.allergies === 'Penicillin (edited by doctor)');

  // ── a chips-only intake (no microphone) ──────────────────────────────────
  const chipSession = (await api('POST', '/api/session', { lang: 'en-IN' })).json;
  const press = (value) => api('POST', `/api/session/${chipSession.id}/turn`, { text: '', kind: 'chip', value });
  let r = await press('fever');
  check('opening chip "fever" starts the questions', r.json?.reply?.phase === 'question' && r.json?.reply?.chips?.length > 0);
  for (const v of ['2:day', 'mild', 'no', 'no', 'no', 'no', 'no']) r = await press(v);
  check('chip answers reach confirm with two big buttons', r.json?.reply?.phase === 'confirm' && r.json?.reply?.chips?.map((c) => c.value).join(',') === 'yes,no');
  r = await api('POST', `/api/session/${chipSession.id}/confirm`, { ok: true });
  check('chip-only intake finishes', r.json?.reply?.phase === 'done' && r.json?.summary?.duration === '2 days' && r.json?.summary?.severity === 'Mild');

  // ── urgent path and typed fallback ───────────────────────────────────────
  const urgent = (await api('POST', '/api/session', { lang: 'ta-IN' })).json;
  const u = await api('POST', `/api/session/${urgent.id}/turn`, { text: 'எனக்கு நெஞ்சில் வலி இருக்கு', kind: 'voice', confidence: 0.5 });
  check('red flag ends the intake at once as URGENT even with low confidence', u.json?.reply?.phase === 'urgent' && u.json?.reply?.done === true && /URGENT/.test(u.json?.summary?.redFlags));
  const typed = (await api('POST', '/api/session', { lang: 'kn-IN' })).json;
  const low = await api('POST', `/api/session/${typed.id}/turn`, { text: 'ನನಗೆ ತಲೆ ನೋವು', kind: 'voice', confidence: 0.4 });
  check('low-confidence speech is read back first ("Did you say…?")', low.json?.reply?.phase === 'verify' && low.json?.reply?.heard === 'ನನಗೆ ತಲೆ ನೋವು');
  const okHeard = await api('POST', `/api/session/${typed.id}/turn`, { text: '', kind: 'chip', value: 'yes' });
  check('"Yes" on the read-back accepts the transcript', okHeard.json?.reply?.phase === 'question' && okHeard.json?.data?.chief?.id === 'headache');
  const silence = await api('POST', `/api/session/${typed.id}/turn`, { text: '', kind: 'voice' });
  check('silence gets a gentle prompt', silence.json?.reply?.phase === 'question' && silence.json?.reply?.speak?.length > 0);
  const typedIn = await api('POST', `/api/session/${typed.id}/turn`, { text: 'ಎರಡು ದಿನದಿಂದ', kind: 'typed' });
  check('typed answer is accepted when speech is unavailable', typedIn.json?.data?.duration?.n === 2);
  const nurse = await api('POST', `/api/session/${typed.id}/nurse`);
  check('"Call the nurse" ends the intake as urgent', nurse.json?.reply?.phase === 'urgent' && nurse.json?.status === 'urgent');

  // ── metrics, errors, reset ───────────────────────────────────────────────
  const metrics = await api('GET', '/api/metrics');
  check('metrics count real intakes only (not demo)', metrics.json?.completed === 2 && metrics.json?.urgent === 2 && metrics.json?.intakesShown === 4, JSON.stringify(metrics.json));
  const bad = await fetch(`${BASE}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
  check('invalid JSON -> 400 with a JSON error', bad.status === 400 && (await bad.json()).error);
  const missing = await api('GET', '/api/nope');
  check('unknown API route -> 404 JSON', missing.status === 404 && missing.json?.error);
  const gone = await api('POST', '/api/session/does-not-exist/turn', { text: 'x' });
  check('unknown session -> 404 JSON', gone.status === 404);
  const reset = await api('POST', '/api/demo/reset');
  check('demo reset restores the three seeded patients', reset.json?.queue?.length === 3);

  console.log(`\nsmoke: ${passed} passed, ${failed} failed`);
  if (failed) console.log('\nserver log:\n' + log);
}

try {
  await main();
} catch (err) {
  failed += 1;
  console.error('smoke crashed:', err, '\nserver log:\n' + log);
} finally {
  server.kill('SIGTERM');
}
process.exit(failed ? 1 : 0);
