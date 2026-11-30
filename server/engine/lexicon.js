// Multilingual clinical lexicon for the offline intake engine.
//
// Every pattern is matched against normalised patient speech, so the engine
// understands the five supported languages AND mixed sentences such as
// "bukhaar hai since two days" or "ನನಗೆ headache ಇದೆ".
// Latin words use word boundaries; Indic scripts are matched as substrings
// because they are agglutinative (word endings change with grammar). Short
// ambiguous Indic terms are wrapped with script-aware lookarounds (see `w`).

const DEV = '\\u0900-\\u097F';
const KAN = '\\u0C80-\\u0CFF';
const TAM = '\\u0B80-\\u0BFF';
const TEL = '\\u0C00-\\u0C7F';

// Word boundary for a term written in a specific Indic script.
function w(term, range) {
  return `(?<![${range}])${term}(?![${range}])`;
}

export function normalize(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Red flags: stop the interview and alert the nurse ──────────────────────
export const RED_FLAGS = [
  {
    id: 'chestPain',
    label: 'Chest pain',
    re: /chest\s*(pain|ache|tightness|heaviness|pressure)|seene\s*(me|main)?\s*dard|chha?ti\s*(me|main)?\s*dard|सीने\s*(में\s*)?(दर्द|दुखाव|भार|जलन)|छाती\s*(में\s*)?(दर्द|दुखाव|जलन)|दिल\s*(में\s*)?दर्द|ಎದೆ(ಯ(ಲ್ಲಿ|ನಲ್ಲಿ))?\s*(ನೋವು|ನಾಲು|ಭಾರ|ಉರಿ)|ಹೃದಯ(ದ)?\s*ನೋವು|நெஞ்ச(ு|ில்)?\s*(வலி|கனம்|இறுக்கம்|எரிச்சல்)|గుండె(లో)?\s*(నొప్పి|బరువు|మొద్దు)/,
    native: { en: 'chest pain', hi: 'छाती में दर्द', kn: 'ಎದೆ ನೋವು', ta: 'நெஞ்சு வலி', te: 'గుండె నొప్పి' }
  },
  {
    id: 'breathlessness',
    label: 'Breathlessness',
    re: /breathless|shortness of breath|(difficulty|problem|trouble)\s*(in|with)?\s*breathing|(can'?t|cannot|not able to)\s*(take a |catch my |get )?breath|breathing\s*(problem|difficulty|trouble)|breath\s*(is\s*)?(not|isn'?t)\s*(coming|there)|saans\s*(phul|phool|ful|lena|lenn|nahi)|सांस\s*(फूल|लेने में तकलीफ|लेने|नहीं|बंद|अटक)|दम\s*घुट|हांफ|ಉಸಿ\S{0,7}\s*(ತೊಂದರೆ\S*|ಬಿಡ\S*|ಬರು\S*|ಬಂದ\S*|ಹೊಡೆ\S*|ಫೂಕ\S*|ತುಂಬ\S*|ಆಗಲ್ಲ|ಆಗುತ್ತಿಲ್ಲ|ಬರಲಾಗಲ್ಲ|ಬಿಡಲಾಗಲ್ಲ)|ಉಸಿರೇಟ|மூச்சு\s*(திணற|வாங்க|கொருக்|தூக்க|முட்ட|வரவில்லை|நிற்கவில்லை|முடியவில்லை|லே)|மூச்சுத்\s*திணற|శ్వాస\s*(కష్ట|లేకపో|ఇబ్బంధ|తీసుకో)/,
    native: { en: 'breathlessness', hi: 'सांस फूलना', kn: 'ಉಸಿರಾಟದ ತೊಂದರೆ', ta: 'மூச்சுத் திணறல்', te: 'శ్వాస కష్టం' }
  },
  {
    id: 'bleeding',
    label: 'Heavy bleeding',
    re: /bleeding|blood\s*(is\s*)?(coming|loss|flow)|ज़्यादा\s*खून|खून\s*(आ|निकल|गिर|बह|टपक)|रक्तस्राव|ಹೆಚ್ಚು\s*ರಕ್ತ|ರಕ್ತ\s*(ಬೀಳು|ಹರಿ|ಸ್ರಾವ|ಬರು)|ರಕ್ತಸ್ರಾವ|அதிக\s*ரத்த|ரத்த(ம்)?\s*(வர|போ|கொட்ட)|ரத்தப்போக்கு|இரத்தப்போக்கு|ఎక్కువ\s*రక్త(ం)?|రక్తం\s*(వస్త|పడు|కార|బయటక)|రక్తస్రావ/,
    native: { en: 'heavy bleeding', hi: 'ज़्यादा खून आना', kn: 'ಹೆಚ್ಚು ರಕ್ತಸ್ರಾವ', ta: 'அதிக ரத்தப்போக்கு', te: 'ఎక్కువ రక్తస్రావం' }
  },
  {
    id: 'unconscious',
    label: 'Unconsciousness',
    re: /unconscious|fainted|fainting|passed out|blacked out|lost consciousness|not waking|behosh|बेहोश|प्रज्ञा\s*खो|अचेत|ಪ್ರಜ್ಞೆ\s*(ಕಳೆ|ತಪ್ಪ)|ಸ್ಪೃಹತಪ್ಪ|மயங்கி|உணர்விழந்து|பேய்ச்சு|மயக்கமாக விழ|మూర్ఛ|స్పృహ\s*తప్ప|గసి\s*తప్ప|ప్రజ్ఞ\s*కోల్పో/,
    native: { en: 'unconsciousness', hi: 'बेहोशी', kn: 'ಪ್ರಜ್ಞೆ ತಪ್ಪುವಿಕೆ', ta: 'மயக்கம்', te: 'మూర్ఛ' }
  }
];

// ── Complaints the patient may describe (most specific first) ─────────────
// `native` gives the term in each language for the read-back in the
// patient's own language. The key is the language key from shared/constants.
export const COMPLAINTS = [
  {
    id: 'fever',
    label: 'Fever',
    re: /\bfever\b|\bpyrexia\b|\btemperature\b|bukh?aar|bukhar|bukar|बुखार|ज्वर|जवर|ताप|ಜ್ವರ|காய்ச்சல்|ஜுரம்|జ్వర/,
    feverFollowUps: true,
    native: { en: 'fever', hi: 'बुखार', kn: 'ಜ್ವರ', ta: 'காய்ச்சல்', te: 'జ్వరం' }
  },
  {
    id: 'kneePain',
    label: 'Knee pain',
    re: /\bknees?\b|घुटन|ಮೊಣಕಾಲ|ಮೊಣಕೈ|முட்டி|మోకాల|మోకాళ/,
    native: { en: 'knee pain', hi: 'घुटनों में दर्द', kn: 'ಮೊಣಕಾಲು ನೋವು', ta: 'முட்டி வலி', te: 'మోకాలు నొప్పి' }
  },
  {
    id: 'jointPain',
    label: 'Joint pain',
    re: /\bjoints?\b|जोड़|ಕೀಲ(?!ಸ)|மூட்டு|కీళ్ళ|కీలు/,
    native: { en: 'joint pain', hi: 'जोड़ों का दर्द', kn: 'ಕೀಲು ನೋವು', ta: 'மூட்டு வலி', te: 'కీళ్ళ నొప్పులు' }
  },
  {
    id: 'headache',
    label: 'Headache',
    re: /head\s*ache|head\s*pain|head\s*hurts|\bmigraine\b|sir\s*dard|sardard|सिर\s*(दर्द|दुख|भारी)|सिरदर्द|माथे?\s*में\s*दर्द|ತಲೆ\s*ನೋವು|தலை\s*வலி|తల\s*నొప్పి/,
    native: { en: 'headache', hi: 'सिर दर्द', kn: 'ತಲೆ ನೋವು', ta: 'தலைவலி', te: 'తల నొప్పి' }
  },
  {
    id: 'bodyPain',
    label: 'Body pain',
    re: /body\s*(ache|pain|hurts?)|bodyache|badan\s*dard|शरीर\s*में\s*(दर्द|दुखाव)|ದೇಹ\s*ನೋವು|ಮೈ\s*ನೋವು|உடல்\s*வலி|உடல்வலி|உடம்பு\s*வலி|ఒళ్ళు\s*నొప్పు|శరీరం\s*నొప్పు/,
    feverFollowUp: 'bodyPain',
    native: { en: 'body pain', hi: 'शरीर दर्द', kn: 'ಮೈ ನೋವು', ta: 'உடல் வலி', te: 'ఒళ్ళు నొప్పులు' }
  },
  {
    id: 'backPain',
    label: 'Back pain',
    re: /back\s*(ache|pain|hurts)|पीठ\s*(में\s*)?(दर्द|दुख)|कमर\s*(में\s*)?(दर्द|दुख)|kamar\s*dard|ಬೆನ್ನು\s*ನೋವು|ಸೊಂಟ\s*ನೋವು|முதுக(ு|ில்)?\s*வலி|వెన్న(ు|ాడు)?\s*నొప్పి|నడుము\s*నొప్పి/,
    native: { en: 'back pain', hi: 'पीठ दर्द', kn: 'ಬೆನ್ನು ನೋವು', ta: 'முதுகு வலி', te: 'వెన్ను నొప్పి' }
  },
  {
    id: 'stomachPain',
    label: 'Stomach pain',
    re: /stomach\s*(ache|pain)|\bbelly\s*(ache|pain)|tummy\s*(ache|pain)|abdominal\s*pain|\bgastric\b|\bacidity\b|heartburn|पेट\s*(में\s*)?(दर्द|दुख)|pet\s*dard|ಹೊಟ್ಟಿ\s*(ನೋವು|ನಾಲು)|வயிற்று\s*வலி|வயித்து\s*வலி|வயிறு\s*வலி|வயிற்றில்\s*வலி|కడ\s*నొప్పి|బొడ్డు\s*నొప్పి|కడబొడ్డు/,
    native: { en: 'stomach pain', hi: 'पेट दर्द', kn: 'ಹೊಟ್ಟಿ ನೋವು', ta: 'வயிற்று வலி', te: 'కడ నొప్పి' }
  },
  {
    id: 'cough',
    label: 'Cough',
    re: /\bcough|kh?a?an?s[iī]|खांसी|खाँसी|कफ|ಕೆಮ್ಮ|இருமல்|దగ్గ/,
    feverFollowUp: 'cough',
    native: { en: 'cough', hi: 'खांसी', kn: 'ಕೆಮ್ಮ', ta: 'இருமல்', te: 'దగ్గ' }
  },
  {
    id: 'cold',
    label: 'Cold / blocked nose',
    re: /\bcold\b|runny nose|sneez|blocked nose|stuffy|जुकाम|नाक\s*बह|सर्दी|ಜಲದರ|ஜலதோஷம்|சளி|மூக்கடைப்பு|జలదర/,
    native: { en: 'cold', hi: 'जुकाम', kn: 'ಜಲದರ', ta: 'ஜலதோஷம்', te: 'జలదర' }
  },
  {
    id: 'vomiting',
    label: 'Vomiting / nausea',
    re: /vomit|\bnausea\b|feeling\s*sick|throwing\s*up|उलटी|जी\s*मिचलाहट|\bulti\b|ವಾಂತಿ|ಬಾಯಾರಿಕೆ|வாந்தி|குமட்டல்|వాంతులు|వాంతి/,
    native: { en: 'vomiting', hi: 'उलटी', kn: 'ವಾಂತಿ', ta: 'வாந்தி', te: 'వాంతులు' }
  },
  {
    id: 'looseStools',
    label: 'Loose stools',
    re: /loose\s*(motions?|stools?)|\bdiarr|\bdysent|दस्त|ಭೇದಿ|பேதி|வயிற்றுப்போக்கு|విరేచనాలు/,
    native: { en: 'loose stools', hi: 'दस्त', kn: 'ಭೇದಿ', ta: 'பேதி', te: 'విరేచనాలు' }
  },
  {
    id: 'dizziness',
    label: 'Dizziness / giddiness',
    re: /\bdizz|\bgidd|\bvertigo\b|चक्कर|सिर\s*घूम|ತಲೆ\s*ಸುತ್ತು|தலைச்சுற்றல்|தலை\s*சுற்ற|తల\s*తిరగ|తలతిరుగ|మైకము/,
    native: { en: 'dizziness', hi: 'चक्कर', kn: 'ತಲೆ ಸುತ್ತು', ta: 'தலைச்சுற்றல்', te: 'తల తిరగడం' }
  },
  {
    id: 'weakness',
    label: 'Weakness / tiredness',
    re: /\bweak(ness)?\b|\btired|\bfatigue\b|no\s*energy|कमजोरी|थकान|ದೌರ್ಬಲ್ಯ|பலசீலம்|சோர்வு|బలహీనత|అలసట/,
    native: { en: 'weakness', hi: 'कमजोरी', kn: 'ದೌರ್ಬಲ್ಯ', ta: 'பலசீலம்', te: 'బలహీనత' }
  },
  {
    id: 'rash',
    label: 'Rash / itching',
    re: /\brash|\bitch|दाने|खुजली|ದದ್ದು|ಅರಿಕೆ|அரிப்பு|దద్దులు|దురద/,
    native: { en: 'rash', hi: 'दाने', kn: 'ದದ್ದು', ta: 'அரிப்பு', te: 'దద్దులు' }
  },
  {
    id: 'throatPain',
    label: 'Throat pain',
    re: /sore\s*throat|throat\s*(pain|infection)|गले\s*(में\s*)?(दर्द|खराश)|ಗಂಟಲು\s*(ನೋವು|बೇನೆ)|தொண்டை\s*வலி|గొంతు\s*నొప్పి/,
    native: { en: 'throat pain', hi: 'गले में दर्द', kn: 'ಗಂಟಲು ನೋವು', ta: 'தொண்டை வலி', te: 'గొంతు నొప్పి' }
  },
  {
    id: 'toothache',
    label: 'Tooth pain',
    re: /tooth\s*(ache|pain)|दांत|दाँत|ಹಲ್ಲು\s*ನೋವು|பல்\s*வலி|పన్ను\s*నొప్పి/,
    native: { en: 'tooth pain', hi: 'दांत दर्द', kn: 'ಹಲ್ಲು ನೋವು', ta: 'பல் வலி', te: 'పన్ను నొప్పి' }
  },
  {
    id: 'earPain',
    label: 'Ear pain',
    re: /\bear\s*(ache|pain)\b|कान\s*(में\s*)?दर्द|ಕಿವಿ\s*ನೋವು|காது\s*வலி|చెవి\s*నొప్పి/,
    native: { en: 'ear pain', hi: 'कान दर्द', kn: 'ಕಿವಿ ನೋವು', ta: 'காது வலி', te: 'చెవి నొప్పి' }
  },
  {
    id: 'urineProblems',
    label: 'Burning urine / urine problem',
    re: /burning\s*(urine|micturition)|urine\s*(problem|infection)|\buti\b|सूजाक|पेशाब\s*(में\s*)?(जलन|दर्द|जल)|ಮೂತ್ರ\s*(ಉರಿ|ನೋವು|ಸಮಸ್ಯೆ)|சிறுநீர்\s*எரிச்சல்|మూత్రం\s*మంట/,
    native: { en: 'burning urine', hi: 'पेशाब में जलन', kn: 'ಮೂತ್ರದಲ್ಲಿ ಉರಿ', ta: 'சிறுநீரில் எரிச்சல்', te: 'మూత్రంలో మంట' }
  }
];

// ── Other illnesses ────────────────────────────────────────────────────────
export const ILLNESSES = [
  { id: 'diabetes', label: 'Diabetes', re: /diabet|\bsugar\b|blood\s*sugar|शुगर|मधुमेह|सुगर|ಸಕ್ಕರೆ|ಮಧುಮೇಹ|ಶುಗರ್|சர்க்கரை|நீரிழிவு|ஷுகர்|షుగర్|మధుమేహం/, native: { en: 'diabetes', hi: 'मधुमेह (शुगर)', kn: 'ಮಧುಮೇಹ (ಸಕ್ಕರೆ)', ta: 'சர்க்கரை நோய்', te: 'మధుమేహం (షుగర్)' } },
  { id: 'hypertension', label: 'High blood pressure', re: /\bbp\b|blood\s*pressure|hypertension|बी\.?पी\.?|रक्तचाप|ब्लड\s*प्रेशर|ರಕ್ತದೊತ್ತಡ|ಬಿ\.?ಪಿ\.?|ரத்த\s*அழுத்தம்|பி\.?பி|రక్తపోటు|బీ\.?పీ/, native: { en: 'high blood pressure', hi: 'उच्च रक्तचाप (बीपी)', kn: 'ರಕ್ತದೊತ್ತಡ (ಬಿಪಿ)', ta: 'ரத்த அழுத்தம்', te: 'రక్తపోటు (బీపీ)' } },
  { id: 'asthma', label: 'Asthma', re: /asthma|wheez|अस्थमा|दमा|ಅಸ್ತಮಾ|ಉಬ್ಬಸ|ದಮ್ಮು|ஆஸ்துமா|ఆస్తమా|దమ్ము/, native: { en: 'asthma', hi: 'अस्थमा', kn: 'ಅಸ್ತಮಾ (ದಮ್ಮು)', ta: 'ஆஸ்துமா', te: 'ఆస్తమా (దమ్ము)' } },
  { id: 'heart', label: 'Heart disease', re: /heart\s*(disease|problem|attack|failure|condition)|\bcardiac\b|दिल\s*(का|की)\s*(बीमारी|दौरा)|हार्ट\s*(अटैक|का\s*दौरा)|ಹೃದಯ\s*(ಕಾಯಿಲೆ|ಸಮಸ್ಯೆ|ರೋಗ)|மாரடைப்பு|இதய\s*(நோய்|பிரச்சனை)|గుండె\s*(జబ్బు|పోటు|వ్యాధి)|హార్ట్/, native: { en: 'heart disease', hi: 'दिल की बीमारी', kn: 'ಹೃದಯದ ಕಾಯಿಲೆ', ta: 'இதய நோய்', te: 'గుండె జబ్బు' } },
  { id: 'thyroid', label: 'Thyroid disorder', re: /thyroid|थायराइड|ಥೈರಾಯ್ಡ್|தைராய்டு|థైరాయ్డ్/, native: { en: 'thyroid disorder', hi: 'थायराइड', kn: 'ಥೈರಾಯ್ಡ್', ta: 'தைராய்டு', te: 'థైరాయ్డ్' } },
  { id: 'kidney', label: 'Kidney disease', re: /kidney|गुर्दा|किडनी|ಮೂತ್ರಪಿಂಡ|ಕಿಡ್ನಿ|சிறுநீரக|మూత్రపిండ|కిడ్నీ/, native: { en: 'kidney disease', hi: 'किडनी की बीमारी', kn: 'ಮೂತ್ರಪಿಂಡದ ಕಾಯಿಲೆ', ta: 'சிறுநீரக நோய்', te: 'మూత్రపిండ వ్యాధి' } },
  { id: 'anaemia', label: 'Anaemia', re: /anemi|low\s*(ha?emoglobin|\bhb\b)|खून\s*की\s*कमी|अनीमिया|ರಕ್ತದ\s*ಕೊರತೆ|ಅನೀಮಿಯಾ|இரத்த\s*குறைபாடு|அனீமியா|రక్తహీనత|అనీమియా/, native: { en: 'anaemia', hi: 'खून की कमी', kn: 'ರಕ್ತದ ಕೊರತೆ', ta: 'இரத்த குறைபாடு', te: 'రక్తహీనత' } }
];

// Words that make an illness mention a non-finding ("BP is normal").
export const BENIGN = /normal|\bfine\b|\bok(ay)?\b|ठीक|सामान्य|नॉर्मल|नार्मल|ಸಾಮಾನ್ಯ|சரி|సరిగా|మామూలు/;

// ── Medicines: canonical name + pattern (specific names first) ────────────
export const MEDICINES = [
  ['Paracetamol', /paracetamol|acetaminophen|\bdolo\b|\bcrocin|\bcalpol\b|पैरासिटामोल|डोलो|क्रोसिन|ಪ್ಯಾರಸಿಟಮಾಲ್|ಡೊಲೊ|ಕ್ರೋಸಿನ್|பாராசிடமால்|டோலோ|குரோசின்|పారాసిటమాల్|డోలో|క్రోసిన్/],
  ['Ibuprofen', /ibuprofen|brufen|combiflam|इबुप्रोफेन|ಇಬುಪ್ರೋಫೇನ್|இபுபுரோஃபென்|ఇబుప్రోఫెన్/],
  ['Aspirin', /aspirin|disprin|ecosprin|एस्पिरिन|आस्पिरिन|ಆಸ್ಪಿರಿನ್|ஆஸ்பிரின்|ఆస్పిరిన్/],
  ['Azithromycin', /azithro|एज़िथ्रोमाइसिन|अजिथ्रोमाइसिन|ಅಝಿಥ್ರೋಮೈಸಿನ್|அஸித்ரோமைசின்|అజిథ్రోమైసిన్/],
  ['Amoxicillin', /amoxicil|\bmox\b|novamox|एमोक्सिसिलिन|अमोक्सिसिलिन|ಅಮೊಕ್ಸಿಸಿಲಿನ್|அமாக்ஸிசிலின்|అమోక్సిసిలిన్/],
  ['Cefixime / cephalosporin', /cefixim|ceftriax|cefurox|cefpod|सेफिक्सिम|ಸೆಫಿಕ್ಸಿಮ್|செஃபிக்ஸிம்|సెఫిక్సిమ్/],
  ['Ciprofloxacin', /ciproflox/],
  ['Ofloxacin + ornidazole (O2)', /oflox|ornidazole|\bo2\b/],
  ['Metronidazole', /metronidazole|flagyl|metrogyl|मेट्रोनिडाजोल|ಮೆಟ್ರೋನಿಡಾಜೋಲ್|மெட்ரோனிடாசோல்|మెట్రోనిడాజోల్/],
  ['Metformin', /metformin|glycomet|मेटफ[ॉो]र्मिन|ಮೆಟ್ಫಾರ್ಮಿನ್|மெட்(ஃ)?பார்மின்|మెట్ఫార్మిన్/],
  ['Sulfonylurea (glimepiride etc.)', /glimepiride|glipizide|gliclazide|glibenclamide|glyburide|glynase|ग्लिमेपिराइड|ಗ್ಲಿಮೆಪಿರೈಡ್|கிளிமெபிரைடு|గ్లిమెపిరైడ్/],
  ['Pioglitazone', /pioglitazone|pionorm/],
  ['Insulin', /insulin|इंसुलिन|इन्सुलिन|ಇನ್ಸುಲಿನ್|இன்சுலின்|ఇన్సులిన్/],
  ['Gliptin (sitagliptin etc.)', /sitagliptin|januvia|vildagliptin|teneligliptin|linagliptin/],
  ['Amlodipine', /amlodipine|amlopres|amlocare|[एअ]म्ल[ोॉ][दड]िपिन|ಅಮ್ಲೋಡಿಪಿನ್|அம்லோடிபைன்|ఏమ్లోడిపిన్/],
  ['Atenolol', /atenolol|\baten\b|एटेनोलोल|ಎಟೆನೊಲೊಲ್|ஏடெனாலோல்|ఎటెనలోల్/],
  ['Metoprolol', /metoprolol|metolar|betaloc/],
  ['Losartan', /losartan|repace|लोसार्टन|ಲೊಸಾರ್ಟನ್|லோசார்டன்|లొసర్టన్/],
  ['Telmisartan', /telmisartan|\btelma\b|telvas/],
  ['ACE inhibitor (ramipril etc.)', /ramipril|cardace|enalapril|lisinopril/],
  ['Hydrochlorothiazide', /hydrochlorothiazide|\bhctz\b|thiazide/],
  ['Furosemide', /furosemide|lasix/],
  ['Spironolactone', /spironolactone|aldactone/],
  ['Statin (atorvastatin etc.)', /atorvastatin|atorva\b|rosuvastatin|rosuvas|statin/],
  ['Clopidogrel', /clopidogrel|clopivas|plavix/],
  ['Antacid / PPI', /omeprazole|pantoprazole|rabeprazole|esomeprazole|antacid|gelusil|digene|pantocid|ranitidine|rantac|aciloc/],
  ['Antihistamine', /cet?trizine|levocetirizine|fexofenadine|allegra|zyrtec|alerzine|सेट्रीज़ीन|ಸೆಟ್ರಿಜಿನ್|செட்ரிசின்|సెట్రిజిన్/],
  ['Inhaler (salbutamol etc.)', /salbutamol|albuterol|asthalin|inhaler|budecort|foracort|सैल्बुटामोल|ಸಾಲ್ಬುಟಾಮೊಲ್|சால்புடமால்|సాల్బుటమాల్/],
  ['Prednisolone', /prednisolone|wysolone|omnacortil|\bsteroids?\b/],
  ['Thyroxine', /thyroxine|eltroxin|thyronorm|levothyroxine|थायरोक्सिन|ಥೈರಾಕ್ಸಿನ್|தைராக்ஸின்|థైరాక్సిన్/],
  ['Diclofenac', /diclofenac|voveran|डाइक्लोफेनाक|ಡೈಕ್ಲೋಫೆನಾಕ್|டைக்லோஃபெனாக்|డైక్లోఫెనాక్/],
  ['Aceclofenac', /aceclofenac|aceclo\b|zerodol/],
  ['Naproxen', /naproxen/],
  ['Tramadol', /tramadol|ultracet/],
  ['Chloroquine', /chloroquine/],
  ['Montelukast', /montelukast|montair|montek/],
  ['Iron supplement', /\biron\b|ferrous|आयरन|ಐರನ್|ஐரன்|ఐరన్/],
  ['Folic acid', /folic\s*acid|फोलिक\s*एसिड|ಫೋಲಿಕ್\s*ಆಸಿಡ್|போலிக்|ఫోలిక్/],
  ['Vitamin D / calcium', /vitamin\s*d|calcium|shelcal|कैल्शियम|ಕ್ಯಾಲ್ಶಿಯಂ|கால்சியம்|కాల్షియం/],
  ['Cough syrup', /cough syrup|ascoril|benadryl|\bsyrup\b/],
  ['Cold and flu medicine', /sinarest|d-cold|lemolate|cheston/],
  ['Blood pressure medicine (name not stated)', /(bp|blood\s*pressure|pressure)\s*(medicine|tablet|tabletka|medication|pills?)/],
  ['Diabetes medicine (name not stated)', /(sugar|diabetes|blood\s*sugar)\s*(medicine|tablet|medication|pills?)/],
  ['Thyroid medicine (name not stated)', /thyroid\s*(medicine|tablet|medication|pills?)/]
];

// Generic words for "medicine" in each language (including romanised Hindi).
export const MED_GENERIC =
  /\b(medicine|medicines|medication|medications|tablet|tablets|tabs?|pills?|capsules?|syrup|injection|dose|dawa|dawai|goli)\b|दवा|दवाई|गोली|कैप्सूल|सिरप|टैबलेट|ಔಷಧ|ಮಾತ್ರೆ|ಗುಳಿಗೆ|ಕ್ಯಾಪ್ಸೂಲ್|ಸಿರಪ್|மருந்து|மாத்திரை|காப்ஸூல்|சிரப்|మందు|మాత్రలు|టాబ్లెట్|క్యాప్సూల్/;

export const ALLERGY = /allerg|एलर्जी|अलर्जी|ಅಲರ್ಜಿ|ஒவ்வாமை|அலர்ஜி|అలెర్జీ|ఎలర్ಜి|అలర్ಜೀ/;

// Substances that count as an allergy detail when the patient answers the
// allergy question without using the word "allergy" ("penicillin", "dust").
export const ALLERGY_DETAIL_CUE =
  /penicillin|sulpha|sulfa|sulfonamide|aspirin|nsaid|ibuprofen|dust|pollen|food|milk|egg|peanut|shellfish|prawn|brinjal|धूल|मिलन|खाना|दवा|दवाई|ಧೂಳು|ಔಷಧ|மருந்து|தூசி|உணவு|మందు|ధూళి|ఆహారం/;

// "I stopped the tablet" is a denial, not a current medicine.
export const MED_STOP = /stopped|stop taking|no longer|quit|बंद कर|छोड़|ನಿಲ್ಲಿಸ|ಬಿಟ್ಟ|நிறுத்தி|ఆపేసి|మానేసి/;

// Negation words. Bare Hindi "ना" is left out on purpose: it is also the
// ending of many ordinary verbs (खाना, होना) and would false-positive.
// The lookaheads exclude Kannada "ಇಲ್ಲಿ" (here) and Tamil "இல்லம்" (house).
export const NEGATION =
  /\b(no|not|never|none|nothing|nahi|nahin|nahiin|illa|don'?t|dont|cannot|can'?t)\b|नहीं|नही|बिल्कुल\s*नहीं|ಇಲ್ಲ(?!ಿ)|ಬೇಡ|இல்ல(?!ம)|வேண்டாம்|மாட்டேன்|లేదు|కాదు|వద్దు/;

// ── Bare yes / no answers (the whole utterance) ───────────────────────────
const YES_WORDS =
  'yes|ya|yeah|yep|sure|ok(ay)?|correct|right|haan|han|ha|ji|sahi|bilkul|हां|हाँ|जी|सही|बिल्कुल|हुज़ूर|ಹೌದು|ಸರಿ|ಅದೇ|ಓಕೆ|ஆமா|ஆம்|ஆமாம்|சரி|ஓகே|అవును|సరే|సరు|ఓకే|కరెక్టు';
const NO_WORDS =
  'no|nope|nah|naah|nahi|nahin|nahiin|nai|illa|wrong|incorrect|nothing|none|नहीं|नही|गलत|कुछ\\s*नहीं|ಇಲ್ಲ|ಇಲ್ಲಾ|ತಪ್ಪು|இல்ல|இல்லை|இல்லே|தப்பு|కాదు|లేదు|తప్పు';
const POLITE = 'ji|sir|madam|जी';
export const BARE_YES = new RegExp(`^(?:${YES_WORDS})(?:\\s+(?:${YES_WORDS}|${POLITE}))*[\\s!.।]*$`, 'i');
export const BARE_NO = new RegExp(`^(?:${NO_WORDS})(?:\\s+(?:${NO_WORDS}|${POLITE}))*[\\s!.।]*$`, 'i');
// Any yes word anywhere in the utterance. Used only as a veto: an answer that
// contains a yes is never treated as a denial, however it is phrased.
export const ANY_YES = new RegExp(`(?:^|[\\s,!?।])(?:${YES_WORDS})(?=$|[\\s,!.।])`, 'i');

// "I don't know" is neither yes nor no: the field stays "not stated".
export const UNCERTAIN =
  /\b(not sure|don'?t know|dont know|do not know|not certain|can'?t say|cannot say|maybe|perhaps|no idea|not remember|don'?t remember|dont remember|forgot|pata\s*nahi[nn]?|nahi[nn]?\s*pata|malum\s*nahi[nn]?|yaad\s*nahi[nn]?|gottilla|theriyala|teliyadu)\b|पता\s*नहीं|याद\s*नहीं|शायद|मालूम\s*नहीं|नहीं\s*पता|ಗೊತ್ತಿಲ್ಲ|ನೆನಪಿಲ್ಲ|ಬಹುಶಃ|தெரியவில்லை|ஞாபகம்\s*இல்லை|கண்டிப்பாக\s*இல்லை|తెలియదు|గుర్తు\s*లేదు|బావుంటుంది/;

// ── Requests for a diagnosis or a medicine (AROVIA never answers these) ────
export const REQUEST_CUE =
  /\b(what|which|can you|could you|please tell|please give|tell me|give me|suggest|should i|shall i|can i|do i have|is it|prescribe|recommend)\b|क्या (दवा|दवाई|लूं|खाऊँ|खाऊं|करूँ|करूं)|कौन सी|दवा (बता|दे|चाहिए)|दवाई (बता|दे|चाहिए)|बीमारी क्या|बताइए|बताओ|दीजिए|ಯಾವ (ಔಷಧ|ಮಾತ್ರೆ|ಗುಳಿಗೆ)|ಔಷಧ (ಹೇಳಿ|ಕೊಡಿ|ಸೂಚಿಸಿ|ಬೇಕು)|ಮಾತ್ರೆ (ಹೇಳಿ|ಕೊಡಿ|ಬೇಕು)|ಏನು (ಔಷಧ|ಕಾಯಿಲೆ|ರೋಗ|ಮಾಡಬೇಕು)|ಹೇಳಿ|ಕೊಡಿ|எந்த (மருந்து|மாத்திரை)|மருந்து (சொல்லு|கொடு|எது|வேணும்)|மாத்திரை (சொல்லு|கொடு|எது)|என்ன (மருந்து|மாத்திரை|நோய்|செய்யணும்)|நோய் என்ன|சொல்லுங்க|கொடுங்க|ఏం (మందు|మాత్ర|వ్యాధి|చేయాలి)|ఏ (మందు|మాత్ర)|మందు (చెప్పండి|ఇవ్వండి|వాడాలి|కావాలి)|మాత్రలు (చెప్పండి|ఇవ్వండి|కావాలి)|వ్యాధి ఏమిటి|చెప్పండి|ఇవ్వండి/;
export const MED_TOPIC =
  /\b(medicine|medicines|medication|tablet|tablets|pill|pills|dose|dosage|antibiotic|prescription|dawa|dawai|goli)\b|दवा|दवाई|गोली|टैबलेट|ಔಷಧ|ಮಾತ್ರೆ|ಗುಳಿಗೆ|மருந்து|மாத்திரை|మందు|మాత్రలు/;
export const DIAG_TOPIC =
  /\b(disease|diagnosis|what do i have|what is (wrong|this|it)|do i have|what to do|dengue|malaria|typhoid|chikungunya|covid|swine flu)\b|बीमारी|रोग|डेंगू|मलेरिया|टाइफाइड|क्या है|क्या हुआ|क्या करूँ|क्या करूं|ರೋಗ|ಕಾಯಿಲೆ|ಡೆಂಗ್ಯೂ|ಮಲೇರಿಯಾ|ಏನು ಆಗಿದೆ|நோய்|டெங்கி|மலேரியா|என்ன (நோய்|பிரச்சனை|செய்யணும்|ஆனது)|వ్యాధి|డెంగ్యూ|మలేరియా|ఏం (చేయాలి|జరిగింది)/;

// ── Severity words ─────────────────────────────────────────────────────────
// STRONG terms are unambiguous. WEAK terms (very / a little) are only trusted
// when the patient is answering the severity question itself.
export const SEVERITY_STRONG = {
  mild: new RegExp(
    `\\bmild\\b|\\bslight(ly)?\\b|\\bnot (that |so |very )?bad\\b|halk[aei]|हल्क|थोड़|थोडा|${w('कम', DEV)}|ಹಗುರ|ಸ್ವಲ್ಪ|ಕಡಿಮೆ|லேசா|சிறிது|குறைவு|తేలికగా|తక్కువ`,
    'i'
  ),
  medium: /\bmoderate\b|\bmedium\b|madhyam|मध्यम|ठीक\s*ठाक|ಮಧ್ಯಮ|மத்தியமா|மிதமான|మధ్యమ/i,
  severe: /\bsevere\b|\bvery bad\b|\breally bad\b|\b(very|really|so)\s+painful\b|\bterrible\b|\bunbearable\b|\bexcruciating\b|\bworst\b|\bhigh\s+(fever|temperature|pain)\b|gambhir|zyada|jyada|गंभीर|असह्य|तेज़?\s*(बुखार|दर्द|ज्वर)|(?:बुखार|दर्द|ज्वर)\s*(?:बहुत\s*)?(?:तेज़?|ज़्यादा|ज्यादा|ऊँचा)|बहुत\s*(?:तेज़?|ज़्यादा|ज्यादा|ऊँचा)|ಜ್ವರ\s*(?:ತುಂಬಾ|ಹೆಚ್ಚು|ತೀವ್ರ)|ತೀವ್ರ|ಸಹಿಸಲಾಗದ|காய்ச்சல்\s*(?:ரொம்ப|அதிகம்|மிகவும்|கடுமை)|கடுமை|தாங்க முடியாத|జ్వరం?\s*(?:ఎక్కువ|చాలా|తీవ్ర)|తీవ్ర|తట్టుకోలేని/i
};
export const SEVERITY_WEAK = {
  mild: /\blittle\b|\ba bit\b|thod[aei]|ತುಸು|கொஞ்சம்|కొంచెం/i,
  severe: /\bvery\b|\btoo\b|\bextremely\b|\bbad\b|bahut|ಹೆಚ್ಚು|ತುಂಬಾ|ரொம்ப|அதிக|மிகவும்|ఎక్కువ|చాలా/i
};

// ── Number words (digits are handled separately) ───────────────────────────
export const NUMBER_WORDS = {
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100,
  couple: 2, half: 0.5,
  // romanised Hindi
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, chhah: 6, saat: 7, aath: 8, nau: 9, das: 10, pandrah: 15, bees: 20, tees: 30,
  dedh: 1.5, adha: 0.5, aadha: 0.5, aadhi: 0.5, adhi: 0.5,
  // Devanagari (Hindi)
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'पंद्रह': 15, 'बीस': 20, 'तीस': 30,
  'डेढ़': 1.5, 'डेढ': 1.5, 'आधा': 0.5, 'आधी': 0.5, 'आधे': 0.5,
  // Kannada
  'ಒಂದು': 1, 'ಎರಡು': 2, 'ಮೂರು': 3, 'ನಾಲ್ಕು': 4, 'ಐದು': 5, 'ಆರು': 6,
  'ಏಳು': 7, 'ಎಂಟು': 8, 'ಒಂಬತ್ತು': 9, 'ಹತ್ತು': 10, 'ಹನ್ನೊಂದು': 11, 'ಹನ್ನೆರಡು': 12,
  'ಹದಿನೈದು': 15, 'ಇಪ್ಪತ್ತು': 20, 'ಮೂವತ್ತು': 30,
  'ಒಂದೂವರೆ': 1.5, 'ಅರ್ಧ': 0.5,
  // Tamil
  'ஒன்று': 1, 'ஒரு': 1, 'இரண்டு': 2, 'மூன்று': 3, 'மூணு': 3, 'நான்கு': 4, 'நாலு': 4, 'ஐந்து': 5, 'ஆறு': 6,
  'ஏழு': 7, 'எட்டு': 8, 'ஒன்பது': 9, 'பத்து': 10, 'பதினைந்து': 15, 'இருபது': 20, 'முப்பது': 30,
  'ஒன்றரை': 1.5, 'அரை': 0.5,
  // Telugu
  'ఒకటి': 1, 'ఒక': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'ఆరు': 6, 'ఏడు': 7, 'ఎనిమిది': 8,
  'తొమ్మిది': 9, 'పది': 10, 'పదకొండు': 11, 'పదిహేను': 15, 'ఇరవై': 20, 'ముప్ఫై': 30,
  'ఒకటిన్నర': 1.5, 'సగం': 0.5
};
// Fillers allowed between a number and its unit ("a couple of days").
export const FILLERS = new Set(['a', 'an', 'of', 'the', 'एक', 'ಒಂದು', 'ஒரு', 'ఒక']);

// ── Duration units ─────────────────────────────────────────────────────────
// Latin tokens match exactly; Indic roots match at the start of a token so
// that inflected forms (ದಿನಗಳಿಂದ, நாட்களாக, రోజులుగా) are recognised.
export const UNITS = [
  { unit: 'hour', latin: ['hour', 'hours', 'hr', 'hrs', 'ghanta', 'ghante', 'gante'], roots: ['घंट', 'गंट', 'ಗಂಟೆ', 'மணி', 'గంట'] },
  { unit: 'day', latin: ['day', 'days', 'din', 'dino', 'dine', 'dinon', 'dinoon'], roots: ['दिन', 'ದಿನ', 'நாள', 'நாட்', 'రోజు'] },
  { unit: 'week', latin: ['week', 'weeks', 'hafte', 'hapte', 'hafte', 'saptaah', 'saptah'], roots: ['हफ्त', 'सप्ताह', 'ವಾರ', 'வார', 'వార'] },
  { unit: 'month', latin: ['month', 'months', 'mahina', 'mahine', 'mahino', 'mahinoon', 'mahineon'], roots: ['महीन', 'महिन', 'ತಿಂಗಳ', 'மாத', 'నెల'] },
  { unit: 'year', latin: ['year', 'years', 'saal', 'saalon', 'sal'], roots: ['साल', 'वर्ष', 'ವರ್ಷ', 'ஆண்டு', 'வருஷ', 'సంవత్సర', 'ఏడ'] }
];
// Words that follow an age ("5 years old"), not a duration.
export const AGE_WORDS = /^(old|उम्र|ವಯಸ್ಸು|வயது|వయస్సు|saal|साल|ವರ್ಷದ|வயதின)/;

// "Since when" markers that carry a duration of their own.
export const TIME_MARKERS = [
  { days: 2, re: /day before yesterday|parso|परसों|ಮೊನ್ನೆ|మొన్న/ },
  { days: 1, re: /yesterday|kal se|kal din|kal subah|कल से|कल सुबह|कल दिन|ನಿನ್ನೆ|நேற்று|నిన్న/ },
  { days: 0, re: /\btoday\b|\baaj\b|आज(?!कल)|ಇಂದು|இன்று|ఈ రోజు|ఈరోజు|this morning|since morning|subah se|सुबह से|last night/ }
];

// ── Dose and frequency words captured next to a medicine name ─────────────
export const DOSE_RE = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|ml|units?)\b/i;
export const FREQ = [
  [/\bonce\b|एक बार|ಒಮ್ಮೆ|ஒரு முறை|ఒకసారి/, 'once a day'],
  [/twice|two times|दिन में दो बार|दो बार|ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ|ಎರಡು बಾರಿ|இரு முறை|రెండుసార్లు/, 'twice a day'],
  [/thrice|three times|दिन में तीन बार|तीन बार|ಮೂರು ಬಾರಿ|மூன்று முறை|மூணு முறை|మూడుసార్లు|మూడు సార్లు/, 'three times a day'],
  [/\bdaily\b|every day|रोज़?|ರೋಜು|தினமும்|రోజు|ప్రతిరోజు/, 'daily'],
  [/\bmorning\b|सुबह|ಬೆಳಿಗ್ಗೆ|காலை|ఉదయం/, 'in the morning'],
  [/\bnight\b|\bbedtime\b|रात|ರಾತ್ರಿ|இரவு|రాత్రి/, 'at night'],
  [/after (food|meals?|lunch|dinner)|खाने के बाद|ಊಟದ ನಂತರ|சாப்பாட்டுக்கு பிறகு|తిన్న తర్వాత/, 'after food'],
  [/before (food|meals?)|खाने से पहले|ಊಟಕ್ಕೆ ಮೊದಲು|சாப்பாட்டுக்கு முன்|తినే ముందు/, 'before food']
];

// Split an utterance into clauses so that "no diabetes but I have BP" is
// understood as two statements with opposite polarity.
export const CLAUSE_SPLIT =
  /[,.;!?।،、]|\b(?:and|but|also|plus)\b|और|लेकिन|परंतु|किंतु|ಮತ್ತು|ಆದರೆ|மற்றும்|ஆனால்|இன்னும்|మరియు|కానీ|కాని/;

// Term for a complaint / illness in the patient's language (for the read-back).
export function nativeTerm(entry, langKey) {
  return (entry.native && (entry.native[langKey] || entry.native.en)) || entry.label;
}
