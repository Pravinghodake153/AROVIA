// Documentation page (/documentation): explains the OPD problem AROVIA solves,
// how the voice-first architecture works, and how safety is enforced.

import React from 'react';

function DocIcon({ d }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function Documentation() {
  return (
    <div className="screen doc-page">
      <header className="doc-hero">
        <div className="brand sm">AROVIA</div>
        <h1 className="title">How AROVIA Solves Busy Indian OPD Intake</h1>
        <p className="sub">
          Sehat Ki Baat, AROVIA Ke Saath — voice-first patient intake in Kannada, Hindi, Tamil, Telugu, and Indian English.
        </p>
        <div className="row">
          <a className="btn primary" href="/">Try patient intake</a>
          <a className="btn" href="/doctor">Open doctor queue</a>
        </div>
      </header>

      <section className="doc-grid">
        <article className="doc-card">
          <div className="doc-head">
            <DocIcon d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v3" />
            <h2>1. The OPD Problem</h2>
          </div>
          <p>
            In crowded Indian outpatient departments (100–300 patients per day), doctors have only a few minutes per consultation.
            Basic history—chief complaint, duration, allergies, current medicines, and other illnesses—often gets rushed or skipped.
            Elderly and regional-language patients struggle to explain symptoms under time pressure or fill English forms.
          </p>
        </article>

        <article className="doc-card">
          <div className="doc-head">
            <DocIcon d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <h2>2. Voice-First Conversation</h2>
          </div>
          <p>
            While waiting, the patient taps their language (Kannada, Hindi, Tamil, Telugu, or Indian English), gives one-tap consent,
            and speaks naturally—even mixing languages such as <em>“bukhaar hai since two days”</em> or <em>“ನನಗೆ headache ಇದೆ”</em>.
            AROVIA asks at most 8 short follow-up questions, one at a time, and reads the summary back so the patient can confirm or correct any detail.
          </p>
        </article>

        <article className="doc-card">
          <div className="doc-head">
            <DocIcon d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <h2>3. Safety Guardrails (Never Diagnoses)</h2>
          </div>
          <ul className="doc-list">
            <li><strong>Red flags first:</strong> Chest pain, breathlessness, heavy bleeding, or unconsciousness stop the interview at once, show “Tell the nurse now”, and sort the patient as <strong>URGENT</strong>—even on low-confidence speech.</li>
            <li><strong>Uncertainty stays “not stated”:</strong> Answers like “I don’t know” or “pata nahi” are never turned into “none”, preventing dangerous assumptions about allergies or medicines.</li>
            <li><strong>No medical advice:</strong> Requests for a diagnosis or medicine always receive “The doctor will help you with that.”</li>
          </ul>
        </article>

        <article className="doc-card">
          <div className="doc-head">
            <DocIcon d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2" />
            <h2>4. 20-Second Doctor Handoff (/doctor)</h2>
          </div>
          <p>
            Every confirmed intake enters the doctor queue sorted <strong>Urgent → Assist → Routine</strong> with a clean nine-field English summary:
            <em> Chief complaint, Duration, Severity, Associated symptoms, Allergies, Current medicines, Other illnesses, Red flags, and Patient’s own words</em>.
            Doctors can mark patients <strong>Reviewed</strong> or <strong>Edit</strong> any field.
          </p>
        </article>

        <article className="doc-card">
          <div className="doc-head">
            <DocIcon d="M4 17l6-6-6-6 M12 19h8" />
            <h2>5. Resilient Speech &amp; Zero-Key Offline Mode</h2>
          </div>
          <p>
            AROVIA runs out of the box with zero API keys using its built-in multilingual offline clinical engine and browser Web Speech API,
            plus one-tap answer chips and typing fallback for noisy rooms. When <code>WISPR_API_KEY</code> is configured, voice recognition upgrades
            to Wispr Flow STT with automatic fallback to Web Speech.
          </p>
        </article>
      </section>
    </div>
  );
}
