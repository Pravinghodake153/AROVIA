// Typed wrappers around the JSON API. Every call returns the parsed JSON and
// throws an Error with the server's message on a non-2xx status.

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  config: () => call('GET', '/api/config'),
  createSession: (lang) => call('POST', '/api/session', { lang }),
  turn: (id, payload) => call('POST', `/api/session/${id}/turn`, payload),
  confirm: (id, payload) => call('POST', `/api/session/${id}/confirm`, payload),
  nurse: (id) => call('POST', `/api/session/${id}/nurse`),
  queue: () => call('GET', '/api/doctor/queue'),
  patient: (id) => call('GET', `/api/doctor/patient/${id}`),
  reviewed: (id) => call('POST', `/api/doctor/patient/${id}/reviewed`),
  edit: (id, summary) => call('POST', `/api/doctor/patient/${id}/edit`, { summary }),
  metrics: () => call('GET', '/api/metrics'),
  reset: () => call('POST', '/api/demo/reset'),
  stt: (audio, lang) => call('POST', '/api/stt', { audio, lang }),
  tts: async (text, lang) => {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang })
    });
    if (!res.ok) throw new Error(`TTS failed (${res.status})`);
    return res.blob();
  }
};
