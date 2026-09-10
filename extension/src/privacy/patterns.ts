// regex + lightweight heuristic detectors for PII / sensitive tokens.
// each detector returns the pii type and a confidence. this is the "fast path"
// classifier that runs on every text string (from DOM or OCR).

export interface PatternHit {
  type: string;
  confidence: number;
}

interface Detector {
  type: string;
  re: RegExp;
  confidence: number;
}

// note: order matters - more specific/secret patterns first.
const DETECTORS: Detector[] = [
  // secrets
  { type: "SECRET", re: /\b(?:GS|SK|AK|KEY)[-_][A-Za-z0-9]{2,}(?:[-_][A-Za-z0-9]{2,})+\b/, confidence: 0.95 },
  { type: "SECRET", re: /\b(?:api[_-]?key|secret|token|password)\b\s*[:=]\s*\S+/i, confidence: 0.9 },
  // one time codes (6 digit standalone) - contextual, lower confidence
  { type: "OTP", re: /\b\d{6}\b/, confidence: 0.45 },
  // payment card (13-19 digits, spaced or not)
  { type: "CARD", re: /\b(?:\d[ -]?){13,19}\b/, confidence: 0.8 },
  // email
  { type: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, confidence: 0.97 },
  // indian phone (+91 or 10 digit starting 6-9)
  { type: "PHONE", re: /(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/, confidence: 0.85 },
  // aadhaar (12 digits grouped 4-4-4)
  { type: "AADHAAR", re: /\b\d{4}\s?\d{4}\s?\d{4}\b/, confidence: 0.7 },
  // pan (5 letters, 4 digits, 1 letter)
  { type: "PAN", re: /\b[A-Z]{5}\d{4}[A-Z]\b/, confidence: 0.9 },
  // geographic coordinates (lat/long with N/S/E/W or signed decimals pair)
  { type: "COORD", re: /\b\d{1,3}\.\d+\s?[NS],?\s*\d{1,3}\.\d+\s?[EW]\b/i, confidence: 0.9 },
  // mission / spacecraft identifiers (letters-digits with slash or dash, isro style)
  { type: "MISSION_ID", re: /\b[A-Z]{2,6}-?[A-Z]?\d{1,3}(?:\/[A-Z]{2,6}-\d{2,3}[A-Z]?)?\b/, confidence: 0.55 },
  // ticket ids
  { type: "TICKET_ID", re: /\b(?:ANOM|TCK|INC|BUG)-\d{3,6}\b/, confidence: 0.85 },
  // dates (iso or with time)
  { type: "LAUNCH_DATE", re: /\b\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?\b/, confidence: 0.6 },
];

// common english/indian given names used to boost PERSON detection.
// this is a tiny gazetteer standing in for a full NER model on the fast path.
const NAME_HINTS = new Set(
  [
    "dr", "mr", "mrs", "ms", "prof",
    "rahul", "sneha", "vikram", "ananya", "meghna", "rao", "iyer", "menon",
    "krishnan", "pillai", "sharma", "kumar", "singh", "reddy", "nair", "das",
  ].map((s) => s.toLowerCase())
);

/**
 * detect a PERSON name. requires a gazetteer signal (title/known name token)
 * to avoid flagging Title-Case UI labels like "Submit Report" or "Flight
 * Director" as people. structured PII (email/phone) usually co-occurs with real
 * names anyway, and the vision/OCR path adds coverage.
 */
function detectPerson(text: string): PatternHit | null {
  const t = text.trim();
  if (!t || t.length > 60) return null;
  const words = t.replace(/[.,]/g, "").split(/\s+/);
  if (words.length < 1 || words.length > 4) return null;
  let capWords = 0;
  let hint = false;
  for (const w of words) {
    if (/^[A-Z][a-z]+$/.test(w)) capWords++;
    if (NAME_HINTS.has(w.toLowerCase())) hint = true;
  }
  if (hint && capWords >= 1) return { type: "PERSON", confidence: 0.85 };
  return null;
}

/**
 * classify a text string into the most likely PII type.
 * returns null when nothing sensitive is found.
 */
export function detectPII(text: string): PatternHit | null {
  if (!text || !text.trim()) return null;

  const person = detectPerson(text);
  let best: PatternHit | null = person;

  for (const d of DETECTORS) {
    if (d.re.test(text)) {
      if (!best || d.confidence > best.confidence) {
        best = { type: d.type, confidence: d.confidence };
      }
    }
  }
  return best;
}
