import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeech } from '../server/engine/speech.js';

test('no keys: Wispr STT and API TTS are disabled and return null', async () => {
  const s = createSpeech({});
  assert.equal(s.sttEnabled, false);
  assert.equal(s.ttsEnabled, false);
  assert.equal(await s.transcribe({ audioBase64: 'UklGRg==', lang: 'hi-IN' }), null);
  assert.equal(await s.synthesize({ text: 'Hello' }), null);
});

test('Wispr STT sends Bearer token and ISO 639-1 language and returns transcript', async () => {
  let seen = null;
  const s = createSpeech(
    { WISPR_API_KEY: 'wk-test', WISPR_API_URL: 'https://example.test/wispr' },
    {
      fetchImpl: async (url, opts) => {
        seen = { url, headers: opts.headers, body: JSON.parse(opts.body) };
        return new Response(JSON.stringify({ text: '  बुखार है  ', detected_language: 'hi' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
    }
  );
  assert.equal(s.sttEnabled, true);
  const res = await s.transcribe({ audioBase64: 'UklGRg==', lang: 'hi-IN' });
  assert.equal(seen.url, 'https://example.test/wispr');
  assert.equal(seen.headers.Authorization, 'Bearer wk-test');
  assert.deepEqual(seen.body.language, ['hi']);
  assert.deepEqual(res, { text: 'बुखार है', detectedLanguage: 'hi' });
});

test('Wispr STT and API TTS fall back to null on upstream errors', async () => {
  const s = createSpeech(
    { WISPR_API_KEY: 'wk-test', TTS_API_KEY: 'tk-test' },
    { fetchImpl: async () => new Response('upstream error', { status: 502 }) }
  );
  assert.equal(await s.transcribe({ audioBase64: 'UklGRg==', lang: 'en-IN' }), null);
  assert.equal(await s.synthesize({ text: 'Hello' }), null);
});

test('API TTS returns audio buffer when TTS_API_KEY is set', async () => {
  const s = createSpeech(
    { TTS_API_KEY: 'tk-test', TTS_BASE_URL: 'https://example.test/v1' },
    {
      fetchImpl: async (url) => {
        assert.equal(url, 'https://example.test/v1/audio/speech');
        return new Response(Buffer.from([1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' }
        });
      }
    }
  );
  assert.equal(s.ttsEnabled, true);
  const out = await s.synthesize({ text: 'Please wait for the doctor.' });
  assert.equal(out.contentType, 'audio/mpeg');
  assert.equal(out.buffer.length, 4);
});
