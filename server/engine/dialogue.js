// Dialogue policy: what AROVIA asks next, how each answer changes the intake,
// and the confirm / correction loop. Pure functions over a session object so
// the whole conversation can be unit-tested without a server.

import { t, durationPhrase } from '../../shared/phrases.js';
import PHRASES from '../../shared/phrases.js';
import {
  COMPLAINTS,
  ILLNESSES,
  MEDICINES,
  NEGATION,
  ANY_YES,
  UNCERTAIN,
  nativeTerm
} from './lexicon.js';
import { analyze, splitClauses, cleanClause } from './extract.js';
import { buildSummary, notStatedCount } from './summary.js';

export const MAX_QUESTIONS = 8;
const OPENING_CHIPS = ['fever', 'cough', 'headache', 'stomachPain', 'kneePain', 'bodyPain', 'vomiting', 'dizziness'];
const DURATION_CHIPS = [
  { n: 1, unit: 'day' }, { n: 2, unit: 'day' }, { n: 3, unit: 'day' }, { n: 5, unit: 'day' },
  { n: 1, unit: 'week' }, { n: 2, unit: 'week' }, { n: 1, unit: 'month' }
];
const MEDICINE_CHIPS = ['Paracetamol', 'Metformin', 'Amlodipine', 'Thyroxine'];
const GREETING =
  /^(hello|hi|hey|namaste|namaskara|vanakkam|namaskaram|pranam|good (morning|afternoon|evening)|नमस्ते|नमस्कार|प्रणाम|ನಮಸ್ಕಾರ|வணக்கம்|నమస్కారం|ధన్యవాదాలు)\b/i;
const LOW_CONFIDENCE = 0.75;

export const langKey = (lang) => String(lang || 'en-IN').split('-')[0];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s) => s.replace(/\s+/g, ' ').trim();

export function createData() {
  return {
    chief: null,
    complaints: [],
    duration: null,
    severity: null,
    feverFollowUps: { cough: null, bodyPain: null },
    assocNone: false,
    allergies: null,
    medicines: null,
    illnesses: null,
    redFlags: [],
    ownWords: [],
    corrections: 0
  };
}

function addUnique(list, item) {
  if (!list.some((x) => x.id === item.id)) list.push(item);
}

// Fold the findings of one utterance into the intake data.
export function mergeAnalysis(data, a, { override = false } = {}) {
  for (const f of a.redFlags || []) addUnique(data.redFlags, f);
  for (const c of a.complaints || []) addUnique(data.complaints, c);
  if (!data.chief && data.complaints.length) data.chief = data.complaints[0];
  if (a.duration && (override || !data.duration)) data.duration = a.duration;
  if (a.severity && (override || !data.severity)) data.severity = a.severity;
  if (a.feverFollowUps) {
    if (a.feverFollowUps.cough) data.feverFollowUps.cough = 'yes';
    if (a.feverFollowUps.bodyPain) data.feverFollowUps.bodyPain = 'yes';
  }
  if (a.allergies && (override || !data.allergies)) data.allergies = a.allergies;
  if (a.medicines && (override || !data.medicines)) data.medicines = a.medicines;
  if (a.illnesses && (override || !data.illnesses)) data.illnesses = a.illnesses;
  if (a.text && (a.complaints?.length || a.redFlags?.length) && !data.ownWords.includes(a.text)) {
    data.ownWords.push(a.text);
  }
}

// Merge an LLM extraction (same shape as analyze()) on top of the offline
// result. The offline result wins where both found something; red flags are
// always the union so a missed flag on either side cannot hide one.
export function mergeExternal(a, ext) {
  if (!ext || typeof ext !== 'object') return a;
  const ids = (list) => (Array.isArray(list) ? list : []);
  const labelToEntry = (table, v) => {
    const id = typeof v === 'string' ? v : v?.id;
    const label = typeof v === 'object' ? v?.label : v;
    const known = table.find((x) => x.id === id || x.label.toLowerCase() === String(label || '').toLowerCase());
    return known ? { id: known.id, label: known.label, native: known.native, raw: String(v?.raw || known.label) } : null;
  };
  for (const v of ids(ext.complaints)) {
    const e = labelToEntry(COMPLAINTS, v);
    if (e) addUnique(a.complaints, e);
    else if (typeof v === 'string' && v.trim()) {
      addUnique(a.complaints, { id: 'other', label: cap(v.trim()), native: { en: v.trim() }, raw: v.trim() });
    } else if (typeof v?.label === 'string' && v.label.trim()) {
      const label = cap(v.label.trim().slice(0, 60));
      addUnique(a.complaints, { id: 'other', label, native: { en: label }, raw: String(v.raw || label).slice(0, 80) });
    }
  }
  for (const v of ids(ext.redFlags)) {
    const id = typeof v === 'string' ? v : v?.id;
    if (!a.redFlags.some((r) => r.id === id)) a.redFlags.push({ id, label: cap(String(id)), native: { en: String(id) }, raw: '' });
  }
  if (!a.duration && ext.duration && Number(ext.duration.n) > 0 && ext.duration.unit) {
    a.duration = { n: Number(ext.duration.n), unit: String(ext.duration.unit), today: Boolean(ext.duration.today) };
  }
  if (!a.severity && ['mild', 'medium', 'severe'].includes(ext.severity)) a.severity = ext.severity;
  // The LLM may add something the patient SAID (an allergy, a medicine), never
  // a "none": a negative answer must come from the offline engine or a button.
  if (!a.allergies && ext.allergies?.status === 'yes' && String(ext.allergies.text || '').trim()) {
    a.allergies = { status: 'yes', text: String(ext.allergies.text).trim().slice(0, 200) };
  }
  if (!a.medicines && ext.medicines?.status === 'yes' && ids(ext.medicines.items).length) {
    a.medicines = { status: 'yes', items: ids(ext.medicines.items).map(String).filter((x) => x.trim()).slice(0, 12) };
  }
  if (!a.illnesses && ext.illnesses?.status === 'yes' && ids(ext.illnesses.items).length) {
    a.illnesses = {
      status: ext.illnesses.status,
      items: ids(ext.illnesses.items)
        .map((v) => {
          if (typeof v === 'string') return { id: 'other', label: cap(v), native: { en: v } };
          return { id: 'other', label: cap(String(v?.label || '')), native: { en: String(v?.label || '') } };
        })
        .filter((i) => i.label)
        .slice(0, 8)
    };
  }
  if (!a.yesNo && ['yes', 'no'].includes(ext.yesNo)) a.yesNo = ext.yesNo;
  if (!a.request && ['diagnosis', 'medicine'].includes(ext.request)) a.request = ext.request;
  return a;
}

// Slots still worth asking about, in order. Detail questions only follow a
// "yes" that gave no detail.
export function pendingQuestions(data) {
  const fever = data.complaints.some((c) => c.id === 'fever');
  const needs = [];
  if (!data.duration) needs.push('duration');
  if (!data.severity) needs.push('severity');
  if (fever && data.feverFollowUps.cough == null) needs.push('cough');
  if (fever && data.feverFollowUps.bodyPain == null) needs.push('bodyPain');
  if (!fever && data.complaints.length < 2) needs.push('assoc');
  if (!data.allergies) needs.push('allergies');
  if (data.allergies?.status === 'yes' && !data.allergies.text.trim()) needs.push('allergyDetail');
  if (!data.medicines) needs.push('medicines');
  if (data.medicines?.status === 'yes' && !data.medicines.items.length) needs.push('medicineDetail');
  if (!data.illnesses) needs.push('illness');
  if (data.illnesses?.status === 'yes' && !data.illnesses.items.length) needs.push('illnessDetail');
  return needs;
}

export function chipsFor(slot, lang) {
  switch (slot) {
    case 'opening':
      return OPENING_CHIPS.map((id) => {
        const c = COMPLAINTS.find((x) => x.id === id);
        return { text: nativeTerm(c, langKey(lang)), value: id };
      });
    case 'duration':
      return DURATION_CHIPS.map((d) => ({ text: durationPhrase(lang, d), value: `${d.n}:${d.unit}` }));
    case 'severity':
      return ['mild', 'medium', 'severe'].map((s) => ({ text: t(lang, `sev${cap(s)}`), value: s }));
    case 'cough':
    case 'bodyPain':
    case 'allergies':
    case 'medicines':
    case 'illness':
      return [
        { text: t(lang, 'yes'), value: 'yes' },
        { text: t(lang, 'no'), value: 'no' }
      ];
    case 'medicineDetail':
      return MEDICINE_CHIPS.map((m) => ({ text: m, value: `med:${m}` }));
    default:
      return [];
  }
}

// The read-back in the patient's language, one line per stated fact.
const spokenName = (item) => {
  const m = item.match(/\(([^,;)]+)\)/);
  return m && /[^\x00-\x7f]/.test(m[1]) ? m[1] : item;
};

export function readbackLines(session) {
  const lang = session.lang;
  const d = session.data;
  const rb = (PHRASES[lang] || PHRASES['en-IN']).readback;
  const lines = [];
  if (d.chief) {
    const term = nativeTerm(d.chief, langKey(lang));
    const dur = d.duration ? ` ${durationPhrase(lang, d.duration, { since: true })}` : '';
    lines.push(tidy(rb[0].replace('{complaint}', term).replace('{duration}', dur)));
  }
  if (d.severity) lines.push(tidy(rb[1].replace('{severity}', t(lang, `sev${cap(d.severity)}`))));
  if (d.allergies) {
    const v = d.allergies.status === 'yes' ? d.allergies.text.trim() || t(lang, 'notMentioned') : t(lang, 'noneAllergy');
    lines.push(tidy(rb[2].replace('{allergies}', v)));
  }
  if (d.medicines) {
    // Read back the patient's own word for the medicine where we have it
    // ("Paracetamol (डोलो)" is read as "डोलो"), never the English generic name.
    const v =
      d.medicines.status === 'yes'
        ? d.medicines.items.map(spokenName).join(', ') || t(lang, 'notMentioned')
        : t(lang, 'noneMeds');
    lines.push(tidy(rb[3].replace('{medicines}', v)));
  }
  if (d.illnesses) {
    const v =
      d.illnesses.status === 'yes'
        ? d.illnesses.items.map((i) => nativeTerm(i, langKey(lang))).join(', ') || t(lang, 'notMentioned')
        : t(lang, 'noneIllness');
    lines.push(tidy(rb[4].replace('{illness}', v)));
  }
  return lines;
}

export function createSession({ id, lang, now = Date.now() }) {
  const s = {
    id,
    lang,
    status: 'active',
    token: null,
    priority: null,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    asked: [],
    questionCount: 0,
    pending: 'opening',
    phase: 'opening',
    transcript: [],
    data: createData(),
    summary: null,
    engine: 'offline',
    flags: { nurseCalled: false },
    turns: []
  };
  pushLine(s, 'arovia', t(lang, 'greeting'));
  pushLine(s, 'arovia', t(lang, 'open'));
  return s;
}

export function pushLine(session, role, text) {
  session.transcript.push({ role, text, at: Date.now() });
}

function reply(session, phase, speak, extra = {}) {
  session.phase = phase;
  session.updatedAt = Date.now();
  const r = { phase, speak, chips: chipsFor(session.pending, session.lang), ...extra };
  if (speak) pushLine(session, 'arovia', speak);
  return r;
}

function finalize(session, { urgent = false, nextToken, nurseCalled = false } = {}) {
  session.summary = buildSummary(session.data);
  session.status = urgent ? 'urgent' : 'waiting';
  session.flags.nurseCalled = nurseCalled || urgent;
  session.finishedAt = Date.now();
  session.updatedAt = session.finishedAt;
  if (!urgent) session.confirmedAt = session.finishedAt;
  if (typeof nextToken === 'function') session.token = nextToken();
  session.priority = urgent ? 'urgent' : notStatedCount(session.summary) >= 3 ? 'assist' : 'routine';
  session.pending = 'done';
  if (urgent) {
    return reply(session, 'urgent', `${t(session.lang, 'urgent')}. ${t(session.lang, 'urgentBody')}`, {
      chips: [],
      summary: session.summary,
      token: session.token,
      done: true
    });
  }
  const tokenLine = t(session.lang, 'token', { n: session.token });
  return reply(session, 'done', `${t(session.lang, 'yesCorrect')}. ${tokenLine}. ${t(session.lang, 'wait')}`, {
    chips: [],
    summary: session.summary,
    token: session.token,
    done: true
  });
}

function addComplaint(d, id, lang) {
  const c = COMPLAINTS.find((x) => x.id === id);
  if (!c) return;
  mergeAnalysis(d, { complaints: [{ id: c.id, label: c.label, native: c.native, raw: nativeTerm(c, langKey(lang)) }] });
}

// "No, nothing else" answers: no bare yes/no, a negation word, no yes word and
// nothing positive found. Understood as "no" for every yes/no question.
function deniedAnswer(a) {
  const finding = a.complaints.length || a.redFlags.length || a.allergies || a.medicines || a.illnesses;
  return !finding && NEGATION.test(a.text) && !ANY_YES.test(a.text) && !UNCERTAIN.test(a.text);
}

// Update the intake from the answer to `slot`. `value` carries chip presses.
function applyAnswer(session, slot, a, value) {
  const d = session.data;
  const yn = value === 'yes' || value === 'no' ? value : a.yesNo || (deniedAnswer(a) ? 'no' : null);
  mergeAnalysis(d, a);

  if (slot === 'opening' && value && COMPLAINTS.some((c) => c.id === value)) addComplaint(d, value, session.lang);
  if (slot === 'opening' && !d.chief && a.text && a.text.split(' ').length >= 2 && !a.request && !GREETING.test(a.text.trim()) && !NEGATION.test(a.text) && !UNCERTAIN.test(a.text)) {
    const label = cap(cleanClause(a.text) || a.text).replace(/[.!?।]+$/, '').slice(0, 60);
    mergeAnalysis(d, {
      text: a.text,
      complaints: [{ id: 'other', label, native: { en: label }, raw: a.text }]
    });
  }
  if (slot === 'duration' && typeof value === 'string' && /^\d+(\.\d+)?:[a-z]+$/.test(value)) {
    const [n, unit] = value.split(':');
    d.duration = { n: Number(n), unit };
  }
  if (slot === 'severity' && ['mild', 'medium', 'severe'].includes(value)) d.severity = value;
  if (slot === 'cough' && yn) {
    d.feverFollowUps.cough = yn === 'yes' ? 'yes' : 'no';
    if (yn === 'yes') addComplaint(d, 'cough', session.lang);
  }
  if (slot === 'bodyPain' && yn) {
    d.feverFollowUps.bodyPain = yn === 'yes' ? 'yes' : 'no';
    if (yn === 'yes') addComplaint(d, 'bodyPain', session.lang);
  }
  if (slot === 'assoc' && yn === 'no') d.assocNone = true;
  if (slot === 'allergies') {
    if (yn === 'no' || value === 'none') d.allergies = { status: 'none', text: '' };
    else if (yn === 'yes' && !d.allergies) d.allergies = { status: 'yes', text: '' };
  }
  if (slot === 'allergyDetail' && !yn && a.text) d.allergies = { status: 'yes', text: tidy(a.text).slice(0, 120) };
  if (slot === 'medicines') {
    if (yn === 'no' || value === 'none') d.medicines = { status: 'none', items: [] };
    else if (yn === 'yes' && !d.medicines) d.medicines = { status: 'yes', items: [] };
  }
  if (slot === 'medicineDetail' && (!d.medicines || d.medicines.status !== 'none')) {
    const fromChip = typeof value === 'string' && value.startsWith('med:') ? [value.slice(4)] : [];
    const items = a.medicines?.items?.length ? a.medicines.items : fromChip.length ? fromChip : yn ? [] : [tidy(a.text).slice(0, 80)];
    d.medicines = { status: 'yes', items: [...(d.medicines?.items || []), ...items].filter(Boolean).slice(0, 12) };
  }
  if (slot === 'illness') {
    if (yn === 'no' || value === 'none') d.illnesses = { status: 'none', items: [] };
    else if (yn === 'yes' && !d.illnesses) d.illnesses = { status: 'yes', items: [] };
  }
  if (slot === 'illnessDetail' && (!d.illnesses || d.illnesses.status !== 'none')) {
    const items = a.illnesses?.items?.length ? a.illnesses.items : yn ? [] : [{ id: 'other', label: cap(tidy(a.text).slice(0, 60)), native: { en: tidy(a.text).slice(0, 60) } }];
    d.illnesses = { status: 'yes', items: [...(d.illnesses?.items || []), ...items].filter(Boolean).slice(0, 8) };
  }
}

// Apply the patient's correction to the summary ("since 3 days, not 2").
// Whatever the correction negates is removed; whatever it states replaces the
// earlier value. The read-back that follows shows the patient the result.
function applyCorrection(session, a) {
  const d = session.data;
  const negated = splitClauses(a.text).filter((c) => NEGATION.test(c));
  if (negated.length) {
    const positiveText = splitClauses(a.text).filter((c) => !NEGATION.test(c)).join(', ');
    const pos = positiveText ? analyze(positiveText, { pendingSlot: 'correction' }) : null;
    a.duration = pos ? pos.duration : null;
    a.severity = pos ? pos.severity : null;
    const saysComplaint = (c) => {
      const entry = COMPLAINTS.find((x) => x.id === c.id);
      return entry && negated.some((cl) => entry.re.test(cl));
    };
    d.complaints = d.complaints.filter((c) => !saysComplaint(c));
    if (d.chief && !d.complaints.some((c) => c.id === d.chief.id)) d.chief = d.complaints[0] || null;
    // A withdrawn fever follow-up becomes an explicit "no".
    if (saysComplaint({ id: 'cough' })) d.feverFollowUps.cough = 'no';
    if (saysComplaint({ id: 'bodyPain' })) d.feverFollowUps.bodyPain = 'no';

    const droppedMeds = new Set(negated.flatMap((cl) => MEDICINES.filter(([, re]) => re.test(cl)).map(([name]) => name.toLowerCase())));
    if (d.medicines?.status === 'yes') {
      d.medicines.items = d.medicines.items.filter((item) => !droppedMeds.has(item.toLowerCase().split(' (')[0].trim()));
      if (!d.medicines.items.length) d.medicines = null;
    }
    const droppedIlls = new Set(negated.flatMap((cl) => ILLNESSES.filter((i) => i.re.test(cl)).map((i) => i.id)));
    if (d.illnesses?.status === 'yes') {
      d.illnesses.items = d.illnesses.items.filter((i) => !droppedIlls.has(i.id));
      if (!d.illnesses.items.length) d.illnesses = null;
    }
  }
  mergeAnalysis(d, a, { override: true });
  // The doctor sees the correction in the patient's own words as well.
  if (a.text && !d.ownWords.includes(a.text)) d.ownWords.push(a.text);
  d.corrections += 1;
}

export function applyTurn(session, input = {}, { nextToken } = {}) {
  let { text = '' } = input;
  let { confirmed = false } = input;
  const { kind = 'voice', value = null, confidence = null, external = null } = input;
  session.turns.push({ text, kind, value, confidence, at: Date.now() });

  if (session.status !== 'active') return { phase: session.phase, speak: '', chips: [], done: true, token: session.token };

  // "Yes" on the "Did you say …?" card confirms the transcript we heard.
  if (session.phase === 'verify' && value === 'yes' && !text.trim() && session.heard) {
    text = session.heard;
    confirmed = true;
  }

  const a = analyze(text, { pendingSlot: session.pending });
  if (external) mergeExternal(a, external);

  // Red flags always end the interview immediately. They are acted on even
  // from a low-confidence transcript: a false alarm costs a nurse a short
  // walk, a missed one costs far more.
  if (a.redFlags.length) {
    if (text.trim()) pushLine(session, 'patient', tidy(text));
    mergeAnalysis(session.data, a);
    return finalize(session, { urgent: true, nextToken });
  }

  // Low-confidence speech: ask "Did you say …?" before using it.
  if (confidence != null && confidence < LOW_CONFIDENCE && !confirmed && text.trim() && session.pending !== 'correction') {
    session.heard = tidy(text);
    return reply(session, 'verify', `${t(session.lang, 'didYouSay')} ${tidy(text)}`, {
      heard: session.heard,
      chips: [
        { text: t(session.lang, 'yes'), value: 'yes' },
        { text: t(session.lang, 'no'), value: 'no' }
      ]
    });
  }

  session.heard = null;
  if (text.trim()) pushLine(session, 'patient', tidy(text));

  if (session.pending === 'correction') {
    applyCorrection(session, a);
    session.pending = 'confirm';
    session.summary = buildSummary(session.data);
    const lines = readbackLines(session);
    return reply(session, 'confirm', `${t(session.lang, 'updated')} ${lines.join(' ')} ${t(session.lang, 'confirmCorrect')}`, {
      lines,
      chips: confirmChips(session.lang)
    });
  }

  if (session.pending === 'confirm') {
    const answer = value === 'yes' || value === 'no' ? value : a.yesNo;
    if (answer === 'yes') return finalize(session, { nextToken });
    if (answer === 'no') {
      session.pending = 'correction';
      return reply(session, 'correction', t(session.lang, 'whatToChange'), { chips: [] });
    }
    return reply(session, 'confirm', t(session.lang, 'sayYesOrNo'), { chips: confirmChips(session.lang) });
  }

  if (!text.trim() && !value) {
    return reply(session, session.phase === 'opening' ? 'opening' : 'question', t(session.lang, 'cantHear'));
  }

  applyAnswer(session, session.pending, a, value);
  const d = session.data;

  let prefix = '';
  if (a.request) {
    const help = t(session.lang, 'doctorWillHelp');
    if (session.pending === 'opening' && !d.chief) {
      return reply(session, 'opening', `${help} ${t(session.lang, 'openAgain')}`);
    }
    prefix = `${help} `;
  }

  if (session.pending === 'opening' && !d.chief) {
    return reply(session, 'opening', `${prefix}${t(session.lang, 'openAgain')}`);
  }

  // Ask the next useful question, never more than MAX_QUESTIONS.
  const next = pendingQuestions(d).find((s) => !session.asked.includes(s));
  if (next && session.questionCount < MAX_QUESTIONS) {
    session.asked.push(next);
    session.questionCount += 1;
    session.pending = next;
    return reply(session, 'question', `${prefix}${t(session.lang, `q.${next}`)}`);
  }

  session.pending = 'confirm';
  session.summary = buildSummary(d);
  const lines = readbackLines(session);
  return reply(session, 'confirm', `${prefix}${t(session.lang, 'noted')} ${lines.join(' ')} ${t(session.lang, 'confirmCorrect')}`, {
    lines,
    chips: confirmChips(session.lang)
  });
}

function confirmChips(lang) {
  return [
    { text: t(lang, 'yesCorrect'), value: 'yes' },
    { text: t(lang, 'noChange'), value: 'no' }
  ];
}

// Explicit yes / no from the confirm buttons.
export function applyConfirm(session, { ok, correction = null } = {}, { nextToken } = {}) {
  if (session.status !== 'active') return { phase: session.phase, speak: '', chips: [], done: true, token: session.token };
  if (ok) return finalize(session, { nextToken });
  session.pending = 'correction';
  if (correction && correction.trim()) return applyTurn(session, { text: correction, kind: 'typed' }, { nextToken });
  return reply(session, 'correction', t(session.lang, 'whatToChange'), { chips: [] });
}

// "Call the nurse" button: the intake ends as urgent.
export function callNurse(session, { nextToken } = {}) {
  if (session.status !== 'active') return { phase: session.phase, speak: '', chips: [], done: true, token: session.token };
  if (!session.data.redFlags.length) {
    session.data.redFlags.push({ id: 'nurseCalled', label: 'Patient called the nurse', native: { en: 'called the nurse' }, raw: '' });
  }
  return finalize(session, { urgent: true, nextToken, nurseCalled: true });
}

export function publicSession(session) {
  return {
    id: session.id,
    lang: session.lang,
    status: session.status,
    phase: session.phase,
    pending: session.pending,
    token: session.token,
    questionCount: session.questionCount,
    maxQuestions: MAX_QUESTIONS,
    engine: session.engine,
    transcript: session.transcript.slice(-14),
    summary: session.summary,
    data: session.status === 'active' ? session.data : undefined
  };
}
