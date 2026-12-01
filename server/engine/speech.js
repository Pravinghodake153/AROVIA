// Optional server-side Speech-to-Text (Wispr Flow) and Text-to-Speech.
//
// AROVIA works fully without this module: when WISPR_API_KEY / TTS_API_KEY
// are unset, or if an upstream call fails/times out, the browser falls back
// to the Web Speech API (and typed input).

const DEFAULT_WISPR_URL = 'https://platform-api.wisprflow.ai/api/v1/dash/api';

export function createSpeech(env = process.env, { timeoutMs = 10_000, fetchImpl = fetch } = {}) {
  const wisprKey = (env.WISPR_API_KEY || '').trim();
  const wisprUrl = (env.WISPR_API_URL || DEFAULT_WISPR_URL).trim();
  const ttsKey = (env.TTS_API_KEY || '').trim();
  const ttsBase = (env.TTS_BASE_URL || env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const ttsModel = (env.TTS_MODEL || 'gpt-4o-mini-tts').trim();
  const ttsVoice = (env.TTS_VOICE || 'alloy').trim();

  async function transcribe({ audioBase64, lang }) {
    if (!wisprKey || !audioBase64) return null;
    const short = typeof lang === 'string' && lang ? lang.split('-')[0].toLowerCase() : '';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(wisprUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${wisprKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          audio: audioBase64,
          ...(short ? { language: [short] } : {}),
          context: { app: { name: 'AROVIA', type: 'other' } }
        }),
        signal: ctrl.signal
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || typeof data.text !== 'string') return null;
      return {
        text: data.text.trim(),
        detectedLanguage: data.detected_language || short || null
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function synthesize({ text }) {
    if (!ttsKey || !text) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${ttsBase}/audio/speech`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ttsKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: ttsModel,
          voice: ttsVoice,
          input: String(text).slice(0, 500),
          response_format: 'mp3'
        }),
        signal: ctrl.signal
      });
      if (!res.ok) return null;
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length) return null;
      return {
        buffer,
        contentType: res.headers.get('content-type') || 'audio/mpeg'
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    sttEnabled: Boolean(wisprKey),
    ttsEnabled: Boolean(ttsKey),
    transcribe,
    synthesize
  };
}
