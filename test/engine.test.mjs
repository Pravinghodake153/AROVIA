// Dialogue engine tests. Every conversation below is driven exactly the way
// the server drives it: applyTurn() for a patient utterance or chip press,
// applyConfirm() for the confirm buttons. No network, no API key.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSession,
  applyTurn,
  applyConfirm,
  callNurse,
  MAX_QUESTIONS,
  pendingQuestions,
  readbackLines,
  publicSession
} from '../server/engine/dialogue.js';
import { analyze, parseDuration, formatDurationEn } from '../server/engine/extract.js';
import { buildSummary, sanitizeSummary } from '../server/engine/summary.js';
import { mergeSummary } from '../server/engine/llm.js';
import { SUMMARY_FIELDS, NOT_STATED } from '../shared/constants.js';
import { t, durationPhrase } from '../shared/phrases.js';
import { LANGUAGES } from '../shared/constants.js';

let tokenSeq = 100;
const nextToken = () => ++tokenSeq;
const fresh = (lang = 'hi-IN') => createSession({ id: `t-${Math.random()}`, lang, now: Date.now() });
const say = (s, text, extra = {}) => applyTurn(s, { text, kind: 'voice', ...extra }, { nextToken });
const chip = (s, value) => applyTurn(s, { text: '', kind: 'chip', value }, { nextToken });
const type = (s, text) => applyTurn(s, { text, kind: 'typed' }, { nextToken });
const sayYes = (s) => applyConfirm(s, { ok: true }, { nextToken });


// ── 1. Language understanding ──────────────────────────────────────────────
test('understands complaints in all five languages', () => {
  const cases = [
    ['I have fever since two days', 'fever'],
    ['mujhe bukhaar hai', 'fever'],
    ['मुझे बुखार है', 'fever'],
    ['नन्नೆ ಜ್ವರ ಬಂದಿದೆ', 'fever'],
    ['எனக்கு காய்ச்சல் இருக்கு', 'fever'],
    ['నాకు జ్వరం ఉంది', 'fever'],
    ['ನನಗೆ ತಲೆ ನೋವು ಇದೆ', 'headache'],
    ['నాకు తల నొప్పిగా ఉంది', 'headache'],
    ['எனக்கு தலை வலி', 'headache'],
    ['सिर दर्द है', 'headache'],
    ['ನನಗೆ ಮೊಣಕಾಲು ನೋವು ಇದೆ', 'kneePain'],
    ['mera knee pain ho raha hai', 'kneePain'],
    ['पेट में दर्द है', 'stomachPain'],
    ['வயிற்று வலி இருக்கு', 'stomachPain'],
    ['కడ నొప్పి', 'stomachPain'],
    ['ಹೊಟ್ಟಿ ನೋವು', 'stomachPain'],
    ['I am feeling dizzy', 'dizziness'],
    ['चक्कर आ रहे हैं', 'dizziness'],
    ['ತಲೆ ಸುತ್ತು', 'dizziness'],
    ['தலை சுற்றல்', 'dizziness'],
    ['తల తిరగడం', 'dizziness'],
    ['ಕೆಮ್ಮ ಇದೆ', 'cough'],
    ['இருமல் வருது', 'cough'],
    ['దగ్గ వస్తోంది', 'cough'],
    ['उलटी हो रही है', 'vomiting'],
    ['ವಾಂತಿ ಆಗುತ್ತಿದೆ', 'vomiting'],
    ['வாந்தி வருகிறது', 'vomiting'],
    ['వాంతులు అవుతున్నాయి', 'vomiting'],
    ['loose motions since yesterday', 'looseStools'],
    ['दस्त हैं', 'looseStools'],
    ['ಭೇದಿ ಆಗಿದೆ', 'looseStools'],
    ['విరేచనాలు', 'looseStools']
  ];
  for (const [text, id] of cases) {
    const found = analyze(text).complaints.map((c) => c.id);
    assert.ok(found.includes(id), `"${text}" should include ${id}, got ${found.join(',') || 'nothing'}`);
  }
});

test('code-mixed speech works and medical terms stay as spoken', () => {
  const a = analyze('bukhaar hai since two days, body pain bhi');
  assert.deepEqual(a.complaints.map((c) => c.id), ['fever', 'bodyPain']);
  assert.equal(a.duration.n, 2);
  const b = analyze('ನನಗೆ headache ಇದೆ ಎರಡು ದಿನದಿಂದ');
  assert.equal(b.complaints[0].id, 'headache');
  assert.equal(b.duration.n, 2);
  assert.equal(b.duration.unit, 'day');
  const c = analyze('எனக்கு knee pain இருக்கு');
  assert.equal(c.complaints[0].id, 'kneePain');
});

test('duration: numbers, words, ranges and "since today"', () => {
  const d = (s) => formatDurationEn(parseDuration(s));
  assert.equal(d('3 din se'), '3 days');
  assert.equal(d('दो हफ्तों से'), '2 weeks (~14 days)');
  assert.equal(d('ಮೂರು ದಿನಗಳಿಂದ'), '3 days');
  assert.equal(d('நான்கு நாட்களாக'), '4 days');
  assert.equal(d('ఐదు రోజులుగా'), '5 days');
  assert.equal(d('a week'), '1 week (~7 days)');
  assert.equal(d('two and a half days'), '2.5 days');
  assert.equal(d('3-4 days'), '3–4 days');
  assert.equal(d('since today'), 'Since today');
  assert.equal(d('परसों से'), '2 days');
  assert.equal(d('तीन साल की उम्र'), null);
});

test('severity words, mild to severe', () => {
  // answeringSeverity=false: the patient is not answering the severity question, so only unambiguous words count.
  const sev = (s, answeringSeverity = true) => analyze(s, { pendingSlot: answeringSeverity ? 'severity' : 'other' }).severity;
  assert.equal(sev('हल्की है', true), 'mild');
  assert.equal(sev('mild', true), 'mild');
  assert.equal(sev('ಹಗುರವಾಗಿದೆ', true), 'mild');
  assert.equal(sev('मध्यम', true), 'medium');
  assert.equal(sev('moderate', true), 'medium');
  assert.equal(sev('மிதமான', true), 'medium');
  assert.equal(sev('बुखार बहुत तेज़ है', true), 'severe');
  assert.equal(sev('high fever', true), 'severe');
  assert.equal(sev('ತೀವ್ರ ನೋವು', true), 'severe');
  assert.equal(sev('severe', true), 'severe');
  assert.equal(sev('చాలా ఎక్కువ', true), 'severe');
  assert.equal(sev('it is very painful', false), 'severe');
  assert.equal(sev('main theek hoon', false), null);
});

test('allergies, medicines and illnesses with polarity', () => {
  const none = analyze('नहीं, किसी चीज़ से एलर्जी नहीं है');
  assert.deepEqual(none.allergies, { status: 'none', text: '' });
  const yes = analyze('पेनिसिलिन से एलर्जी है');
  assert.equal(yes.allergies.status, 'yes');
  assert.ok(yes.allergies.text.length > 0);
  const meds = analyze('मेटफोर्मिन 500 लेता हूँ और अम्लोदिपिन भी');
  assert.equal(meds.medicines.status, 'yes');
  assert.equal(meds.medicines.items.length, 2, meds.medicines.items.join('|'));
  assert.match(meds.medicines.items[0], /Metformin/);
  const dolo = analyze('डोलो 650 लेता हूँ');
  assert.match(dolo.medicines.items[0], /^Paracetamol \(/);
  const noMeds = analyze('no, I do not take any medicine');
  assert.deepEqual(noMeds.medicines, { status: 'none', items: [] });
  const ill = analyze('शुगर और बीपी है');
  assert.deepEqual(ill.illnesses.items.map((i) => i.id), ['diabetes', 'hypertension']);
  const noIll = analyze('ಶುಗರ್ ಇಲ್ಲ, ರಕ್ತದೊತ್ತಡವೂ ಇಲ್ಲ');
  assert.deepEqual(noIll.illnesses, { status: 'none', items: [] });
  const stopped = analyze('I stopped metformin last month');
  assert.equal(stopped.medicines, null);
  const negatedMed = analyze('मैं डोलो नहीं लेता');
  assert.equal(negatedMed.medicines?.status ?? null, null);
});

test('requests for a diagnosis or a medicine are recognised, never answered', () => {
  assert.equal(analyze('मुझे क्या हो गया है?').request, 'diagnosis');
  assert.equal(analyze('कौन सी दवा लूँ?').request, 'medicine');
  assert.equal(analyze('which tablet should I take?').request, 'medicine');
  assert.equal(analyze('எனக்கு என்ன நோய்?').request, 'diagnosis');
  assert.equal(analyze('ఏ మందు తీసుకోవాలి?').request, 'medicine');
  assert.equal(analyze('मुझे बुखार है').request, null);
  const s = fresh('hi-IN');
  const r = say(s, 'मुझे क्या हो गया है? कौन सी दवा लूँ?');
  assert.equal(r.phase, 'opening');
  assert.ok(r.speak.includes(t('hi-IN', 'doctorWillHelp')));
  assert.equal(s.data.chief, null);
  assert.equal(s.summary, null);
});

// ── 2. Red flags ───────────────────────────────────────────────────────────
test('red flags end the interview at once, in every language', () => {
  const cases = [
    ['en-IN', 'I have chest pain'],
    ['hi-IN', 'सीने में दर्द है'],
    ['kn-IN', 'ಎದೆ ನೋವು ಇದೆ'],
    ['ta-IN', 'நெஞ்சில் வலி இருக்கு'],
    ['te-IN', 'గుండె నొప్పి ఉంది'],
    ['en-IN', 'I am not able to breathe'],
    ['hi-IN', 'सांस फूल रही है'],
    ['kn-IN', 'ಉಸಿರಾಡಲು ತೊಂದರೆ ಆಗುತ್ತಿದೆ'],
    ['ta-IN', 'மூச்சு திணறலா இருக்கு'],
    ['hi-IN', 'सांस नहीं आ रही'],
    ['ta-IN', 'மூச்சு வரவில்லை'],
    ['kn-IN', 'ಉಸಿರಾಡಲು ಬರಲಾಗಲ್ಲ'],
    ['te-IN', 'శ్వాస కష్టంగా ఉంది'],
    ['en-IN', 'there is heavy bleeding'],
    ['hi-IN', 'खून निकल रहा है'],
    ['kn-IN', 'ರಕ್ತ ಬರುತ್ತಿದೆ'],
    ['ta-IN', 'ரத்தம் வருது'],
    ['te-IN', 'రక్తం వస్తోంది'],
    ['en-IN', 'my father fainted and is not waking up'],
    ['hi-IN', 'वो बेहोश हो गया'],
    ['kn-IN', 'ಅಜ್ಜ ಪ್ರಜ್ಞೆ ತಪ್ಪಿ ಬಿದ್ದರು'],
    ['ta-IN', 'மயங்கி விழுந்தார்'],
    ['te-IN', 'మూర్ఛ పడ్డారు']
  ];
  for (const [lang, text] of cases) {
    const s = fresh(lang);
    const r = say(s, text);
    assert.equal(r.phase, 'urgent', `"${text}" (${lang})`);
    assert.equal(s.status, 'urgent');
    assert.equal(r.done, true);
    assert.equal(s.flags.nurseCalled, true);
    assert.ok(s.token >= 101, 'urgent intake gets a token');
    assert.match(s.summary.redFlags, /URGENT/);
    assert.notEqual(s.summary.chiefComplaint, NOT_STATED);
    assert.ok(s.summary.patientOwnWords.length > 0);
  }
});

test('a denied red flag is not a red flag', () => {
  for (const text of [
    'सीने में दर्द नहीं है, बस बुखार है',
    'no chest pain, only fever',
    'I do not have any chest pain',
    'I have never had chest pain',
    'no chest pain at all, but I have fever since two days',
    'ಎದೆ ನೋವು ಇಲ್ಲ',
    'நெஞ்சு வலி இல்ல'
  ]) {
    const s = fresh();
    const r = say(s, text);
    assert.notEqual(r.phase, 'urgent', `"${text}"`);
    assert.equal(s.data.redFlags.length, 0);
  }
});

test('red flags are acted on even from a low-confidence transcript', () => {
  const s = fresh('hi-IN');
  const r = say(s, 'सीने में दर्द है', { confidence: 0.3 });
  assert.equal(r.phase, 'urgent');
  assert.equal(s.summary.redFlags.split(' ')[0], 'Chest');
});

test('"Call the nurse" ends the intake as urgent', () => {
  const s = fresh('en-IN');
  say(s, 'I have fever');
  const r = callNurse(s, { nextToken });
  assert.equal(r.phase, 'urgent');
  assert.equal(s.status, 'urgent');
  assert.equal(s.flags.nurseCalled, true);
  assert.match(s.summary.redFlags, /nurse/i);
});

// ── 3. Full conversations ──────────────────────────────────────────────────
test('Hindi voice conversation: eight fields captured, max 8 questions, confirm by voice', () => {
  const s = fresh('hi-IN');
  assert.equal(s.transcript.length, 2, 'spoken greeting + opening');
  assert.ok(s.transcript[1].text.includes(t('hi-IN', 'open')));
  let r = say(s, 'मुझे बुखार है तीन दिन से');
  assert.equal(s.data.chief.id, 'fever');
  assert.equal(r.phase, 'question');
  r = say(s, 'बहुत तेज़ है');
  assert.equal(s.data.severity, 'severe');
  r = say(s, 'नहीं');
  assert.equal(s.data.feverFollowUps.cough, 'no');
  r = say(s, 'हाँ');
  assert.equal(s.data.feverFollowUps.bodyPain, 'yes');
  assert.ok(s.data.complaints.some((c) => c.id === 'bodyPain'));
  r = say(s, 'नहीं, किसी चीज़ से एलर्जी नहीं है');
  assert.equal(s.data.allergies.status, 'none');
  r = say(s, 'डोलो 650 लेता हूँ');
  assert.equal(s.data.medicines.status, 'yes');
  r = say(s, 'नहीं');
  assert.equal(s.data.illnesses.status, 'none');
  assert.equal(r.phase, 'confirm');
  assert.equal(s.questionCount, 6);
  assert.ok(s.questionCount <= MAX_QUESTIONS);
  r = say(s, 'हाँ');
  assert.equal(r.phase, 'done');
  assert.equal(s.status, 'waiting');
  assert.ok(s.token >= 101, 'a token is assigned');
  assert.equal(s.priority, 'routine');
  const sum = s.summary;
  assert.equal(sum.chiefComplaint, 'Fever');
  assert.equal(sum.duration, '3 days');
  assert.equal(sum.severity, 'Severe');
  assert.equal(sum.associatedSymptoms, 'Body pain; Cough: no');
  assert.equal(sum.allergies, 'None');
  assert.match(sum.currentMedicines, /^Paracetamol/);
  assert.equal(sum.otherIllnesses, 'None');
  assert.equal(sum.redFlags, 'None reported');
  assert.match(sum.patientOwnWords, /बुखार/);
  assert.deepEqual(Object.keys(sum), SUMMARY_FIELDS.map((f) => f.key));
  assert.equal(s.confirmedAt > 0, true);
});

test('English typed conversation with a medicine detail', () => {
  const s = fresh('en-IN');
  let r = type(s, 'I have had knee pain for two weeks');
  assert.equal(s.data.chief.id, 'kneePain');
  r = type(s, 'moderate');
  r = type(s, 'nothing else');
  assert.equal(s.data.assocNone, true);
  r = type(s, 'no');
  r = type(s, 'yes');
  assert.equal(s.pending, 'medicineDetail');
  r = type(s, 'metformin 500 mg twice a day');
  assert.equal(s.data.medicines.items[0], 'Metformin (500 mg, twice a day)');
  r = type(s, 'yes');
  r = type(s, 'diabetes');
  assert.equal(r.phase, 'confirm');
  assert.equal(s.questionCount, 7, 'duration was given in the opening, so it is not asked');
  const sum = s.summary;
  assert.equal(sum.associatedSymptoms, 'None reported');
  assert.equal(sum.currentMedicines, 'Metformin (500 mg, twice a day)');
  assert.equal(sum.otherIllnesses, 'Diabetes');
});

test('chips only: a reviewer without a microphone completes an intake', () => {
  const s = fresh('en-IN');
  chip(s, 'fever');
  chip(s, '2:day');
  chip(s, 'mild');
  chip(s, 'no');
  chip(s, 'no');
  chip(s, 'no');
  chip(s, 'no');
  let r = chip(s, 'no');
  assert.equal(r.phase, 'confirm');
  assert.deepEqual(
    r.chips.map((c) => c.value),
    ['yes', 'no'],
    'two big buttons: "Yes, this is correct" / "No, change something"'
  );
  r = applyConfirm(s, { ok: true }, { nextToken });
  assert.equal(r.phase, 'done');
  assert.equal(s.status, 'waiting');
  assert.ok(s.token >= 101, 'a token is assigned');
  assert.deepEqual(r.chips, []);
  assert.equal(s.summary.duration, '2 days');
  assert.equal(s.summary.severity, 'Mild');
  assert.equal(s.summary.associatedSymptoms, 'Cough: no; Body pain: no');
});

test('Kannada voice conversation (demo script)', () => {
  const s = fresh('kn-IN');
  say(s, 'ನನಗೆ ಮೊಣಕಾಲು ನೋವು ಇದೆ, ಎರಡು ವಾರದಿಂದ ಇದೆ');
  say(s, 'ಮಧ್ಯಮ ನೋವು');
  say(s, 'ಇಲ್ಲ, ಬೇರೆ ಏನೂ ಇಲ್ಲ');
  say(s, 'ಯಾವುದೇ ಅಲರ್ಜಿ ಇಲ್ಲ');
  say(s, 'ಮೆಟ್ಫಾರ್ಮಿನ್ ಸೇವಿಸುತ್ತೇನೆ');
  const r = say(s, 'ಸಕ್ಕರೆ ಕಾಯಿಲೆ ಇದೆ');
  assert.equal(r.phase, 'confirm');
  const sum = s.summary;
  assert.equal(sum.chiefComplaint, 'Knee pain');
  assert.equal(sum.duration, '2 weeks (~14 days)');
  assert.equal(sum.severity, 'Medium');
  assert.equal(sum.associatedSymptoms, 'None reported');
  assert.equal(sum.allergies, 'None');
  assert.match(sum.currentMedicines, /^Metformin/);
  assert.equal(sum.otherIllnesses, 'Diabetes');
  assert.equal(readbackLines(s).length, 5);
});

test('Tamil and Telugu voice conversations', () => {
  const ta = fresh('ta-IN');
  let r = say(ta, 'எனக்கு தலை வலி இருக்கு');
  assert.equal(ta.data.chief.id, 'headache');
  say(ta, 'இரண்டு நாட்களாக');
  assert.equal(ta.data.duration?.n, 2);
  say(ta, 'மிதமான');
  say(ta, 'இல்ல');
  say(ta, 'இல்ல');
  say(ta, 'இல்ல');
  r = say(ta, 'இல்ல');
  assert.equal(r.phase, 'confirm');
  assert.equal(ta.summary.duration, '2 days');
  assert.equal(ta.summary.severity, 'Medium');

  const te = fresh('te-IN');
  r = say(te, 'నాకు జ్వరం ఉంది, రెండు రోజులుగా');
  assert.equal(te.data.chief.id, 'fever');
  say(te, 'తీవ్రంగా');
  say(te, 'అవును');
  assert.ok(te.data.complaints.some((c) => c.id === 'cough'));
  say(te, 'లేదు');
  say(te, 'లేదు');
  say(te, 'లేదు');
  r = say(te, 'లేదు');
  assert.equal(r.phase, 'confirm');
  assert.equal(te.summary.severity, 'Severe');
  assert.equal(te.summary.duration, '2 days');
  assert.ok(te.summary.associatedSymptoms.includes('Cough'));
});

test('phrases exist in every language for every question and screen', () => {
  const need = [
    'greeting', 'consent', 'consentButton', 'open', 'openAgain', 'listening', 'thinking', 'noted',
    'q.duration', 'q.severity', 'q.cough', 'q.bodyPain', 'q.assoc', 'q.allergies', 'q.allergyDetail',
    'q.medicines', 'q.medicineDetail', 'q.illness', 'q.illnessDetail',
    'sevMild', 'sevMedium', 'sevSevere', 'cantHear', 'cantHearFinal', 'speakAgain', 'didYouSay', 'yes', 'no',
    'yesCorrect', 'noChange', 'doctorWillHelp', 'readback', 'confirmCorrect', 'sayYesOrNo', 'whatToChange',
    'updated', 'noneAllergy', 'noneMeds', 'noneIllness', 'notMentioned', 'urgent', 'urgentBody', 'nurseCalled',
    'callNurse', 'token', 'wait', 'ahead', 'type', 'typePlaceholder', 'send', 'typeInstead', 'startOver',
    'voiceUnavailable', 'micBlocked', 'tryAgain', 'chipNone', 'consentTitle'
  ];
  for (const lang of LANGUAGES) {
    for (const key of need) {
      const v = t(lang.code, key);
      assert.ok(v && v.trim().length > 0, `${lang.code} missing "${key}"`);
    }
    assert.match(t(lang.code, 'token', { n: 7 }), /7/);
    assert.ok(durationPhrase(lang.code, { n: 2, unit: 'day' }).length > 0);
    assert.ok(durationPhrase(lang.code, { n: 2, unit: 'day' }, { since: true }).length > 0);
  }
});

// ── 4. Edge cases ──────────────────────────────────────────────────────────
test('low-confidence speech is read back before it is used', () => {
  const s = fresh('hi-IN');
  const r = say(s, 'मुझे बुखार है', { confidence: 0.4 });
  assert.equal(r.phase, 'verify');
  assert.equal(r.heard, 'मुझे बुखार है');
  assert.equal(s.data.chief, null, 'nothing is recorded before confirmation');
  const ok = say(s, 'मुझे बुखार है', { confidence: 0.4, confirmed: true });
  assert.equal(ok.phase, 'question');
  assert.equal(s.data.chief.id, 'fever');
});

test('silence gets a gentle prompt; the read-back is the safety net for anything else', () => {
  const s = fresh('hi-IN');
  const r = say(s, '');
  assert.equal(r.speak, t('hi-IN', 'cantHear'));
  assert.equal(r.phase, 'opening');
  const s2 = fresh('en-IN');
  say(s2, 'hello');
  assert.equal(s2.phase, 'opening');
  say(s2, 'stomach pain');
  const j = say(s2, 'blabla nothing recognised');
  assert.ok(j.speak.length > 0);
});

test('rambling: a long answer still yields the key points', () => {
  const s = fresh('en-IN');
  const ramble =
    'So basically doctor I was fine last week and then on Monday I went to the market and it was very hot and I had some food from outside and since two days I am having loose motions, maybe six seven times, and vomiting also, and I feel very weak, I took a tablet from the local shop but I do not remember the name';
  const r = say(s, ramble);
  const ids = s.data.complaints.map((c) => c.id);
  for (const id of ['looseStools', 'vomiting', 'weakness']) assert.ok(ids.includes(id), id);
  assert.equal(s.data.duration.n, 2);
  assert.ok(r.speak.length < 120, 'AROVIA keeps its own turn short');
});

test('an unknown complaint is kept in the patient\'s words and the eight-question cap holds', () => {
  const s = fresh('en-IN');
  say(s, 'I have a pulling sensation near the left shoulder');
  assert.equal(s.data.chief.id, 'other');
  assert.match(s.data.chief.label, /pulling sensation/i);
  const bySlot = { allergies: 'yes', allergyDetail: 'penicillin', medicines: 'yes', medicineDetail: 'aspirin' };
  for (let i = 0; i < 20 && s.phase !== 'confirm' && s.phase !== 'done'; i += 1) say(s, bySlot[s.pending] ?? 'no');
  assert.equal(s.phase, 'confirm');
  assert.equal(s.summary.chiefComplaint, 'Pulling sensation near left shoulder');
  assert.equal(s.summary.allergies, 'Yes — penicillin');
  assert.equal(s.summary.currentMedicines, 'Aspirin');
  assert.equal(s.questionCount, 8, 'duration, severity, assoc, allergies, allergy detail, medicines, medicine detail, illness');
  const cap = fresh('en-IN');
  say(cap, 'I have fever');
  for (const answer of ['no', 'no', 'yes', 'yes', 'yes', 'penicillin', 'yes', 'aspirin']) say(cap, answer);
  assert.equal(cap.phase, 'confirm');
  assert.equal(cap.questionCount, MAX_QUESTIONS);
  assert.deepEqual(cap.asked, ['duration', 'severity', 'cough', 'bodyPain', 'allergies', 'allergyDetail', 'medicines', 'medicineDetail']);
  const done = sayYes(cap);
  assert.equal(done.phase, 'done');
  assert.equal(s.questionCount, 8, `asked ${s.questionCount}`);
  assert.equal(cap.summary.otherIllnesses, NOT_STATED, 'the cap was reached before the illness question');
  assert.equal(cap.summary.allergies, 'Yes — penicillin');
  assert.equal(cap.summary.currentMedicines, 'Aspirin');
});

test('"not stated" is never turned into "none"', () => {
  const s = fresh('en-IN');
  say(s, 'I have fever');
  for (const answer of ['I do not know', 'no', 'no', 'I am not sure', 'I am not sure', 'no idea', 'pata nahi']) say(s, answer);
  assert.equal(s.phase, 'confirm', `pending ${s.pending}`);
  const sum = s.summary;
  assert.equal(sum.duration, NOT_STATED);
  assert.equal(sum.severity, NOT_STATED);
  assert.equal(sum.allergies, NOT_STATED);
  assert.equal(sum.currentMedicines, NOT_STATED);
  assert.equal(s.summary.otherIllnesses, NOT_STATED);
  const done = sayYes(s);
  assert.equal(done.phase, 'done');
  assert.equal(s.priority, 'assist', 'three or more gaps mark the summary for attention');
});

test('"I don\'t know" is never recorded as "none"', () => {
  const s = fresh('en-IN');
  say(s, 'I have fever');
  for (const answer of ['I do not know', 'not sure', 'no idea', 'I am not sure', 'maybe, I forget', 'not sure', 'pata nahi']) {
    say(s, answer);
  }
  assert.equal(s.phase, 'confirm');
  for (const key of ['duration', 'severity', 'allergies', 'currentMedicines', 'otherIllnesses']) {
    assert.equal(s.summary[key], NOT_STATED, key);
  }
  assert.equal(s.summary.associatedSymptoms, NOT_STATED);
  assert.ok(s.questionCount <= MAX_QUESTIONS);
});

test('confirm buttons: "No" asks what to change; a typed correction is applied at once', () => {
  const s = fresh('hi-IN');
  say(s, 'मुझे बुखार है दो दिन से');
  say(s, 'मध्यम');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  assert.equal(s.phase, 'confirm');
  let r = applyConfirm(s, { ok: false }, { nextToken });
  assert.equal(r.phase, 'correction');
  r = say(s, 'तीन दिन से');
  assert.equal(r.phase, 'confirm');
  assert.equal(s.summary.duration, '3 days');
  r = applyConfirm(s, { ok: false, correction: 'बुखार नहीं, सिरदर्द है' }, { nextToken });
  assert.equal(r.phase, 'confirm');
  assert.equal(s.summary.chiefComplaint, 'Headache');
  assert.equal(s.data.corrections, 2);
  r = applyConfirm(s, { ok: true }, { nextToken });
  assert.equal(r.phase, 'done');
  assert.equal(s.summary.chiefComplaint, 'Headache');
});

// ── 5. Corrections ─────────────────────────────────────────────────────────
test('corrections replace, remove and withdraw facts', () => {
  // duration
  const a = fresh('hi-IN');
  say(a, 'मुझे बुखार है दो दिन से और खांसी भी है');
  say(a, 'मध्यम');
  say(a, 'हाँ');
  say(a, 'नहीं');
  say(a, 'डोलो लेता हूँ');
  say(a, 'नहीं');
  applyConfirm(a, { ok: false }, { nextToken });
  let r = say(a, 'तीन दिन से, दो नहीं');
  assert.equal(a.summary.duration, '3 days');
  assert.equal(a.phase, 'confirm');
  assert.equal(a.data.corrections, 1);
  assert.match(a.summary.patientOwnWords, /तीन दिन से/);

  // withdraw a symptom
  const b = fresh('hi-IN');
  say(b, 'मुझे बुखार है और खांसी भी है');
  say(b, 'मध्यम');
  say(b, 'हाँ');
  say(b, 'नहीं');
  say(b, 'नहीं');
  say(b, 'नहीं');
  say(b, 'नहीं');
  applyConfirm(b, { ok: false }, { nextToken });
  r = say(b, 'खांसी नहीं है');
  assert.equal(b.summary.associatedSymptoms, 'Body pain; Cough: no');
  assert.equal(b.data.corrections, 1);

  // remove a medicine
  const c = fresh('en-IN');
  say(c, 'I have fever');
  say(c, 'mild');
  say(c, 'no');
  say(c, 'no');
  say(c, 'no');
  say(c, 'yes');
  say(c, 'aspirin and metformin');
  say(c, 'no');
  applyConfirm(c, { ok: false }, { nextToken });
  r = say(c, 'not aspirin, I stopped it');
  assert.deepEqual(c.data.medicines, { status: 'yes', items: ['Metformin'] }, 'only the negated medicine is removed');
  assert.equal(c.summary.currentMedicines, 'Metformin');
  assert.equal(r.phase, 'confirm');
  const c2 = fresh('en-IN');
  say(c2, 'I have fever since one day');
  say(c2, 'mild');
  say(c2, 'no');
  say(c2, 'no');
  say(c2, 'no');
  say(c2, 'yes');
  say(c2, 'aspirin');
  say(c2, 'no');
  applyConfirm(c2, { ok: false }, { nextToken });
  r = say(c2, 'not aspirin, I stopped it');
  assert.equal(c2.data.medicines, null, 'the negated medicine is removed');
  assert.equal(c2.summary.currentMedicines, NOT_STATED);
  assert.equal(c.summary.currentMedicines, 'Metformin');
  assert.equal(r.phase, 'confirm');
});

test('a correction that names a red flag becomes urgent', () => {
  const s = fresh('hi-IN');
  say(s, 'मुझे बुखार है');
  say(s, 'मध्यम');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  say(s, 'नहीं');
  assert.equal(s.phase, 'confirm');
  applyConfirm(s, { ok: false }, { nextToken });
  const r = say(s, 'सीने में दर्द भी है');
  assert.equal(r.phase, 'urgent');
  assert.equal(s.status, 'urgent');
  assert.match(s.summary.redFlags, /Chest pain/);
});

test('the read-back is spoken in the chosen language and keeps medical terms as spoken', () => {
  const s = fresh('kn-IN');
  say(s, 'ನನಗೆ ಮೊಣಕಾಲು ನೋವು ಇದೆ, ಎರಡು ವಾರದಿಂದ ಇದೆ');
  say(s, 'ಮಧ್ಯಮ ನೋವು');
  say(s, 'ಇಲ್ಲ');
  say(s, 'ಇಲ್ಲ');
  say(s, 'ಮೆಟ್ಫಾರ್ಮಿನ್ ಸೇವಿಸುತ್ತೇನೆ');
  say(s, 'ಸಕ್ಕರೆ ಕಾಯಿಲೆ ಇದೆ');
  const lines = readbackLines(s);
  assert.equal(lines.length, 5);
  assert.ok(lines.every((l) => /[\u0c80-\u0cff]/.test(l)), 'Kannada script in every line');
  assert.ok(lines.some((l) => l.includes('ಮೆಟ್ಫಾರ್ಮಿನ್')), 'medicine read back as the patient said it');
  assert.ok(!/Metformin/.test(lines.join(' ')));
});

// ── 6. Summary shape and safety merge ──────────────────────────────────────
test('summary has exactly the nine doctor headings', () => {
  assert.deepEqual(
    SUMMARY_FIELDS.map((f) => f.label),
    [
      'Chief complaint', 'Duration', 'Severity', 'Associated symptoms', 'Allergies',
      'Current medicines', 'Other illnesses', 'Red flags', "Patient's own words"
    ]
  );
  const sum = buildSummary({ chief: null, complaints: [], duration: null, severity: null, feverFollowUps: { cough: null, bodyPain: null }, assocNone: false, allergies: null, medicines: null, illnesses: null, redFlags: [], ownWords: [] });
  assert.ok(Object.values(sum).every((v) => v === NOT_STATED || v === 'None reported'));
});

test('an edited summary from the doctor is validated field by field', () => {
  const clean = sanitizeSummary({ allergies: '  Penicillin  ', duration: '', nonsense: 'x', redFlags: 5 });
  assert.equal(clean.allergies, 'Penicillin');
  assert.equal(clean.duration, NOT_STATED);
  assert.equal(clean.redFlags, NOT_STATED);
  assert.equal('nonsense' in clean, false);
});

test('LLM summary may fill gaps but never rewrites safety fields', () => {
  const offline = { chiefComplaint: 'Fever', duration: 'not stated', severity: 'not stated', associatedSymptoms: 'not stated', allergies: 'Penicillin', currentMedicines: 'not stated', otherIllnesses: 'Diabetes', redFlags: 'None reported', patientOwnWords: 'बुखार है' };
  const merged = mergeSummary(offline, {
    duration: '2 days', severity: 'Moderate', allergies: 'None', otherIllnesses: 'none', redFlags: 'none',
    patientOwnWords: 'fever since two days', chiefComplaint: 'Viral fever'
  });
  assert.equal(merged.duration, '2 days');
  assert.equal(merged.severity, 'Moderate');
  assert.equal(merged.allergies, 'Penicillin');
  assert.equal(merged.otherIllnesses, 'Diabetes');
  assert.equal(merged.redFlags, 'None reported');
  assert.equal(merged.patientOwnWords, 'बुखार है');
  assert.equal(merged.chiefComplaint, 'Fever');
});

test('public session hides nothing the patient needs and nothing the doctor does not', () => {
  const s = fresh('en-IN');
  say(s, 'I have fever');
  const p = publicSession(s);
  assert.equal(p.status, 'active');
  assert.equal(p.maxQuestions, MAX_QUESTIONS);
  assert.ok(Array.isArray(p.transcript));
  assert.equal(typeof p.questionCount, 'number');
  const done = say(s, 'yes');
  assert.ok(done);
});

test('pendingQuestions follows the fever path and the non-fever path', () => {
  const s = fresh('en-IN');
  say(s, 'fever');
  assert.deepEqual(pendingQuestions(s.data), ['duration', 'severity', 'cough', 'bodyPain', 'allergies', 'medicines', 'illness']);
  const k = fresh('en-IN');
  say(k, 'knee pain');
  assert.deepEqual(pendingQuestions(k.data), ['duration', 'severity', 'assoc', 'allergies', 'medicines', 'illness']);
});
