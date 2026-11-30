// Browser speech helpers (Web Speech API). Everything here is optional: when
// the browser has no SpeechRecognition, AROVIA falls back to typed input.

export function support() {
  const w = typeof window !== 'undefined' ? window : {};
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  return {
    recognition: Boolean(SR),
    synthesis: Boolean(w.speechSynthesis && w.SpeechSynthesisUtterance),
    SR: SR || null
  };
}

// Start one utterance. Calls onFinal(text, confidence) once with the final
// transcript, then onEnd(). Stops by itself after maxMs (the "rambling" cap).
export function listen(SR, lang, { onFinal, onEnd, onError, maxMs = 30000 }) {
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finished = false;
  let timer = null;
  const done = (text, confidence) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    try {
      rec.stop();
    } catch {
      // already stopped
    }
    onFinal(text, confidence);
  };
  rec.onresult = (e) => {
    let text = '';
    let confidence = 0;
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      text += e.results[i][0].transcript;
      confidence = e.results[i][0].confidence || 0;
    }
    if (e.results[e.results.length - 1].isFinal) done(text.trim(), confidence);
  };
  rec.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'audio-capture') {
      finished = true;
      clearTimeout(timer);
      onFinal('', null);
      return;
    }
    if (e.error === 'not-allowed') onError?.('blocked');
    finished = true;
    clearTimeout(timer);
    onEnd?.();
  };
  rec.onend = () => {
    clearTimeout(timer);
    if (!finished) {
      finished = true;
      onFinal('', null);
    }
  };
  timer = setTimeout(() => done('', null) || true, maxMs); // 30 s cap
  try {
    rec.start();
  } catch {
    onEnd?.();
  }
  return () => done('', null);
}

export function speak(text, lang, enabled) {
  if (!enabled || !text || !(typeof window !== 'undefined' && window.speechSynthesis)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\{n\}/g, ''));
  u.lang = lang;
  u.rate = 0.95;
  const short = lang.split('-')[0];
  const voices = window.speechSynthesis.getVoices?.() || [];
  const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith(short));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

export const stopSpeaking = () => {
  if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
};
