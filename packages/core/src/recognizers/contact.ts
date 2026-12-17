/** email, phone numbers and postal codes. */

import { patterns } from "./base";

export const contact = patterns("contact", "core", [
  { type: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, score: 0.97, reason: "email address format" },
  // indian mobile: optional +91 / 0 prefix, starts 6-9, 10 digits (allows 5+5 grouping)
  { type: "PHONE", re: /(?:\+91[\s-]?|\b0)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, score: 0.82, context: ["phone", "mobile", "mob", "tel", "contact", "call", "whatsapp", "ph"], boost: 0.15, reason: "Indian mobile number format" },
  // international e.164-ish: +country then 7-13 digits in groups
  { type: "PHONE", re: /\+(?!91)[1-9]\d{0,2}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}\b/g, score: 0.72, context: ["phone", "mobile", "tel", "contact", "call"], boost: 0.2, reason: "international phone format" },
  // landline with std code, e.g. 080-2345 6789 / (022) 2345-6789
  { type: "PHONE", re: /(?:\(0\d{2,4}\)|\b0\d{2,4})[\s-]\d{3,4}[\s-]?\d{4}\b/g, score: 0.55, context: ["phone", "tel", "landline", "office", "contact", "fax"], reason: "landline with area code" },
  // uk mobile 07xxx xxxxxx
  { type: "PHONE", re: /\b07\d{3}[\s-]?\d{3}[\s-]?\d{3}\b/g, score: 0.72, context: ["phone", "mobile", "call", "reach", "tel"], boost: 0.15, reason: "UK mobile format" },
  // us style 617-555-0193
  { type: "PHONE", re: /\b\d{3}[-.]\d{3}[-.]\d{4}\b/g, score: 0.6, context: ["phone", "call", "reach", "tel", "mobile", "cell", "contact", "at"], boost: 0.2, reason: "US phone format" },
  // us style (555) 123-4567
  { type: "PHONE", re: /\(\d{3}\)\s?\d{3}-\d{4}\b/g, score: 0.7, reason: "US phone format" },
  { type: "PIN_CODE", re: /\b[1-9]\d{5}\b/g, score: 0.2, context: ["pin", "pincode", "pin code", "postal", "zip", "post"], boost: 0.45, requireContext: true, reason: "6-digit postal code" },
]);
