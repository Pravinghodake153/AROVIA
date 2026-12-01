// AROVIA front-end: patient intake (voice-first, chips and typing as fallback)
// and the doctor queue at /doctor. Mobile-first, large touch targets.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGES, DEFAULT_LANGUAGE, SUMMARY_FIELDS } from '../shared/constants.js';
import { t } from '../shared/phrases.js';
import { api } from './lib/api.js';
import { support, listen, listenWithWispr, speak, stopSpeaking } from './lib/speech.js';
import Documentation from './Documentation.jsx';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const SPOKEN_ROLES = new Set(['arovia']);

function useSession(lang) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const start = useCallback(async (language) => {
    setError('');
    const s = await api.createSession(language);
    setSession(s);
    return s;
  }, []);
  const send = useCallback(async (fn) => {
    try {
      const s = await fn();
      setSession(s);
      return s;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }, []);
  return { session, error, start, send };
}

// ── Patient flow ───────────────────────────────────────────────────────────
function Patient() {
  const [stage, setStage] = useState('language');
  const [lang, setLang] = useState(DEFAULT_LANGUAGE);
  const [voice, setVoice] = useState(true);
  const [speechConfig, setSpeechConfig] = useState({ stt: 'webspeech', tts: 'webspeech' });
  const { session, error, start, send } = useSession(lang);

  useEffect(() => {
    api.config().then((c) => { if (c?.speech) setSpeechConfig(c.speech); }).catch(() => {});
  }, []);

  const begin = async (l) => {
    setLang(l);
    const s = await start(l);
    if (s) setStage('consent');
  };

  if (stage === 'language') return <LanguageScreen onPick={begin} />;
  if (stage === 'consent') return <ConsentScreen lang={lang} onYes={() => setStage('talk')} />;
  return (
    <TalkScreen
      lang={lang}
      session={session}
      error={error}
      voice={voice}
      speechConfig={speechConfig}
      onToggleVoice={() => setVoice((v) => !v)}
      send={send}
      onRestart={() => {
        stopSpeaking();
        setStage('language');
      }}
    />
  );
}

function LanguageScreen({ onPick }) {
  return (
    <div className="screen center">
      <div className="brand">AROVIA</div>
      <h1 className="title">Speak before you see the doctor</h1>
      <p className="sub">Sehat ki baat, AROVIA ke saath</p>
      <h2 className="label">Choose your language · भाषा चुनें</h2>
      <div className="lang-grid">
        {LANGUAGES.map((l) => (
          <button key={l.code} className="btn lang" onClick={() => onPick(l.code)} lang={l.code}>
            <span className="native">{l.native}</span>
            <span className="pick">{l.pick}</span>
          </button>
        ))}
      </div>
      <p className="foot">AROVIA only notes what you say. It never diagnoses or gives medicine.</p>
      <section className="landing-info" aria-label="How AROVIA works">
        <div className="landing-cards">
          <div className="landing-card">
            <h3>1. Speak in your language</h3>
            <p>Patients describe symptoms in Kannada, Hindi, Tamil, Telugu, or English—even mixed sentences.</p>
          </div>
          <div className="landing-card">
            <h3>2. Confirm before seeing doctor</h3>
            <p>AROVIA asks short follow-ups, flags urgent symptoms to the nurse, and reads back the summary.</p>
          </div>
          <div className="landing-card">
            <h3>3. Ready in 20 seconds</h3>
            <p>Doctors open a 9-field English handoff at <a href="/doctor">/doctor</a> before the patient walks in.</p>
          </div>
        </div>
        <p className="landing-doc-link">
          <a href="/documentation">Read full documentation: how AROVIA solves the OPD problem</a>
        </p>
      </section>
    </div>
  );
}

function ConsentScreen({ lang, onYes }) {
  return (
    <div className="screen center">
      <div className="card">
        <h1 className="title">{t(lang, 'consentTitle')}</h1>
        <p className="big">{t(lang, 'consent')}</p>
        <button className="btn primary xl" onClick={onYes}>{t(lang, 'consentButton')}</button>
      </div>
    </div>
  );
}

function TalkScreen({ lang, session, error, voice, speechConfig, onToggleVoice, send, onRestart }) {
  const [listening, setListening] = useState(false);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [cantHear, setCantHear] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const speech = useMemo(() => support(), []);
  const useWisprStt = speechConfig?.stt === 'wispr' && speech.mediaRecorder;
  const canListen = useWisprStt || speech.recognition;
  const stopRecRef = useRef(null);
  const bottom = useRef(null);
  const reply = session?.reply;
  const done = reply?.done;
  const urgent = reply?.phase === 'urgent';

  useEffect(() => {
    if (reply?.speak && !done) speak(reply.speak, lang, voice, { useApiTts: speechConfig?.tts === 'api' });
    return () => stopSpeaking();
  }, [reply?.speak, done, lang, voice, speechConfig?.tts]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [session?.transcript?.length, reply?.phase]);

  const submit = useCallback((payload) => send(() => api.turn(session.id, payload)), [send, session?.id]);

  const startListening = useCallback(() => {
    if (listening && stopRecRef.current) {
      stopRecRef.current();
      stopRecRef.current = null;
      return;
    }
    if (!canListen || listening) return;
    stopSpeaking();
    setListening(true);
    const runner = useWisprStt ? listenWithWispr : listen;
    stopRecRef.current = runner(speech.SR, lang, {
      onFinal: (text, confidence) => {
        stopRecRef.current = null;
        setListening(false);
        if (!text) {
          setCantHear((n) => n + 1);
          return;
        }
        submit({ text, kind: 'voice', confidence });
      },
      onError: () => {
        stopRecRef.current = null;
        setListening(false);
        setBlocked(true);
      },
      onEnd: () => {
        stopRecRef.current = null;
        setListening(false);
      }
    });
  }, [canListen, useWisprStt, speech.SR, lang, listening, submit]);

  // Pulse the mic once per turn: speak first, then open the mic after the prompt.
  useEffect(() => {
    if (!session || done || typing) return;
    const delay = voice ? 1200 + Math.min(4000, (reply?.speak?.length || 0) * 45) : 300;
    const id = setTimeout(startListening, delay);
    return () => clearTimeout(id);
  }, [reply?.speak, session?.pending, done, typing, voice]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (chip) => {
    stopSpeaking();
    if (reply?.phase === 'verify' && chip.value === 'no') {
      startListening();
      return;
    }
    if (reply?.phase === 'verify' && chip.value === 'yes') {
      submit({ text: reply.heard, kind: 'voice', confirmed: true });
      return;
    }
    if (reply?.phase === 'confirm') {
      send(() => api.confirm(session.id, { ok: chip.value === 'yes' }));
      return;
    }
    submit({ text: '', kind: 'chip', value: chip.value });
  };

  const typeSubmit = (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const text = draft.trim();
    setDraft('');
    setTyping(false);
    if (reply?.phase === 'confirm') send(() => api.confirm(session.id, { ok: false, correction: text }));
    else submit({ text, kind: 'typed' });
  };

  if (done) return <FinishScreen lang={lang} reply={reply} token={session?.token} urgent={urgent} onRestart={onRestart} />;

  const prompt = reply?.phase === 'verify' ? `${t(lang, 'didYouSay')} ${reply.heard}` : reply?.speak || session?.transcript?.at(-1)?.text;
  const chips = reply?.chips || [];
  const showFallback = cantHear >= 3 || !canListen || blocked;

  return (
    <div className="screen talk">
      <header className="top">
        <span className="brand sm">AROVIA</span>
        <span className="pill">{session?.questionCount || 0} / {session?.maxQuestions || 8}</span>
        <button className="btn ghost sm" onClick={onToggleVoice} aria-label={voice ? 'Mute voice' : 'Unmute voice'}>
          {voice ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          )}
        </button>
        <button className="btn ghost sm" onClick={onRestart}>{t(lang, 'startOver')}</button>
      </header>
      <div className="transcript" aria-live="polite">
        {(session?.transcript || []).slice(-6).map((line, i) => (
          <div key={`${i}-${line.at}`} className={`bubble ${line.role}`}>
            <span>{line.text}</span>
          </div>
        ))}
        {listening && <div className="bubble patient listening"><span className="dots"><i /><i /><i /></span></div>}
      </div>
      <div className="prompt-wrap">
        <p className="prompt" lang={lang}>{prompt}</p>
        {showFallback && cantHear > 0 && <p className="warn">{t(lang, 'cantHearFinal')}</p>}
        {error && <p className="error">{error}</p>}
        {chips.length > 0 && (
          <div className="chips">
            {chips.map((chip) => (
              <button key={chip.text + chip.value} className={`btn chip ${reply?.phase === 'confirm' ? 'xl' : ''}`} onClick={() => press(chip)}>
                {chip.text}
              </button>
            ))}
          </div>
        )}
        <div className="controls">
          {!typing && (
            <button
              className={`mic ${listening ? 'pulse' : ''}`}
              onClick={startListening}
              disabled={!canListen}
              aria-label={t(lang, 'listening')}
            >
              <Mic />
            </button>
          )}
          {typing ? (
            <form className="typebox" onSubmit={typeSubmit}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t(lang, 'typePlaceholder')} autoFocus />
              <button className="btn primary" type="submit">{t(lang, 'send')}</button>
            </form>
          ) : (
            <button className="btn ghost" onClick={() => setTyping(true)}>{t(lang, 'typeInstead')}</button>
          )}
        </div>
        <div className="row">
          <button className="btn danger" onClick={() => send(() => api.nurse(session.id))}>{t(lang, 'callNurse')}</button>
        </div>
        {blocked && <p className="warn">{t(lang, 'micBlocked')}</p>}
        {!canListen && <p className="warn">{t(lang, 'voiceUnavailable')}</p>}
      </div>
      <div ref={bottom} />
    </div>
  );
}

function Mic() {
  return (
    <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
      <path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z" />
    </svg>
  );
}

function FinishScreen({ lang, reply, token, urgent, onRestart }) {
  const lines = (reply.speak || '').split('. ').filter(Boolean);
  return (
    <div className={`screen center ${urgent ? 'urgent' : ''}`}>
      <h1 className="title xl">{urgent ? t(lang, 'urgent') : t(lang, 'nurseCalled')}</h1>
      {urgent && <p className="big bold">{t(lang, 'urgentBody')}</p>}
      {token && <p className="token">{t(lang, 'token', { n: token })}</p>}
      <p className="big">{t(lang, 'wait')}</p>
      <div className="card small">
        {SUMMARY_FIELDS.map((f) => (
          <p key={f.key}><strong>{f.label}:</strong> {reply.summary?.[f.key]}</p>
        ))}
      </div>
      <button className="btn primary xl" onClick={onRestart}>{t(lang, 'startOver')}</button>
      <span className="muted">{lines.join(' ')}</span>
    </div>
  );
}

// ── Doctor page ────────────────────────────────────────────────────────────
function Doctor() {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [patient, setPatient] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    const q = await api.queue();
    setData(q);
    setSelected((cur) => cur || q.queue[0]?.id || null);
    return q;
  }, []);

  useEffect(() => {
    refresh().catch((e) => setMsg(e.message));
    const id = setInterval(() => refresh().catch(() => {}), 5000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!selected) return setPatient(null);
    api.patient(selected).then(setPatient).catch(() => setPatient(null));
  }, [selected, data]);

  const act = async (fn, ok) => {
    try {
      const p = await fn();
      setPatient(p);
      setMsg(ok);
      setEditing(false);
      await refresh();
    } catch (e) {
      setMsg(e.message);
    }
  };

  const m = data?.metrics || {};
  const fmtWait = (s) => (s == null ? '' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

  return (
    <div className="screen doctor">
      <header className="top">
        <span className="brand sm">AROVIA</span>
        <h1 className="title sm">Doctor queue · OPD</h1>
        <span className="muted">No login needed for the demo · refreshes every 5 s</span>
      </header>
      <div className="metrics">
        <Metric label="Waiting" value={m.queueLength} />
        <Metric label="Completed (live)" value={m.realCompleted} />
        <Metric label="Allergies captured" value={m.allergiesCaptured == null ? '—' : `${m.allergiesCaptured}%`} />
        <Metric label="Medicines captured" value={m.medicinesCaptured == null ? '—' : `${m.medicinesCaptured}%`} />
        <Metric label="Voice share" value={m.voiceShare == null ? '—' : `${m.voiceShare}%`} />
        <Metric label="Corrected" value={m.corrected} />
        <Metric label="Engine" value={cap(m.engine || '')} />
      </div>
      <div className="cols">
        <section className="queue" aria-label="Queue">
          {msg && <p className="msg">{msg}</p>}
          {data?.queue?.length === 0 && <p className="muted">No patients yet. Finish an intake on the patient screen.</p>}
          {(data?.queue || []).map((p) => (
            <button key={p.id} className={`qitem ${p.priority} ${selected === p.id ? 'sel' : ''}`} onClick={() => setSelected(p.id)}>
              <span className="qtop">
                <b className="token-sm">#{p.token}</b>
                <span className={`tag ${p.priority}`}>{p.urgent ? 'URGENT' : p.priority}</span>
                {p.demo && <span className="tag demo">DEMO</span>}
                {p.status === 'reviewed' && <span className="tag reviewed">REVIEWED</span>}
              </span>
              <span className="qmain">{p.chiefComplaint}</span>
              <span className="qsub">{p.severity !== 'not stated' ? cap(p.severity) : ''} · {p.language} · waiting {fmtWait(p.waitingSeconds)}{p.corrections ? ` · corrected ×${p.corrections}` : ''}</span>
            </button>
          ))}
        </section>
        <section className="detail">
          {!patient && <p className="muted">Select a patient.</p>}
          {patient && (
            <>
              <div className="detail-head">
                <div>
                  <h2>#{patient.token} · {patient.chiefComplaint}</h2>
                  <p className="muted">{patient.language} · {patient.questionCount} questions · intake {fmtWait(patient.intakeSeconds)} {patient.engine === 'llm' && '· LLM + offline'}</p>
                </div>
                <div className="row">
                  {patient.status !== 'reviewed' && <button className="btn primary" onClick={() => act(() => api.reviewed(patient.id), 'Marked as reviewed.')}>Reviewed</button>}
                  <button className="btn" onClick={() => { setEditing((e) => !e); setForm(patient.summary || {}); }}>{editing ? 'Cancel' : 'Edit'}</button>
                </div>
              </div>
              {editing ? (
                <form className="edit" onSubmit={(e) => { e.preventDefault(); act(() => api.edit(patient.id, form), 'Summary saved.'); }}>
                  {SUMMARY_FIELDS.map((f) => (
                    <label key={f.key}>
                      <span>{f.label}</span>
                      <textarea value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                    </label>
                  ))}
                  <button className="btn primary" type="submit">Save summary</button>
                </form>
              ) : (
                <dl className="summary">
                  {SUMMARY_FIELDS.map((f) => (
                    <div key={f.key} className={patient.summary?.[f.key] === 'not stated' ? 'gap' : ''}>
                      <dt>{f.label}</dt>
                      <dd>{patient.summary?.[f.key] === 'not stated' ? <em>not stated</em> : patient.summary?.[f.key]}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <details className="transcript-doc">
                <summary>What the patient said (transcript)</summary>
                {patient.transcript?.map((l, i) => (
                  <p key={i} className={l.role}><b>{l.role === 'patient' ? 'Patient' : 'AROVIA'}</b> {l.text}</p>
                ))}
              </details>
              <button className="btn ghost sm" onClick={() => act(() => api.reset(), 'Demo queue restored.')}>Reset demo data</button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="metric">
      <b>{value ?? '—'}</b>
      <span>{label}</span>
    </div>
  );
}

export default function App() {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  const doctor = path.startsWith('/doctor');
  const docs = path.startsWith('/documentation');
  return (
    <>
      {doctor ? <Doctor /> : docs ? <Documentation /> : <Patient />}
      <nav className="switch">
        <a href="/">{doctor || docs ? 'Patient intake' : 'You are on the patient screen'}</a>
        <a href="/doctor">Doctor queue</a>
        <a href="/documentation">Documentation</a>
      </nav>
    </>
  );
}
