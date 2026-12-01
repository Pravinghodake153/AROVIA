# AROVIA — Articulate Your Symptoms Before the Consultation

> ***Sehat ki baat, AROVIA ke saath.***  
> A **multilingual, voice-first clinical intake concierge** engineered for high-volume Indian Outpatient Departments (OPDs).

While patients wait in line, AROVIA converses naturally in their native tongue—gathering structured clinical context through brief, empathetic follow-up prompts and distilling the dialogue into a **concise, nine-field English clinical dossier** that a physician can assimilate in **under 20 seconds**.

AROVIA is strictly an intake and triage companion: **it never diagnoses conditions and never prescribes or recommends medication.**

Built for the **Scaler × Wispr Flow “India Runs on Voice” Hackathon** *(Healthcare Track)*.

---

## Quickstart & Deployment

### Containerized Deployment (Docker)
Zero configuration, zero API keys, and no `.env` file required:

```bash
docker compose up --build
# Patient Intake Interface : http://localhost:3000
# Physician Triage Queue   : http://localhost:3000/doctor
```

### Native Execution (Node.js 20+)

```bash
npm install
npm run build
npm start          # Serves the compiled SPA and REST API on port 3000
```

### Local Development
`npm run dev` launches the backend API server on `:3000` alongside the Vite hot-reload dev server on `:5173`.

### Zero-Key Architecture & Optional LLM Enhancement
AROVIA boots out-of-the-box with **no secret credentials**. To enable optional linguistic refinement via an external LLM, duplicate `.env.example` as `.env` and configure `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` (compatible with any OpenAI-style `/chat/completions` endpoint). When unconfigured, the deterministic offline engine operates seamlessly (`GET /api/config` reports `keyNotSet: true`) with full clinical functionality intact.

---

## Clinical Intake Workflow

1. **Vernacular Selection** — The patient chooses from five prominent language tiles: **Kannada, Hindi, Tamil, Telugu, or Indian English**.
2. **Guided Consent & Opening Prompt** — AROVIA delivers a spoken greeting, captures one-tap informed consent, and invites the patient: *“Please tell me what you have a problem with.”*
3. **Adaptive Follow-Up Dialogue** — The engine poses one concise question at a time—covering duration, severity, allergies, active medications, comorbidities, and (for febrile presentations) associated cough or myalgia—capped at **8 questions**.
4. **Bidirectional Read-Back Verification** — The structured summary is narrated back in the patient’s chosen language. Confirming *“Yes”* issues a queue token; selecting *“No”* prompts *“What should I change?”* and dynamically revises the record.
5. **Priority-Sorted Physician Queue (`/doctor`)** — Cases surface immediately in the doctor’s dashboard—**urgent presentations prioritized at the top**—organized across nine standardized clinical headings:
   - **Chief complaint** · **Duration** · **Severity** · **Associated symptoms** · **Allergies** · **Current medicines** · **Other illnesses** · **Red flags** · **Patient’s own words**
   - Includes one-click **Reviewed** sign-off and inline **Edit** capabilities.

Three representative demo patients (febrile illness, diabetic knee pain, and urgent chest pain) are pre-seeded so the triage queue is immediately demonstrable. Disable seeding with `SEED_DEMO_PATIENTS=0` or restore the baseline cohort anytime via `POST /api/demo/reset`.

**Accessibility & Fallback:** Every prompt renders large tactile quick-reply chips alongside a **“Type instead”** input, ensuring the entire intake workflow remains effortless even without a microphone or external API key.

---

## Clinical Safety Guardrails

- **Immediate Red-Flag Escalation** — Detection of critical warning signs (*chest pain, breathlessness, heavy bleeding, or unconsciousness*) in any of the five supported languages halts questioning instantly, displays **“Tell the nurse now”**, and elevates the case to **URGENT**.
- **Strict Epistemic Integrity (“Not Stated” vs. “None”)** — Unmentioned clinical attributes are never fabricated as *“none”*; both omissions and uncertain responses (*“I don't know / pata nahi”*) are faithfully recorded as **“not stated”**.
- **Verbatim Narrative Preservation** — The patient’s unedited words are preserved alongside the structured clinical fields to prevent loss of nuance.
- **Non-Diagnostic Boundary** — Inquiries requesting a diagnosis or prescription are gracefully deferred to the attending physician.
- **Additive-Only LLM Constraint** — When an optional LLM is enabled, it may only *enrich* or *add* extracted findings; it is strictly prohibited from overwriting an allergy or medication entry with *“none”*.

---

## Verification & Quality Assurance

Both verification suites execute deterministically without any external API keys:

```bash
npm test               # 48 unit tests (extraction engine, dialogue state, queue, LLM mock)
node scripts/smoke.mjs # 33 end-to-end integration checks against a live server on port 3987
```

---

## Repository Architecture

```text
server/index.js         HTTP server: static asset delivery + JSON API (port 3000)
server/store.js         In-memory session state, priority triage queue, and operational metrics
server/seed.js          Pre-configured clinical demo cohort
server/engine/          lexicon.js, extract.js, dialogue.js, summary.js, llm.js
shared/                 constants.js (supported languages, summary schema), phrases.js (5 languages)
src/                    React SPA: App.jsx (patient intake + /doctor), lib/speech.js, lib/api.js
dist/                   Pre-compiled frontend bundle (served by the Docker image)
test/                   Automated node --test suites
scripts/                dev.mjs (local orchestrator), smoke.mjs (E2E verification)
```

---

## REST API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service liveness check and active engine mode |
| `GET` | `/api/config` | Supported languages, question ceiling, and `keyNotSet` status |
| `POST` | `/api/session` | Initialize a new patient intake session (`{ lang }`) |
| `POST` | `/api/session/:id/turn` | Submit a patient response (voice transcript, quick-reply chip, or text) |
| `POST` | `/api/session/:id/confirm` | Confirm read-back summary (`yes` / `no`) or submit a correction |
| `POST` | `/api/session/:id/nurse` | Trigger immediate nurse escalation |
| `GET` | `/api/doctor/queue` | Retrieve priority-sorted triage queue and operational metrics |
| `GET` | `/api/doctor/patient/:id` | Fetch full nine-field clinical summary and verbatim transcript |
| `POST` | `/api/doctor/patient/:id/reviewed` | Mark a patient record as reviewed by the physician |
| `POST` | `/api/doctor/patient/:id/edit` | Persist physician edits to a patient summary |
| `POST` | `/api/demo/reset` | Restore the baseline demo patient cohort |

---

## Known Limitations

- **Browser Speech Dependencies** — Speech-to-text and text-to-speech rely on the browser’s native Web Speech API; fidelity varies by platform (Chrome on Android/Desktop offers optimal support, while unsupported browsers gracefully fall back to typed input).
- **Deterministic Offline Lexicon** — Without an external LLM, extraction relies on a curated lexicon and rule-based parser, which may miss regional dialects or heavily degraded audio in noisy environments.
- **Ephemeral Storage** — Sessions and queue records reside in memory and reset upon server restart.
- **Pre-Clinical Prototype** — Built as a hackathon prototype; not yet validated in live clinical trials or production hospital workflows.
