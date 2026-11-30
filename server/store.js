// In-memory session store + doctor queue. Everything the app needs runs in
// one Node process with zero dependencies; data resets on restart by design
// (demo build: nothing is persisted to disk, see README "What this is not").

import { randomUUID } from 'node:crypto';
import { LANGUAGES, isLanguage } from '../shared/constants.js';
import { createSession, applyTurn, applyConfirm, callNurse, publicSession, pushLine } from './engine/dialogue.js';
import { buildSummary, sanitizeSummary } from './engine/summary.js';
import { mergeSummary } from './engine/llm.js';
import { seedDemo } from './seed.js';

export function createStore({ llm, seedDemoPatients = true, now = Date.now() } = {}) {
  const sessions = new Map();
  let tokenCounter = 100;
  const nextToken = () => ++tokenCounter;
  const stats = { started: 0, completed: 0, urgent: 0, corrected: 0, voiceTurns: 0, typedTurns: 0, chipTurns: 0, realCompleted: 0 };
  const store = { sessions, nextToken, llm, stats };

  function create(lang) {
    const language = isLanguage(lang) ? lang : 'en-IN';
    const session = createSession({ id: randomUUID(), lang: language, now: Date.now() });
    session.engine = llm?.enabled ? 'llm' : 'offline';
    sessions.set(session.id, session);
    stats.started += 1;
    return session;
  }

  // One LLM call for the final summary, after the intake is final. The
  // offline summary keeps every field it already states, so the LLM can only
  // fill gaps and tighten wording.
  async function polish(session, reply) {
    if (reply.done && session.summary && llm?.enabled) {
      const improved = await llm.summarize(session.data, session.transcript);
      session.summary = mergeSummary(session.summary, improved);
      reply.summary = session.summary;
    }
    return reply;
  }

  async function turn(id, payload) {
    const session = sessions.get(id);
    if (!session) return null;
    const kind = payload?.kind || 'voice';
    if (kind === 'voice') stats.voiceTurns += 1;
    else if (kind === 'chip') stats.chipTurns += 1;
    else stats.typedTurns += 1;
    const external = llm?.enabled ? await llm.extract(payload?.text || '', session.lang, session.pending) : null;
    const reply = applyTurn(session, { ...payload, external }, { nextToken });
    if (reply.done && session.status === 'waiting') {
      stats.completed += 1;
      if (!session.demo) stats.realCompleted += 1;
    }
    if (reply.done && session.status === 'urgent') stats.urgent += 1;
    await polish(session, reply);
    return { session, reply };
  }

  async function confirm(id, payload) {
    const session = sessions.get(id);
    if (!session) return null;
    const reply = applyConfirm(session, { ok: Boolean(payload?.ok), correction: payload?.correction || null }, { nextToken });
    if (reply.done && session.status === 'waiting') {
      stats.completed += 1;
      if (!session.demo) stats.realCompleted += 1;
    }
    if (session.data.corrections > 0 && reply.phase === 'confirm') stats.corrected += 1;
    await polish(session, reply);
    return { session, reply };
  }

  async function nurse(id) {
    const session = sessions.get(id);
    if (!session) return null;
    const reply = callNurse(session, { nextToken });
    stats.urgent += 1;
    await polish(session, reply);
    return { session, reply };
  }

  // Doctor's queue: urgent first, then "assist" (summary with gaps), then
  // routine; oldest finished first inside each group.
  function queue() {
    const rank = { urgent: 0, assist: 1, routine: 2 };
    return [...sessions.values()]
      .filter((s) => s.status === 'waiting' || s.status === 'urgent' || s.status === 'reviewed')
      .sort((x, y) => (rank[x.priority] - rank[y.priority]) || (x.finishedAt || 0) - (y.finishedAt || 0))
      .map(queueItem);
  }

  function queueItem(s) {
    return {
      id: s.id,
      token: s.token,
      status: s.status,
      priority: s.priority,
      demo: Boolean(s.demo),
      language: s.lang,
      chiefComplaint: s.summary?.chiefComplaint,
      severity: s.summary?.severity,
      redFlags: s.data.redFlags.map((r) => r.label),
      urgent: s.status === 'urgent' || s.priority === 'urgent',
      createdAt: s.createdAt,
      finishedAt: s.finishedAt,
      waitingSeconds: Math.max(0, Math.round(((s.reviewedAt || Date.now()) - (s.finishedAt || s.createdAt)) / 1000)),
      intakeSeconds: Math.max(0, Math.round(((s.finishedAt || Date.now()) - s.createdAt) / 1000)),
      questionCount: s.questionCount,
      corrections: s.data.corrections
    };
  }

  function patient(id) {
    const s = sessions.get(id);
    if (!s) return null;
    return {
      ...queueItem(s),
      summary: s.summary,
      edited: Boolean(s.edited),
      reviewedAt: s.reviewedAt || null,
      transcript: s.transcript,
      redFlagDetail: s.data.redFlags,
      engine: s.engine,
      nurseCalled: Boolean(s.flags.nurseCalled)
    };
  }

  function review(id) {
    const s = sessions.get(id);
    if (!s) return null;
    if (s.status !== 'reviewed') {
      s.status = 'reviewed';
      s.reviewedAt = Date.now();
      if (s.priority === 'urgent') s.priority = 'assist';
      pushLine(s, 'system', 'Marked reviewed by the doctor');
    }
    return patient(s.id);
  }

  function edit(id, summaryInput) {
    const s = sessions.get(id);
    if (!s) return null;
    const clean = sanitizeSummary(summaryInput);
    s.summary = { ...s.summary, ...clean };
    s.edited = true;
    s.editedAt = Date.now();
    if (s.status !== 'reviewed') {
      s.status = 'reviewed';
      s.reviewedAt = s.editedAt;
    }
    return patient(s.id);
  }

  function metrics() {
    const real = [...sessions.values()].filter((s) => !s.demo && s.summary);
    const done = real.filter((s) => s.status !== 'active');
    const field = (key) => done.filter((s) => s.summary && s.summary[key] !== 'not stated').length;
    const confirmed = done.filter((s) => s.confirmedAt).length;
    return {
      ...stats,
      liveSessions: [...sessions.values()].filter((s) => s.status === 'active').length,
      queueLength: queue().filter((s) => s.status !== 'reviewed').length,
      intakesShown: done.length,
      allergiesCaptured: done.length ? Math.round((field('allergies') / done.length) * 100) : null,
      medicinesCaptured: done.length ? Math.round((field('currentMedicines') / done.length) * 100) : null,
      redFlagsCaptured: done.length ? Math.round((field('redFlags') / done.length) * 100) : null,
      confirmedByReadBack: done.length ? Math.round((confirmed / done.length) * 100) : null,
      voiceShare: done.length && stats.voiceTurns + stats.typedTurns + stats.chipTurns
        ? Math.round((stats.voiceTurns / (stats.voiceTurns + stats.typedTurns + stats.chipTurns)) * 100)
        : null,
      engine: llm?.enabled ? 'llm' : 'offline'
    };
  }

  function reset() {
    sessions.clear();
    tokenCounter = 100;
    for (const k of Object.keys(stats)) stats[k] = 0;
    if (seedDemoPatients) seedDemo(store, { now });
    return queue();
  }

  store.create = create;
  store.turn = turn;
  store.confirm = confirm;
  store.nurse = nurse;
  store.queue = queue;
  store.patient = patient;
  store.review = review;
  store.edit = edit;
  store.metrics = metrics;
  store.reset = reset;
  store.languages = LANGUAGES;

  if (seedDemoPatients) seedDemo(store, { now });
  return store;
}
