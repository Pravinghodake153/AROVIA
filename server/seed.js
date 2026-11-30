// Three demo patients built by running real conversations through the same
// dialogue engine the app uses. They are flagged `demo: true` so the doctor
// view can label them and so they never count in the live metrics.

import { randomUUID } from 'node:crypto';
import { createSession, applyTurn, applyConfirm } from './engine/dialogue.js';

const SCRIPTS = [
  {
    lang: 'hi-IN',
    minutesAgo: 14,
    lines: [
      'मुझे बुखार है दो दिन से और खांसी भी है',
      'बुखार बहुत तेज़ है',
      'हाँ, शरीर में दर्द भी है',
      'नहीं, किसी चीज़ से एलर्जी नहीं है',
      'डोलो 650 लेता हूँ',
      'नहीं, कोई बीमारी नहीं है'
    ]
  },
  {
    lang: 'kn-IN',
    minutesAgo: 7,
    lines: [
      'ನನಗೆ ಮೊಣಕಾಲು ನೋವು ಇದೆ, ಎರಡು ವಾರದಿಂದ ಇದೆ',
      'ಮಧ್ಯಮ ನೋವು',
      'ಇಲ್ಲ, ಬೇರೆ ಏನೂ ಇಲ್ಲ',
      'ಯಾವುದೇ ಅಲರ್ಜಿ ಇಲ್ಲ',
      'ಮೆಟ್ಫಾರ್ಮಿನ್ ಸೇವಿಸುತ್ತೇನೆ',
      'ಸಕ್ಕರೆ ಕಾಯಿಲೆ ಇದೆ'
    ]
  },
  {
    lang: 'ta-IN',
    minutesAgo: 4,
    lines: ['எனக்கு நெஞ்சில் வலி இருக்கு, மூச்சு திணறலா இருக்கு']
  }
];

export function seedDemo(store, { now = Date.now() } = {}) {
  for (const script of SCRIPTS) {
    const session = createSession({ id: randomUUID(), lang: script.lang, now });
    session.demo = true;
    session.engine = 'offline';
    for (const text of script.lines) {
      if (session.status !== 'active') break;
      applyTurn(session, { text, kind: 'voice' }, { nextToken: store.nextToken });
    }
    if (session.status === 'active') {
      applyConfirm(session, { ok: true }, { nextToken: store.nextToken });
    }
    // Back-date so the queue shows a realistic waiting time.
    const finishedAt = now - script.minutesAgo * 60 * 1000;
    const delta = (session.finishedAt || now) - finishedAt;
    session.createdAt -= delta;
    session.updatedAt -= delta;
    session.finishedAt = finishedAt;
    for (const line of session.transcript) line.at -= delta;
    for (const turn of session.turns) turn.at -= delta;
    store.sessions.set(session.id, session);
  }
  return [...store.sessions.values()];
}
