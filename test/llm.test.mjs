// Optional LLM path, tested against a local mock of an OpenAI-compatible
// /chat/completions endpoint. No network, no real key.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createLLM, mergeSummary } from '../server/engine/llm.js';
import { analyze } from '../server/engine/extract.js';
import { mergeExternal, createSession, applyTurn } from '../server/engine/dialogue.js';
import { createStore } from '../server/store.js';

async function mockEndpoint(handler) {
  const calls = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const call = { url: req.url, method: req.method, auth: req.headers.authorization, body: body ? JSON.parse(body) : null };
      calls.push(call);
      handler(call, req, res);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    calls,
    url: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

const reply = (res, content, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
};

test('no key: the LLM path is off and every call returns null', async () => {
  const llm = createLLM({});
  assert.equal(llm.enabled, false);
  assert.equal(llm.status, 'offline');
  assert.equal(await llm.extract('bukhaar hai', 'hi-IN', 'opening'), null);
  assert.equal(await llm.summarize({}, []), null);
});

test('one chat request per turn, JSON parsed even inside a code fence', async () => {
  const mock = await mockEndpoint((call, req, res) =>
    reply(res, '```json\n{"complaints":[{"id":"fever","label":"Fever","raw":"bukhaar"}],"duration":{"n":2,"unit":"day"}}\n```')
  );
  try {
    const llm = createLLM({ LLM_API_KEY: 'test-key', LLM_BASE_URL: mock.url, LLM_MODEL: 'test-model' });
    assert.equal(llm.enabled, true);
    const out = await llm.extract('bukhaar hai since two days', 'hi-IN', 'opening');
    assert.equal(out.complaints[0].id, 'fever');
    assert.equal(out.duration.n, 2);
    assert.equal(mock.calls.length, 1, 'one call per turn');
    const call = mock.calls[0];
    assert.equal(call.method, 'POST');
    assert.equal(call.url, '/v1/chat/completions');
    assert.equal(call.auth, 'Bearer test-key');
    assert.equal(call.body.model, 'test-model');
    assert.equal(call.body.temperature, 0);
    assert.equal(call.body.response_format.type, 'json_object');
    assert.equal(call.body.messages.length, 2);
    assert.match(call.body.messages[0].content, /NEVER diagnose/);
    assert.match(call.body.messages[1].content, /bukhaar hai since two days/);
  } finally {
    await mock.close();
  }
});

test('server errors, invalid JSON and timeouts all fall back to null', async () => {
  const broken = await mockEndpoint((call, req, res) => reply(res, 'sorry, not json', 500));
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: broken.url });
    assert.equal(await llm.extract('fever', 'en-IN', 'opening'), null);
    assert.equal(await llm.summarize({}, []), null);
  } finally {
    await broken.close();
  }
  const garbage = await mockEndpoint((call, req, res) => reply(res, 'I think the patient has fever.'));
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: garbage.url });
    assert.equal(await llm.extract('fever', 'en-IN', 'opening'), null);
  } finally {
    await garbage.close();
  }
  const slow = await mockEndpoint((call, req, res) => setTimeout(() => reply(res, '{"severity":"mild"}'), 400));
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: slow.url }, { timeoutMs: 60 });
    const started = Date.now();
    assert.equal(await llm.extract('fever', 'en-IN', 'severity'), null);
    assert.ok(Date.now() - started < 350, 'the request is aborted at the timeout');
  } finally {
    await slow.close();
  }
});

test('a 400 on response_format is retried once without it', async () => {
  const mock = await mockEndpoint((call, req, res) => (call.body.response_format ? reply(res, 'not supported', 400) : reply(res, '{"yesNo":"yes"}')));
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: mock.url });
    assert.deepEqual(await llm.extract('haan', 'hi-IN', 'cough'), { yesNo: 'yes' });
    assert.equal(mock.calls.length, 2);
    assert.equal(mock.calls[1].body.response_format, undefined);
  } finally {
    await mock.close();
  }
});

test('LLM extraction fills gaps but never overrides what the offline engine heard', () => {
  const offline = analyze('मुझे बुखार है दो दिन से');
  const ext = {
    complaints: [{ id: 'cough', label: 'Cough' }],
    duration: { n: 5, unit: 'week' },
    severity: 'severe',
    allergies: { status: 'none' },
    redFlags: ['bleeding'],
    yesNo: 'no',
    request: 'medicine'
  };
  const merged = mergeExternal(analyze('मुझे बुखार है दो दिन से'), ext);
  assert.equal(merged.duration.n, 2, 'offline duration wins');
  assert.equal(merged.allergies, null, 'an LLM "none" is never accepted: negatives come from the offline engine or a button');
  const filled = mergeExternal(analyze('मुझे बुखार है'), { allergies: { status: 'yes', text: 'penicillin' }, medicines: { status: 'none', items: [] } });
  assert.deepEqual(filled.allergies, { status: 'yes', text: 'penicillin' }, 'something the patient said can be added');
  assert.equal(filled.medicines, null);
  assert.deepEqual(merged.complaints.map((c) => c.id), ['fever', 'cough'], 'an extra complaint the LLM heard is added');
  assert.deepEqual(merged.redFlags.map((r) => r.id), ['bleeding'], 'red flags are the union');
  assert.equal(offline.duration.n, 2);
});

test('an unknown complaint from the LLM is kept with its English label', () => {
  const merged = mergeExternal(analyze('mere haath mein sunn ho raha hai'), { complaints: [{ id: 'other', label: 'Numbness in hand' }] });
  assert.equal(merged.complaints[0].id, 'other');
  assert.equal(merged.complaints[0].label, 'Numbness in hand');
});

test('a red flag found only by the LLM still ends the interview as urgent', () => {
  const s = createSession({ id: 'x', lang: 'en-IN', now: Date.now() });
  const ext = { redFlags: ['unconscious'] };
  const r = applyTurn(s, { text: 'my grandfather will not wake up', kind: 'voice', external: ext }, { nextToken: () => 7 });
  assert.equal(r.phase, 'urgent');
  assert.match(s.summary.redFlags, /Unconscious/);
});

test('with a key the store makes one call per turn plus one for the summary', async () => {
  const mock = await mockEndpoint((call, req, res) => {
    const system = call.body.messages[0].content;
    if (/handoff summary/i.test(system)) {
      reply(res, JSON.stringify({ duration: '2 days', patientOwnWords: 'fever for two days', allergies: 'None' }));
    } else {
      reply(res, '{}');
    }
  });
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: mock.url });
    const store = createStore({ llm, seedDemoPatients: false });
    const s = store.create('en-IN');
    const turns = [['I have fever', 'opening'], ['two days', 'duration'], ['mild', 'severity'], ['no', 'cough'], ['no', 'bodyPain'], ['no', 'allergies'], ['no', 'medicines'], ['no', 'illness']];
    for (const [text] of turns) await store.turn(s.id, { text, kind: 'typed' });
    assert.equal(mock.calls.length, turns.length, 'exactly one call per turn');
    const r = await store.confirm(s.id, { ok: true });
    assert.equal(mock.calls.length, turns.length + 1, 'plus one for the summary');
    assert.equal(r.session.engine, 'llm');
    assert.equal(r.session.summary.duration, '2 days');
    assert.equal(r.session.summary.allergies, 'None', 'offline safety field kept');
  } finally {
    await mock.close();
  }
});

test('LLM failure leaves the store fully working offline', async () => {
  const mock = await mockEndpoint((call, req, res) => reply(res, 'down', 503));
  try {
    const llm = createLLM({ LLM_API_KEY: 'k', LLM_BASE_URL: mock.url });
    const store = createStore({ llm, seedDemoPatients: false });
    const s = store.create('en-IN');
    await store.turn(s.id, { text: 'I have fever since two days', kind: 'typed' });
    for (const a of ['mild', 'no', 'no', 'no', 'no', 'no']) await store.turn(s.id, { text: a, kind: 'typed' });
    const r = await store.confirm(s.id, { ok: true });
    assert.equal(r.reply.phase, 'done');
    assert.equal(r.session.summary.chiefComplaint, 'Fever');
    assert.equal(store.metrics().engine, 'llm');
  } finally {
    await mock.close();
  }
});

test('mergeSummary keeps every offline value the doctor must be able to trust', () => {
  const offline = { chiefComplaint: 'Fever', duration: 'not stated', severity: 'Mild', associatedSymptoms: 'Cough', allergies: 'Penicillin', currentMedicines: 'None', otherIllnesses: 'not stated', redFlags: 'None reported', patientOwnWords: 'fever' };
  const out = mergeSummary(offline, { duration: '3 days', chiefComplaint: 'Dengue fever', severity: 'Severe', associatedSymptoms: 'none', allergies: 'none', currentMedicines: 'Aspirin', otherIllnesses: 'none', redFlags: 'none', patientOwnWords: 'fever since three days' });
  assert.equal(out.duration, '3 days');
  assert.equal(out.otherIllnesses, 'not stated', 'safety fields are never filled from the LLM');
  assert.equal(out.chiefComplaint, 'Fever');
  assert.equal(out.severity, 'Mild');
  assert.equal(out.allergies, 'Penicillin');
  assert.equal(out.currentMedicines, 'None');
  assert.equal(out.redFlags, 'None reported');
  assert.equal(out.patientOwnWords, 'fever');
});
