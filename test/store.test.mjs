// Store + doctor queue tests. The first two are regression tests for the two
// defects found in the earlier prototype: a finished intake that never reached
// the doctor queue, and a correction that was not applied to the summary.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../server/store.js';
import { SUMMARY_FIELDS } from '../shared/constants.js';

const feverAnswers = ['बहुत तेज़ है', 'नहीं', 'हाँ', 'नहीं, किसी चीज़ से एलर्जी नहीं है', 'डोलो 650 लेता हूँ', 'नहीं'];

async function completeFeverIntake(store, lang = 'hi-IN') {
  const s = store.create(lang);
  await store.turn(s.id, { text: lang === 'en-IN' ? 'I have fever since two days' : 'मुझे बुखार है दो दिन से', kind: 'voice' });
  for (const answer of feverAnswers) {
    const r = await store.turn(s.id, { text: answer, kind: 'voice' });
    if (r.reply.phase === 'confirm') break;
  }
  return s.id;
}

test('three demo patients are seeded, urgent first, all flagged demo', () => {
  const store = createStore({ seedDemoPatients: true });
  const q = store.queue();
  assert.equal(q.length, 3);
  assert.equal(q[0].priority, 'urgent');
  assert.equal(q[0].urgent, true);
  assert.equal(q[0].status, 'urgent');
  assert.equal(q[0].language, 'ta-IN');
  assert.deepEqual(q[0].redFlags, ['Chest pain', 'Breathlessness']);
  assert.match(q[0].chiefComplaint, /Chest pain/);
  assert.ok(q.every((p) => p.demo === true), 'demo patients are labelled');
  assert.deepEqual(q.slice(1).map((p) => p.priority), ['routine', 'routine']);
  assert.ok(q[1].finishedAt <= q[2].finishedAt, 'oldest first inside a group');
  assert.equal(store.metrics().intakesShown, 0, 'demo patients never count in the metrics');
});

test('no demo patients when seeding is switched off', () => {
  const store = createStore({ seedDemoPatients: false });
  assert.equal(store.queue().length, 0);
});

test('REGRESSION: a newly completed intake enters the doctor queue', async () => {
  const store = createStore({ seedDemoPatients: false });
  const s = store.create('hi-IN');
  assert.equal(store.queue().length, 0, 'an active intake is not in the queue yet');
  await store.turn(s.id, { text: 'मुझे बुखार है दो दिन से', kind: 'voice' });
  for (const answer of feverAnswers) {
    const r = await store.turn(s.id, { text: answer, kind: 'voice' });
    assert.notEqual(r.reply.phase, 'done', 'not finished before the patient confirms');
  }
  assert.equal(store.queue().length, 0, 'confirm pending: still not in the queue');
  const r = await store.confirm(s.id, { ok: true });
  assert.equal(r.reply.phase, 'done');
  assert.equal(r.reply.token, 101);
  assert.equal(r.reply.done, true);
  const q = store.queue();
  assert.equal(q.length, 1, 'the finished intake is now in the queue');
  assert.equal(q[0].token, 101);
  assert.equal(q[0].status, 'waiting');
  assert.equal(q[0].priority, 'routine');
  assert.equal(q[0].demo, false);
  assert.equal(q[0].chiefComplaint, 'Fever');
  assert.equal(q[0].questionCount, 6);
  assert.equal(q[0].language, 'hi-IN');
  assert.ok(q[0].intakeSeconds >= 0 && q[0].waitingSeconds >= 0);

  const p = store.patient(s.id);
  assert.equal(Object.keys(p.summary).length, SUMMARY_FIELDS.length);
  assert.equal(p.summary.duration, '2 days');
  assert.equal(p.summary.severity, 'Severe');
  assert.equal(p.engine, 'offline');
  assert.ok(p.transcript.length >= 8, 'the doctor can read what was said');
  assert.equal(p.nurseCalled, false);
});

test('REGRESSION: a correction is applied to the summary the doctor sees', async () => {
  const store = createStore({ seedDemoPatients: false });
  const s = store.create('hi-IN');
  await store.turn(s.id, { text: 'मुझे बुखार है दो दिन से', kind: 'voice' });
  for (const answer of feverAnswers) await store.turn(s.id, { text: answer, kind: 'voice' });
  let r = await store.confirm(s.id, { ok: false });
  assert.equal(r.reply.phase, 'correction');
  r = await store.turn(s.id, { text: 'तीन दिन से, दो नहीं', kind: 'voice' });
  assert.equal(r.reply.phase, 'confirm', 'the summary is read back again');
  assert.equal(r.session.summary.duration, '3 days', 'summary updated before the final confirmation');
  assert.ok(r.reply.lines.some((l) => l.includes('3')));
  r = await store.confirm(s.id, { ok: true });
  assert.equal(r.reply.phase, 'done');
  assert.equal(r.reply.summary.duration, '3 days');
  assert.equal(store.patient(s.id).summary.duration, '3 days');
  assert.equal(store.queue()[0].corrections, 1);
  assert.match(store.patient(s.id).summary.patientOwnWords, /तीन दिन से/);

  // the correction can also be typed straight into the confirm "No" path
  const s2 = store.create('hi-IN');
  await store.turn(s2.id, { text: 'मुझे बुखार है दो दिन से', kind: 'voice' });
  for (const answer of feverAnswers) await store.turn(s2.id, { text: answer, kind: 'voice' });
  r = await store.confirm(s2.id, { ok: false, correction: 'खांसी भी है' });
  assert.equal(r.reply.phase, 'confirm');
  assert.equal(r.session.summary.associatedSymptoms, 'Body pain; Cough');
});

test('queue order is urgent, then assist, then routine; reviewed stay visible', async () => {
  const store = createStore({ seedDemoPatients: false });
  const routine = await completeFeverIntake(store);
  await store.confirm(routine, { ok: true });
  const gappy = store.create('en-IN');
  await store.turn(gappy, { text: 'I have fever', kind: 'typed' });
  for (const a of ['no idea', 'not sure', 'no', 'no', 'not sure', 'pata nahi', 'no idea']) await store.turn(gappy.id, { text: a, kind: 'typed' });
  await store.confirm(gappy.id, { ok: true });
  const urgent = store.create('hi-IN');
  await store.turn(urgent.id, { text: 'सीने में दर्द है', kind: 'voice' });
  assert.deepEqual(store.queue().map((p) => p.priority), ['urgent', 'assist', 'routine']);
  assert.deepEqual(store.queue().map((p) => p.token), [103, 102, 101]);
  assert.equal(store.metrics().urgent, 1);

  store.review(urgent.id);
  assert.equal(store.queue().find((p) => p.id === urgent.id).status, 'reviewed');
  assert.equal(store.metrics().queueLength, 2, 'reviewed patients leave the waiting count');
});

test('doctor can mark reviewed and edit any summary field', async () => {
  const store = createStore({ seedDemoPatients: false });
  const id = await completeFeverIntake(store);
  await store.confirm(id, { ok: true });
  const p = store.review(id);
  assert.equal(p.status, 'reviewed');
  assert.ok(p.reviewedAt);
  const e = store.edit(id, { allergies: '  Penicillin  ', duration: '', newField: 'x' });
  assert.equal(e.edited, true);
  assert.equal(e.summary.allergies, 'Penicillin');
  assert.equal(e.summary.duration, 'not stated');
  assert.equal('newField' in e.summary, false);
  assert.equal(store.patient('nope'), null);
  assert.equal(await store.turn('nope', { text: 'x' }), null);
});

test('metrics ignore demo patients and reset reseeds the demo queue', async () => {
  const store = createStore({ seedDemoPatients: true });
  const id = await completeFeverIntake(store);
  await store.confirm(id, { ok: true });
  const m = store.metrics();
  assert.equal(m.started, 1);
  assert.equal(m.completed, 1);
  assert.equal(m.realCompleted, 1);
  assert.equal(m.intakesShown, 1);
  assert.equal(m.voiceShare, 100);
  assert.equal(m.allergiesCaptured, 100);
  assert.equal(m.medicinesCaptured, 100);
  assert.equal(m.confirmedByReadBack, 100);
  assert.equal(m.engine, 'offline');
  assert.equal(m.queueLength, 4, 'three demo + one real');
  const q = store.reset();
  assert.equal(q.length, 3);
  assert.ok(q.every((p) => p.demo));
  const after = store.metrics();
  assert.equal(after.started, 0);
  assert.equal(after.intakesShown, 0);
  assert.equal(after.voiceShare, null);
});
