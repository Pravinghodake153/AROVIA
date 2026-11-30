# AROVIA — Speak before you see the doctor

**Sehat ki baat, AROVIA ke saath.** A voice-first patient intake assistant for Indian OPDs.
The patient talks in their own language while they wait; AROVIA asks a few short follow-up
questions and writes a nine-field English summary the doctor can read in under 20 seconds.
AROVIA never diagnoses and never suggests medicine.

Built for the **Scaler × Wispr Flow “India Runs on Voice” hackathon** (Healthcare track).

## Run it

**Docker (one command, no keys, no `.env` file):**

```bash
docker compose up --build
# open http://localhost:3000        (patient intake)
# open http://localhost:3000/doctor (doctor queue)
```

**Without Docker (Node 20+):**

```bash
npm install
npm run build
npm start          # serves the built app and the API on port 3000
```

**Development:** `npm run dev` starts the API on `:3000` and Vite on `:5173`.

The app starts with **no secret keys**. Copy `.env.example` to `.env` only if you want the
optional LLM polish: set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` (any OpenAI-compatible
`/chat/completions` endpoint). Without a key the engine runs fully offline
(`GET /api/config` reports `keyNotSet: true`) and nothing is degraded except summary phrasing.

## How the demo works

1. Patient picks one of five large language buttons: Kannada, Hindi, Tamil, Telugu, Indian English.
2. Spoken greeting, one-tap consent, then: “Please tell me what you have a problem with.”
3. AROVIA asks one short question at a time (duration, severity, allergies, current medicines,
   other illnesses, and for fever also cough and body pain). Maximum 8 questions.
4. The summary is read back in the patient's language. “Yes” finishes and shows the token number;
   “No” asks *What should I change?* and updates the summary.
5. The patient appears in the doctor queue at `/doctor` — urgent cases first — with the summary
   under the headings Chief complaint, Duration, Severity, Associated symptoms, Allergies,
   Current medicines, Other illnesses, Red flags, Patient's own words, plus **Reviewed** and **Edit**.

Three demo patients (fever, diabetic knee pain, urgent chest pain) are pre-loaded so the queue is
never empty. Remove them with `SEED_DEMO_PATIENTS=0` or `POST /api/demo/reset` to restore them.

**No microphone or no API key?** Every question also shows large tap buttons, and “Type instead”
accepts typed text, so the full intake can be completed without speech.

## Safety rules in the engine

- Red flags (chest pain, breathlessness, heavy bleeding, unconsciousness) in any of the five
  languages stop the questions immediately, show **“Tell the nurse now”**, and mark the patient URGENT.
- Anything the patient did not say is written as **“not stated”**, never as “none”.
  “I don't know / pata nahi” also stays “not stated”.
- The patient's own words are kept in the summary next to the structured fields.
- If the patient asks for a diagnosis or medicine, AROVIA says the doctor will help with that.
- An optional LLM may only *add* findings; it can never turn an allergy or medicine into “none”.

## Checks

```bash
npm test              # 48 unit tests (engine, dialogue, queue, LLM mock)
node scripts/smoke.mjs # 33 end-to-end checks against a real server on port 3987
```

Both run without any API key.

## Project layout

```
server/index.js         HTTP server: static files + JSON API (port 3000)
server/store.js         in-memory sessions, queue, metrics
server/seed.js          three demo patients
server/engine/          lexicon.js, extract.js, dialogue.js, summary.js, llm.js
shared/                 constants.js (languages, summary fields), phrases.js (5 languages)
src/                    React SPA: App.jsx (patient flow + /doctor), lib/speech.js, lib/api.js
dist/                   prebuilt front-end (used by the Docker image)
test/                   node --test suites
scripts/                dev.mjs, smoke.mjs
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | liveness + engine mode |
| GET | `/api/config` | languages, max questions, `keyNotSet` |
| POST | `/api/session` | start a session `{ lang }` |
| POST | `/api/session/:id/turn` | one patient answer (voice, chip or typed) |
| POST | `/api/session/:id/confirm` | read-back yes / no + correction |
| POST | `/api/session/:id/nurse` | call the nurse |
| GET | `/api/doctor/queue` | queue (urgent first) + metrics |
| GET | `/api/doctor/patient/:id` | full summary + transcript |
| POST | `/api/doctor/patient/:id/reviewed` | mark reviewed |
| POST | `/api/doctor/patient/:id/edit` | doctor edits the summary |
| POST | `/api/demo/reset` | restore demo patients |

## Known limits (honest)

- Speech recognition and text-to-speech use the browser's Web Speech API, so voice quality depends
  on the browser/device (Chrome/Android works best; other browsers fall back to typing).
- The offline engine is a lexicon and rule system, so dialects and very noisy rooms will be missed.
- Sessions are in memory: they reset when the server restarts.
- Not yet tested with real patients or in a real clinic workflow.
