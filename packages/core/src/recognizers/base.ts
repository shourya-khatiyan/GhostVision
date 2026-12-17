/** building blocks for recognizers: a regex + optional validator + context words. */

import type { AnalyzeOptions, Finding } from "../types";

export interface Recognizer {
  id: string;
  /** pack this recognizer belongs to, so packs can be switched on and off */
  pack: string;
  recognize(text: string, opts: AnalyzeOptions): Finding[];
}

export interface PatternSpec {
  type: string;
  /** must use the g flag. if it has a named group "v", only that group is the span */
  re: RegExp;
  /** score when the pattern matches (and validates, if a validator is given) */
  score: number;
  /** words that, near the match, raise confidence (e.g. "aadhaar", "phone") */
  context?: string[];
  /** added to the score when a context word is near; default 0.3 */
  boost?: number;
  /** extra check on the matched value (checksum, range) */
  validate?: (value: string) => boolean;
  /** score to use when the validator fails; when omitted the match is dropped */
  invalidScore?: number;
  /** keep the match only if a context word is near */
  requireContext?: boolean;
  /** drop the match when one of these words is near (e.g. "version" before 4.2.10.1) */
  exclude?: string[];
  reason: string;
}

const CONTEXT_BEFORE = 48;
const CONTEXT_AFTER = 24;

// hindi labels that mean the same as an english context word, so every recognizer understands them
const HINDI: Record<string, string[]> = {
  aadhaar: ["आधार", "aadhar"], pan: ["पैन", "पैन कार्ड"], phone: ["फोन", "फ़ोन", "\u095Eोन", "दूरभाष"], mobile: ["मोबाइल", "मो."],
  contact: ["संपर्क"], account: ["खाता", "खाता संख्या", "khata"], bank: ["बैंक"], pin: ["पिन", "पिनकोड", "पिन कोड"],
  email: ["ईमेल", "ई-मेल"], dob: ["जन्म तिथि", "जन्मतिथि"], birth: ["जन्म"], passport: ["पासपोर्ट"], voter: ["मतदाता"],
  card: ["कार्ड"], upi: ["यूपीआई"], ifsc: ["आईएफएससी"], licence: ["लाइसेंस"], vehicle: ["वाहन", "गाड़ी"],
};
const wordRe = new Map<string, RegExp>();
/** true when any context word (or its hindi equivalent) appears just before or after the span */
export function hasContext(text: string, start: number, end: number, words: string[]): boolean {
  const win = text.slice(Math.max(0, start - CONTEXT_BEFORE), Math.min(text.length, end + CONTEXT_AFTER)).toLowerCase();
  return words.flatMap((w) => [w, ...(HINDI[w] ?? [])]).some((w) => {
    let re = wordRe.get(w);
    if (!re) {
      re = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}($|[^a-z0-9])`);
      wordRe.set(w, re);
    }
    return re.test(win);
  });
}

/** make a recognizer from pattern specs */
export function patterns(id: string, pack: string, specs: PatternSpec[]): Recognizer {
  return {
    id,
    pack,
    recognize(text) {
      const out: Finding[] = [];
      for (const s of specs) {
        s.re.lastIndex = 0;
        for (const m of text.matchAll(s.re)) {
          const value = m.groups?.v ?? m[0];
          if (!value) continue;
          const start = (m.index ?? 0) + (m.groups?.v !== undefined ? m[0].indexOf(value) : 0);
          const end = start + value.length;
          let score = s.score;
          let reason = s.reason;
          if (s.validate && !s.validate(value)) {
            if (s.invalidScore === undefined) continue;
            score = s.invalidScore;
            reason += " (checksum failed)";
          }
          if (s.exclude && hasContext(text, start, end, s.exclude)) continue;
          const ctx = s.context ? hasContext(text, start, end, s.context) : false;
          if (s.requireContext && !ctx) continue;
          if (ctx) {
            score = Math.min(0.99, score + (s.boost ?? 0.3));
            reason += ", with a matching label nearby";
          }
          out.push({ type: s.type, start, end, text: value, score, recognizer: id, reason });
        }
      }
      return out;
    },
  };
}
