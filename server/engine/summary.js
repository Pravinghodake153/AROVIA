// Builds the nine-field English summary the doctor reads before the
// consultation. Every missing field is written as "not stated" so the doctor
// never mistakes silence for a negative finding.

import { NOT_STATED, SUMMARY_FIELDS } from '../../shared/constants.js';
import { formatDurationEn } from './extract.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function buildSummary(data) {
  const chief = data.chief
    ? data.chief.label
    : data.redFlags.length
      ? cap(data.redFlags.map((r) => r.label.toLowerCase()).join(', '))
      : null;
  const others = data.complaints.filter((c) => !data.chief || c.id !== data.chief.id).map((c) => c.label);

  const associated = [];
  for (const o of others) associated.push(o);
  if (data.feverFollowUps.cough === 'no') associated.push('Cough: no');
  if (data.feverFollowUps.bodyPain === 'no') associated.push('Body pain: no');

  const allergies = data.allergies
    ? data.allergies.status === 'none'
      ? 'None'
      : `Yes — ${data.allergies.text.trim() || 'details not stated'}`
    : NOT_STATED;

  const medicines = data.medicines
    ? data.medicines.status === 'none'
      ? 'None'
      : data.medicines.items.join('; ') || 'Yes — names not stated'
    : NOT_STATED;

  const illnesses = data.illnesses
    ? data.illnesses.status === 'none'
      ? 'None'
      : data.illnesses.items.map((i) => i.label).join(', ') || 'Yes — details not stated'
    : NOT_STATED;

  const redFlags = data.redFlags.length
    ? `${data.redFlags.map((r) => r.label).join(', ')} — URGENT, nurse alerted at intake`
    : 'None reported';

  const ownWords = data.ownWords.join(' / ').trim();

  const summary = {
    chiefComplaint: chief || NOT_STATED,
    duration: formatDurationEn(data.duration) || NOT_STATED,
    severity: data.severity ? cap(data.severity) : NOT_STATED,
    associatedSymptoms: associated.length ? associated.join('; ') : data.assocNone ? 'None reported' : NOT_STATED,
    allergies,
    currentMedicines: medicines,
    otherIllnesses: illnesses,
    redFlags,
    patientOwnWords: ownWords ? (ownWords.length > 400 ? `${ownWords.slice(0, 397)}…` : ownWords) : NOT_STATED
  };
  return summary;
}

// Count of fields the patient never talked about (drives the "assist" flag).
export function notStatedCount(summary) {
  return SUMMARY_FIELDS.filter((f) => summary[f.key] === NOT_STATED).length;
}

// Validate an edited summary coming from the doctor's Edit form.
export function sanitizeSummary(input) {
  const out = {};
  for (const f of SUMMARY_FIELDS) {
    const v = typeof input?.[f.key] === 'string' ? input[f.key].trim() : '';
    out[f.key] = v ? v.slice(0, 1000) : NOT_STATED;
  }
  return out;
}
