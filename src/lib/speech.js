// Browser speech helpers: optional Wispr Flow STT & API TTS with automatic
// fallback to the Web Speech API (SpeechRecognition + speechSynthesis).
// When neither is available, AROVIA falls back to typed input and chips.

import { api } from './api.js';

let activeAudio = null;
let activeAudioUrl = null;

export function support() {
  const w = typeof window !== 'undefined' ? window : {};
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const AC = w.AudioContext || w.webkitAudioContext;
  return {
    recognition: Boolean(SR),
    synthesis: Boolean(w.speechSynthesis && w.SpeechSynthesisUtterance),
    mediaRecorder: Boolean(nav.mediaDevices?.getUserMedia && AC),
    SR: SR || null
  };
}

// Downsample Float32 PCM to 16kHz mono 16-bit WAV and return base64 string.
function encodeWav16kBase64(chunks, inputRate) {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const buf = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buf);
  const str = (pos, s) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(pos + i, s.charCodeAt(i));
  };

  str(0, 'RIFF');
  view.setUint32(4, 36 + outLen * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, outLen * 2, true);

  for (let i = 0; i < outLen; i += 1) {
    const idx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, merged[idx]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

// Record mic audio, encode as 16kHz WAV, and transcribe via Wispr Flow (/api/stt).
// Falls back to Web Speech API if Wispr fails or is unavailable.
export function listenWithWispr(SR, lang, { onFinal, onEnd, onError, maxMs = 15000 }) {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC || !navigator?.mediaDevices?.getUserMedia) {
    if (SR) return listen(SR, lang, { onFinal, onEnd, onError, maxMs });
    onEnd?.();
    return () => {};
  }

  let stopped = false;
  let stream = null;
  let ctx = null;
  let proc = null;
  let timer = null;
  const chunks = [];

  const cleanup = () => {
    clearTimeout(timer);
    try { proc?.disconnect(); } catch {}
    try { ctx?.close(); } catch {}
    stream?.getTracks().forEach((t) => t.stop());
  };

  const finish = async () => {
    if (stopped) return;
    stopped = true;
    const rate = ctx?.sampleRate || 16000;
    cleanup();
    if (!chunks.length) {
      onFinal('', null);
      return;
    }
    try {
      const audio = encodeWav16kBase64(chunks, rate);
      const res = await api.stt(audio, lang);
      if (res && typeof res.text === 'string' && res.text.trim()) {
        onFinal(res.text.trim(), 0.95);
        return;
      }
    } catch {
      // Wispr failed: fall back to Web Speech if available
    }
    if (SR) {
      listen(SR, lang, { onFinal, onEnd, onError, maxMs });
      return;
    }
    onFinal('', null);
  };

  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => {
      if (stopped) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (e) => {
        if (!stopped) chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      src.connect(proc);
      proc.connect(ctx.destination);
      timer = setTimeout(finish, maxMs);
    })
    .catch((err) => {
      cleanup();
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') onError?.('blocked');
      if (SR && err?.name !== 'NotAllowedError') {
        listen(SR, lang, { onFinal, onEnd, onError, maxMs });
      } else {
        onEnd?.();
      }
    });

  return finish;
}

// Start one Web Speech utterance. Calls onFinal(text, confidence) once with the
// final transcript, then onEnd(). Stops by itself after maxMs (the "rambling" cap).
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

function speakWebSpeech(text, lang) {
  if (!(typeof window !== 'undefined' && window.speechSynthesis)) return;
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

export async function speak(text, lang, enabled, { useApiTts = false } = {}) {
  if (!enabled || !text) return;
  stopSpeaking();
  if (useApiTts) {
    try {
      const blob = await api.tts(text.replace(/\{n\}/g, ''), lang);
      const url = URL.createObjectURL(blob);
      activeAudioUrl = url;
      activeAudio = new Audio(url);
      activeAudio.onended = () => {
        if (activeAudioUrl === url) {
          URL.revokeObjectURL(url);
          activeAudioUrl = null;
          activeAudio = null;
        }
      };
      await activeAudio.play();
      return;
    } catch {
      // Fall back to Web Speech API
    }
  }
  speakWebSpeech(text, lang);
}

export const stopSpeaking = () => {
  if (activeAudio) {
    try { activeAudio.pause(); } catch {}
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
};
