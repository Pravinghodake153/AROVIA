// Optional LLM understanding (OpenAI-compatible chat completions API).
//
// AROVIA works fully without this module: the offline engine handles every
// turn. When LLM_API_KEY is set, one call is made per patient turn to
// understand free speech in any Indian language, and one call when the
// intake is confirmed to write the doctor's summary. Any failure (no key,
// network, timeout, bad JSON) silently falls back to the offline result.

const SUMCOMPLAINTS =
  'fever, cough, cold, headache, bodyPain, kneePain, jointPain, backPain, stomachPain, vomiting, looseStools, dizziness, weakness, rash, throatPain, toothache, earPain, urineProblems';

const EXTRACT_SYSTEM = `You are the language-understanding part of AROVIA, a voice intake assistant used in Indian outpatient clinic waiting rooms. You NEVER diagnose, NEVER suggest or name a medicine to take, and NEVER give medical advice.
The patient speaks any Indian language, often code-mixed (for example "bukhaar hai since two days" or "ನನಗೆ headache ಇದೆ"). From the patient's LAST UTTERANCE ONLY, extract facts the patient actually stated. Never infer, guess or complete anything.
Return ONLY a JSON object with exactly these keys:
{"complaints":[{"id":"fever","label":"Fever","raw":"bukhaar"}],"duration":{"n":2,"unit":"day"} or null,"severity":"mild"|"medium"|"severe" or null,"allergies":{"status":"yes"|"none","text":"penicillin"} or null,"medicines":{"status":"yes"|"none","items":["Metformin 500 mg"]} or null,"illnesses":{"status":"yes"|"none","items":["Diabetes"]} or null,"redFlags":["chestPain"|"breathlessness"|"bleeding"|"unconscious"],"yesNo":"yes"|"no" or null,"request":"diagnosis"|"medicine" or null}
Rules: complaint ids must come from this list: ${SUMCOMPLAINTS}. If the complaint is not in the list use id "other" and a short English label. Use English labels. duration unit is one of hour, day, week, month, year. redFlags is [] unless the patient reports chest pain, breathlessness, heavy bleeding or unconsciousness NOW. yesNo is set only when the whole utterance is a bare yes or no. request is set only when the patient asks for a diagnosis ("what do I have?") or asks which medicine to take. Values the patient did not mention must be null or [].`;

const SUMMARY_SYSTEM = `You write the doctor's handoff summary for AROVIA, a voice intake assistant in an Indian outpatient clinic. You are NOT the doctor: you never diagnose, never interpret, never add a medicine or a disease that is not in the intake data.
Return ONLY a JSON object with exactly these nine string fields, in simple clinical English, each at most 40 words: "chiefComplaint", "duration", "severity", "associatedSymptoms", "allergies", "currentMedicines", "otherIllnesses", "redFlags", "patientOwnWords".
Rules: use exactly "not stated" (lower case) for anything the data does not contain. Copy allergies, medicines, illnesses and red flags from the data word for word; never turn an absence into "none" unless the data says none. "patientOwnWords" is a short verbatim quote (max 25 words) of the patient's opening complaint in the original language. severity is Mild, Medium or Severe.`;

function parseJson(text) {
  if (!text) return null;
  let s = String(text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(s);
  } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

export function createLLM(env = process.env, { timeoutMs = 12000 } = {}) {
  const apiKey = env.LLM_API_KEY || '';
  const baseUrl = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = env.LLM_MODEL || 'gpt-4o-mini';
  const enabled = Boolean(apiKey);

  async function chat(system, user) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const doCall = (extra) =>
        fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user }
            ],
            ...extra
          }),
          signal: controller.signal
        });
      let res = await doCall({ response_format: { type: 'json_object' } });
      if (res.status === 400) res = await doCall();
      if (!res.ok) return null;
      const body = await res.json();
      return body?.choices?.[0]?.message?.content || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    enabled,
    model,
    status: enabled ? 'online' : 'offline',
    // One call per patient turn.
    async extract(text, lang, slot) {
      if (!enabled || !text.trim()) return null;
      const user = `Language: ${lang}\nQuestion being answered: ${slot}\nPatient utterance: ${text.trim().slice(0, 500)}`;
      return parseJson(await chat(EXTRACT_SYSTEM, user));
    },
    // One call for the final summary.
    async summarize(data, transcript) {
      if (!enabled) return null;
      const user = `Intake data (JSON): ${JSON.stringify(data).slice(0, 6000)}\nTranscript: ${JSON.stringify(transcript.map((l) => l.text)).slice(0, 3000)}`;
      return parseJson(await chat(SUMMARY_SYSTEM, user));
    }
  };
}

// Safety merge: the LLM summary may improve wording, but the fields that
// protect the patient (allergies, medicines, illnesses, red flags) keep the
// deterministic offline values.
export function mergeSummary(offline, llm) {
  if (!llm || typeof llm !== 'object') return offline;
  const out = { ...offline };
  for (const key of ['chiefComplaint', 'duration', 'severity', 'associatedSymptoms']) {
    const v = typeof llm[key] === 'string' ? llm[key].trim() : '';
    if (v && out[key] === 'not stated') out[key] = v.slice(0, 400);
  }
  const own = typeof llm.patientOwnWords === 'string' ? llm.patientOwnWords.trim() : '';
  if (own && out.patientOwnWords === 'not stated') out.patientOwnWords = own.slice(0, 400);
  return out;
}
