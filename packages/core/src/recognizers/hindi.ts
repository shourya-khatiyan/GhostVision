/**
 * Hindi (Devanagari) names and addresses. Hindi has no capital letters, so a
 * name is only taken after a cue word: नाम:, श्री, श्रीमती, कुमारी, पुत्र/पुत्री ...
 * and an address only after पता: or a village/district cue (ग्राम, गाँव, ज़िला, तहसील).
 * Devanagari digits are turned into ascii digits by the analyzer before this runs.
 */

import type { Finding } from "../types";
import type { Recognizer } from "./base";

// a devanagari word: letters and marks, not the danda (।॥) or digits
const W = "[\\u0900-\\u0963\\u0971-\\u097F]+";
const NOT_DEV = "(?<![\\u0900-\\u097F])";

const NAME_CUES = ["पिता का नाम", "पति का नाम", "माता का नाम", "नाम", "श्रीमती", "श्री", "सुश्री", "कुमारी", "सुपुत्र", "सुपुत्री", "पुत्र", "पुत्री", "पत्नी", "आवेदक", "प्रार्थी", "खाताधारक"];
// words that end a name or show the cue was ordinary text ("नाम में क्या रखा है")
const STOP = new Set(
  ("है हैं था थी थे हूँ हूं का की के को से ने में पर और एवं तथा या निवासी पुत्र पुत्री पत्नी उम्र आयु वर्ष साल मोबाइल फोन फ़ोन पता " +
    "जन्म खाता आधार पैन ईमेल ग्राम गाँव गांव जिला ज़िला तहसील पिन क्या कोई यह वह मेरा मेरी मेरे आपका आपकी हमारा जी द्वारा लिए वाले वाली " +
    "दर्ज लिखा बताया बदल सही गलत नहीं भी")
    .split(" "),
);
const RE_NAME = new RegExp(`${NOT_DEV}(?:${NAME_CUES.join("|")})(?![\\u0900-\\u097F])[ \\t]*[:：\\-]?[ \\t]*(?<v>${W}(?:[ \\t]+${W}){0,2})`, "gu");

const ADDR_LABEL = new RegExp(`${NOT_DEV}(?:स्थायी पता|वर्तमान पता|पत्राचार का पता|पता)[ \\t]*[:：\\-][ \\t]*(?<v>[^\\n।]+)`, "gu");
// "ग्राम रामपुर, तहसील सदर, ज़िला सीतापुर, पिन 261001": from the village/house cue up to the district (and PIN if present)
const ADDR_CUE = new RegExp(
  `${NOT_DEV}(?:ग्राम|गाँव|गांव|मकान (?:नं|संख्या)\\.?|म\\.?\\s?नं\\.?|मोहल्ला|वार्ड)(?![\\u0900-\\u097F])[^\\n।]{1,120}?(?:(?:\\u091C\\u093C?|\\u095B)िला|जनपद)[ \\t]*[:\\-]?[ \\t]*${W}(?:[ \\t,\\-]*(?:पिन(?:कोड)?[ \\t]*[:\\-]?[ \\t]*)?[1-9]\\d{2}\\s?\\d{3})?`,
  "gu",
);

export const hindi: Recognizer = {
  id: "hindi",
  pack: "india",
  recognize(text) {
    const out: Finding[] = [];
    for (const m of text.matchAll(RE_NAME)) {
      const parts = m.groups!.v.split(/[ \t]+/);
      const cut = parts.findIndex((p) => STOP.has(p));
      const keep = cut < 0 ? parts : parts.slice(0, cut);
      if (!keep.length) continue;
      const v = keep.join(" ");
      const start = m.index! + m[0].lastIndexOf(m.groups!.v);
      out.push({ type: "PERSON", start, end: start + v.length, text: v, score: 0.85, recognizer: "hindi", reason: "Hindi name after a cue word (नाम, श्री, पुत्र ...)" });
    }
    for (const m of text.matchAll(ADDR_LABEL)) {
      const v = m.groups!.v.replace(/\s+$/, "");
      const start = m.index! + m[0].lastIndexOf(m.groups!.v);
      out.push({ type: "ADDRESS", start, end: start + v.length, text: v, score: 0.88, recognizer: "hindi", reason: "text after a Hindi address label (पता:)" });
    }
    for (const m of text.matchAll(ADDR_CUE)) {
      out.push({ type: "ADDRESS", start: m.index!, end: m.index! + m[0].length, text: m[0], score: 0.8, recognizer: "hindi", reason: "village/house cue up to the district (ग्राम ... ज़िला)" });
    }
    return out;
  },
};
