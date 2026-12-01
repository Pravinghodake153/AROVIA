// Shared HTTP/API handler used by both the standalone Node server (server/index.js)
// and the Vercel serverless entrypoint (api/index.js).

import { createLLM } from './engine/llm.js';
import { createSpeech } from './engine/speech.js';
import { createStore } from './store.js';
import { publicSession, MAX_QUESTIONS } from './engine/dialogue.js';
import { LANGUAGES, DEFAULT_LANGUAGE } from '../shared/constants.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data)
  });
  res.end(data);
}

async function readJson(req, limit = 64 * 1024) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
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

export function createApp(env = process.env) {
  const seedDemoPatients = env.SEED_DEMO_PATIENTS !== '0';
  const llm = createLLM(env);
  const speech = createSpeech(env);
  const store = createStore({ llm, seedDemoPatients });
  const startedAt = Date.now();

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

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean);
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
        speech: {
          stt: speech.sttEnabled ? 'wispr' : 'webspeech',
          tts: speech.ttsEnabled ? 'api' : 'webspeech'
        },
        keyNotSet: !llm.enabled && !speech.sttEnabled && !speech.ttsEnabled
      });
    }

    if (route === 'POST /api/stt') {
      if (!speech.sttEnabled) return json(res, 503, { error: 'Wispr STT key not set', fallback: 'webspeech' });
      const body = await readJson(req, 4 * 1024 * 1024);
      const audioBase64 = text(body.audio, 4 * 1024 * 1024);
      if (!audioBase64) throw new HttpError(400, 'Missing base64 audio');
      const result = await speech.transcribe({ audioBase64, lang: text(body.lang, 20) || DEFAULT_LANGUAGE });
      if (!result) return json(res, 502, { error: 'Wispr STT unavailable', fallback: 'webspeech' });
      return json(res, 200, { ...result, provider: 'wispr' });
    }

    if (route === 'POST /api/tts') {
      if (!speech.ttsEnabled) return json(res, 503, { error: 'TTS key not set', fallback: 'webspeech' });
      const body = await readJson(req);
      const input = text(body.text, 500);
      if (!input) throw new HttpError(400, 'Missing text');
      const result = await speech.synthesize({ text: input, lang: text(body.lang, 20) || DEFAULT_LANGUAGE });
      if (!result) return json(res, 502, { error: 'TTS unavailable', fallback: 'webspeech' });
      res.writeHead(200, {
        'Content-Type': result.contentType,
        'Content-Length': result.buffer.length,
        'Cache-Control': 'no-store'
      });
      return res.end(result.buffer);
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

  return { llm, speech, store, handleApi };
}
