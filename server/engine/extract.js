// Turns one patient utterance into structured intake data, fully offline.
// Works across English, Hindi, Kannada, Tamil, Telugu and code-mixed speech.

import {
  normalize,
  RED_FLAGS,
  COMPLAINTS,
  ILLNESSES,
  BENIGN,
  MEDICINES,
  MED_GENERIC,
  MED_STOP,
  ALLERGY,
  ALLERGY_DETAIL_CUE,
  NEGATION,
  UNCERTAIN,
  BARE_YES,
  BARE_NO,
  REQUEST_CUE,
  MED_TOPIC,
  DIAG_TOPIC,
  SEVERITY_STRONG,
  SEVERITY_WEAK,
  NUMBER_WORDS,
  FILLERS,
  UNITS,
  AGE_WORDS,
  TIME_MARKERS,
  DOSE_RE,
  FREQ,
  CLAUSE_SPLIT
} from './lexicon.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ── Duration ───────────────────────────────────────────────────────────────
function parseNumberToken(tok) {
  const m = tok.match(/^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/);
  if (m) return m[2] ? { n: Number(m[1]), n2: Number(m[2]) } : { n: Number(m[1]) };
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tok)) return { n: NUMBER_WORDS[tok] };
  return null;
}

function matchUnit(tok) {
  if (!tok) return null;
  for (const u of UNITS) {
    if (u.latin.includes(tok)) return u.unit;
    if (u.roots.some((r) => tok.startsWith(r))) return u.unit;
  }
  return null;
}

// "since two days", "3 ದಿನಗಳಿಂದ", "2-3 din se", "ஒரு வாரமாக", "since yesterday"
export function parseDuration(text) {
  const t = normalize(text)
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/[,.;!?।]/g, ' ');
  if (!t) return null;
  const tokens = t.split(' ').filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const num = parseNumberToken(tokens[i]);
    if (!num) continue;
    let j = i + 1;
    while (j < tokens.length && FILLERS.has(tokens[j])) j++;
    let unit = matchUnit(tokens[j]);
    // "तीन साल की उम्र", "60 years old": an age, not a duration.
    if (unit === 'year' && (AGE_WORDS.test(t) || tokens.slice(j + 1, j + 3).some((tk) => tk && AGE_WORDS.test(tk)))) continue;
    if (!unit) {
      // "two and a half days"
      if (tokens[j] === 'and' && tokens[j + 1] === 'a' && tokens[j + 2] === 'half') {
        unit = matchUnit(tokens[j + 3]);
        if (unit) return { n: num.n + 0.5, unit };
      }
      continue;
    }
    const dur = { n: num.n, unit };
    if (num.n2 !== undefined) dur.n2 = num.n2;
    return dur;
  }
  // "a week", "ಒಂದು ವಾರ" is covered above; articles like "a" alone:
  for (let i = 0; i < tokens.length; i++) {
    if ((tokens[i] === 'a' || tokens[i] === 'an') && matchUnit(tokens[i + 1])) {
      return { n: 1, unit: matchUnit(tokens[i + 1]) };
    }
  }
  for (const m of TIME_MARKERS) {
    if (m.re.test(t)) return m.days === 0 ? { n: 1, unit: 'day', today: true } : { n: m.days, unit: 'day' };
  }
  return null;
}

export function formatDurationEn(dur) {
  if (!dur) return null;
  if (dur.today) return 'Since today';
  const range = dur.n2 !== undefined;
  const n = dur.n;
  const label = (word) => (range ? `${n}–${dur.n2} ${word}${dur.n2 === 1 ? '' : 's'}` : `${n} ${word}${n === 1 ? '' : 's'}`);
  switch (dur.unit) {
    case 'hour':
      return label('hour');
    case 'day':
      return label('day');
    case 'week':
      return `${label('week')}${range ? '' : n === 1 ? ' (~7 days)' : ` (~${n * 7} days)`}`;
    case 'month':
      return `${label('month')}${range ? '' : n === 1 ? ' (~30 days)' : ` (~${n * 30} days)`}`;
    case 'year':
      return label('year');
    default:
      return null;
  }
}

// ── Severity ───────────────────────────────────────────────────────────────
// strict = true outside the severity question: only unambiguous words count,
// so "very thank you" never becomes "severe".
export function classifySeverity(text, { strict = false } = {}) {
  const t = normalize(text);
  const tables = strict ? [SEVERITY_STRONG] : [SEVERITY_STRONG, SEVERITY_WEAK];
  for (const table of tables) {
    for (const level of ['mild', 'severe', 'medium']) {
      if (table[level] && table[level].test(t)) return level;
    }
  }
  return null;
}

// ── Requests for diagnosis or medicine ─────────────────────────────────────
const GENERIC_HELP =
  /\bwhat (should|can|do) i (do|take|eat|use|drink)\b|what to do\b|क्या करूँ|क्या करूं|क्या खाऊँ|क्या खाऊं|क्या लूँ|क्या हो (गया|रहा)|मुझे क्या|ಏನು ಮಾಡಬೇಕು|ನನಗೆ ಏನು|என்ன செய்யணும்|எனக்கு என்ன|ఏం చేయాలి|నాకు ఏం/;
const STRONG_CUE =
  /can you|could you|please|should i|shall i|can i|do i have|tell me|give me|suggest|prescribe|recommend|is it|चाहिए|बताइए|दीजिए|ಹೇಳಿ|ಕೊಡಿ|சொல்லுங்க|கொடுங்க|చెప్పండి|ఇవ్వండి|வேணும்|కావాలి|ಬೇಕು|क्या|कौन|\?/;

export function detectRequest(text) {
  const t = normalize(text).toLowerCase();
  if (!t) return null;
  const cue = REQUEST_CUE.test(t);
  const words = t.split(' ').length;
  const questionLike = STRONG_CUE.test(t) || words <= 6;
  if (cue && questionLike) {
    if (MED_TOPIC.test(t)) return 'medicine';
    if (DIAG_TOPIC.test(t)) return 'diagnosis';
  }
  if (GENERIC_HELP.test(t)) return 'diagnosis';
  return null;
}

// ── Utterance analysis ─────────────────────────────────────────────────────
export function splitClauses(text) {
  return normalize(text)
    .split(CLAUSE_SPLIT)
    .map((s) => s.trim())
    .filter(Boolean);
}

const SUBJECT_PREFIX =
  /^(i|im|i'm|i am|main|me|mera|meri|mujhe|merako|मैं|मुझे|मेरा|मेरी|नानು|ನಾನು|ನನಗೆ|நான்|எனக்கு|నేను|నాకు)\s+/i;
const VERB_FILLER =
  /\b(am allergic to|allergic to|have allergy to|allergy to|allergic|allergy|i have|i take|i am taking|take|taking|have|having|had|the|a|an|my|some|there is|is of|since|for)\b|लेत[aeiीेा]\s*(ह[ूु]ँ?|है|हूं|रह[ाीे]\s*ह[ूु]ँ)|खात[aeiीेा]\s*(ह[ूु]ँ?|है|हूं)|पीत[aeiीेा]\s*(ह[ूु]ँ?|है|हूं)|सेवन\s*कर|ಇದೆ|ಸೇವಿಸು|ತೆಗೆದುಕೊಳ್ಳು|ಕುಡಿಯು|இருக்கு|எடுத்து|சாப்பிடு|குடிக்க|ఉన్నాయి|వాడు|తీసుకుం|సేవిస్తు/g;

export function cleanClause(clause) {
  return clause
    .replace(SUBJECT_PREFIX, '')
    .replace(VERB_FILLER, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,;!?।]+$/, '');
}

function doseInfo(clause) {
  const parts = [];
  const dose = clause.match(DOSE_RE);
  if (dose) parts.push(dose[0].replace(/\s+/g, ' '));
  for (const [re, label] of FREQ) {
    if (re.test(clause)) parts.push(label);
  }
  return parts;
}

// Is the phrase at `m` in `clause` being denied ("no chest pain", "सीने में दर्द
// नहीं है") rather than reported? Only a negation right next to the phrase
// counts, and a phrase that is itself negative ("not able to breathe",
// "सांस नहीं आ रही") is never a denial.
export function isDenial(clause, m) {
  if (NEGATION.test(m[0]) || UNCERTAIN.test(clause)) return false;
  const before = clause.slice(0, m.index).trim().split(/\s+/).filter(Boolean).slice(-3).join(' ');
  const after = clause.slice(m.index + m[0].length).trim().split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
  return NEGATION.test(before) || NEGATION.test(after);
}

export function analyze(text, ctx = {}) {
  const t = normalize(text);
  // Indic scripts have no case, so lower-casing only affects Latin words.
  const tl = t.toLowerCase();
  const out = {
    text: t,
    redFlags: [],
    complaints: [],
    duration: null,
    severity: null,
    allergies: null,
    medicines: null,
    illnesses: null,
    yesNo: null,
    request: null,
    feverFollowUps: { cough: null, bodyPain: null }
  };
  if (!t) return out;

  const clauses = splitClauses(tl);
  const origClauses = splitClauses(t);

  // Red flags run on every utterance. A denied phrase ("no chest pain",
  // "सीने में दर्द नहीं है") is skipped; anything else counts.
  for (const flag of RED_FLAGS) {
    for (const clause of clauses) {
      const m = clause.match(flag.re);
      if (!m) continue;
      if (!isDenial(clause, m)) {
        out.redFlags.push({ id: flag.id, label: flag.label, native: flag.native, raw: m[0] });
        break;
      }
    }
  }

  // Complaints: the first one spoken is the chief complaint.
  const found = [];
  for (const c of COMPLAINTS) {
    const m = tl.match(c.re);
    if (!m) continue;
    // Denied in every clause where it is mentioned ("no fever, only cough").
    const mentions = clauses.filter((cl) => c.re.test(cl));
    if (mentions.length && mentions.every((cl) => isDenial(cl, cl.match(c.re)))) continue;
    found.push({ id: c.id, label: c.label, native: c.native, raw: m[0], index: m.index });
  }
  found.sort((a, b) => a.index - b.index);
  out.complaints = found.map(({ index, ...rest }) => rest);
  if (found.some((f) => f.id === 'cough')) out.feverFollowUps.cough = 'yes';
  if (found.some((f) => f.id === 'bodyPain')) out.feverFollowUps.bodyPain = 'yes';

  out.duration = parseDuration(t);
  out.severity = classifySeverity(t, { strict: ctx.pendingSlot !== 'severity' });

  // Allergies, medicines and illnesses: clause by clause, with polarity.
  let allergyNeg = false;
  let medNeg = false;
  let illnessNeg = false;
  const medItems = [];
  const illnessItems = [];
  for (const [ci, clause] of clauses.entries()) {
    const shown = origClauses[ci] || clause;
    const neg = NEGATION.test(clause) && !UNCERTAIN.test(clause);
    if (ALLERGY.test(clause)) {
      if (neg) allergyNeg = true;
      else out.allergies = { status: 'yes', text: cleanClause(shown) || '' };
    } else if (ctx.pendingSlot === 'allergies' && !neg && ALLERGY_DETAIL_CUE.test(clause)) {
      out.allergies = { status: 'yes', text: cleanClause(shown) || shown };
    }
    // Named medicine. The patient's own word (डोलो, dolo) is kept next to the
    // generic name; a negated clause ("Dolo नहीं लेता") drops the medicine.
    const named = MEDICINES.flatMap(([name, re]) => {
      const m = shown.toLowerCase().match(re);
      return m ? { name, spoken: shown.slice(m.index, m.index + m[0].length) } : [];
    });
    if (named.length && !neg && !MED_STOP.test(clause)) {
      const info = doseInfo(clause);
      for (const { name, spoken } of named) {
        const parts = [spoken.toLowerCase() !== name.toLowerCase() ? spoken : '', ...info].filter(Boolean);
        const entry = parts.length ? `${name} (${parts.join(', ')})` : name;
        if (!medItems.includes(entry)) medItems.push(entry);
      }
    } else if (MED_GENERIC.test(clause)) {
      if (neg || MED_STOP.test(clause)) medNeg = true;
      else {
        const item = cleanClause(shown) || shown;
        if (!medItems.includes(item)) medItems.push(item);
      }
    }
    if (ILLNESSES.some((i) => i.re.test(clause))) {
      if (neg) illnessNeg = true;
      else if (!(BENIGN.test(clause) && !neg)) {
        for (const ill of ILLNESSES) {
          if (ill.re.test(clause) && !illnessItems.some((x) => x.id === ill.id)) {
            illnessItems.push({ id: ill.id, label: ill.label, native: ill.native });
          }
        }
      }
    }
  }
  if (medItems.length) out.medicines = { status: 'yes', items: medItems };
  else if (medNeg) out.medicines = { status: 'none', items: [] };
  if (illnessItems.length) out.illnesses = { status: 'yes', items: illnessItems };
  else if (illnessNeg) out.illnesses = { status: 'none', items: [] };
  if (allergyNeg && !out.allergies) out.allergies = { status: 'none', text: '' };

  // Asked "which medicine?" or "which illness?", a name we do not know is still
  // a name: keep the patient's words for the doctor rather than dropping them.
  const bareAnswer = BARE_YES.test(tl) || BARE_NO.test(tl);
  const unknownName = () => {
    const item = cleanClause(t);
    return item && !NEGATION.test(item) && !out.request ? item : '';
  };
  if (!out.medicines && !medNeg && !bareAnswer && ['medicines', 'medicineDetail'].includes(ctx.pendingSlot)) {
    const item = unknownName();
    if (item) out.medicines = { status: 'yes', items: [item.slice(0, 80)] };
  }
  if (!out.illnesses && !illnessNeg && !bareAnswer && ctx.pendingSlot === 'illness') {
    const item = unknownName();
    if (item) out.illnesses = { status: 'yes', items: [{ id: 'other', label: cap(item.slice(0, 60)), native: { en: item.slice(0, 60) } }] };
  }

  if (BARE_YES.test(tl)) out.yesNo = 'yes';
  else if (BARE_NO.test(tl)) out.yesNo = 'no';
  if (!out.yesNo) out.request = detectRequest(t);
  return out;
}

// Comma list helper for the English summary.
export function joinList(items) {
  const list = items.filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
