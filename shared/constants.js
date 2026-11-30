// Shared constants used by both the server and the React client.

// Speech locales supported by the Web Speech API in Chrome for Indian languages.
export const LANGUAGES = [
  { code: 'kn-IN', key: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', pick: 'ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ', voice: 'kn-IN' },
  { code: 'hi-IN', key: 'hi', name: 'Hindi', native: 'हिन्दी', pick: 'अपनी भाषा चुनिए', voice: 'hi-IN' },
  { code: 'ta-IN', key: 'ta', name: 'Tamil', native: 'தமிழ்', pick: 'மொழியைத் தேர்ந்தெடுங்கள்', voice: 'ta-IN' },
  { code: 'te-IN', key: 'te', name: 'Telugu', native: 'తెలుగు', pick: 'మీ భాషను ఎంచుకోండి', voice: 'te-IN' },
  { code: 'en-IN', key: 'en', name: 'English (India)', native: 'English', pick: 'Choose your language', voice: 'en-IN' }
];

export const DEFAULT_LANGUAGE = 'en-IN';

export function isLanguage(code) {
  return LANGUAGES.some((l) => l.code === code);
}

export function languageByCode(code) {
  return LANGUAGES.find((l) => l.code === code) || LANGUAGES[LANGUAGES.length - 1];
}

// The nine headings of the doctor summary, in display order.
export const SUMMARY_FIELDS = [
  { key: 'chiefComplaint', label: 'Chief complaint' },
  { key: 'duration', label: 'Duration' },
  { key: 'severity', label: 'Severity' },
  { key: 'associatedSymptoms', label: 'Associated symptoms' },
  { key: 'allergies', label: 'Allergies' },
  { key: 'currentMedicines', label: 'Current medicines' },
  { key: 'otherIllnesses', label: 'Other illnesses' },
  { key: 'redFlags', label: 'Red flags' },
  { key: 'patientOwnWords', label: "Patient's own words" }
];

// Value written for any field the patient did not talk about.
export const NOT_STATED = 'not stated';
