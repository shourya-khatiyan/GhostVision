/** Indian government and banking identifiers, validated where a checksum exists. */

import { patterns } from "./base";
import { gstin, verhoeff } from "../validators";

export const india = patterns("india", "india", [
  // real aadhaar numbers pass verhoeff; invented sample numbers only score with a label nearby
  { type: "AADHAAR", re: /(?<![\w-])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\w-])/g, score: 0.92, validate: verhoeff, invalidScore: 0.3, context: ["aadhaar", "aadhar", "uidai", "uid", "aadhaar no"], reason: "12-digit Aadhaar format" },
  { type: "PAN", re: /\b[a-z]{3}[abcfghljptk][a-z]\d{4}[a-z]\b/g, score: 0.3, context: ["pan"], boost: 0.45, requireContext: true, reason: "PAN typed in lowercase, after a PAN label" },
  { type: "PAN", re: /\b[A-Z]{3}[ABCFGHLJPTK][A-Z]\d{4}[A-Z]\b/g, score: 0.88, context: ["pan", "permanent account"], boost: 0.1, reason: "PAN structure (holder-type letter in 4th place)" },
  { type: "GSTIN", re: /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g, score: 0.93, validate: gstin, invalidScore: 0.6, context: ["gst", "gstin"], reason: "GSTIN structure" },
  { type: "IFSC", re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g, score: 0.6, context: ["ifsc", "branch", "bank"], reason: "IFSC structure" },
  // upi handles have no dot after @, which keeps them apart from emails
  { type: "UPI_ID", re: /\b[A-Za-z0-9._-]{2,}@(?:ok)?(?:axis|hdfcbank|hdfc|icici|sbi|ybl|paytm|upi|apl|ibl|axl|kotak|okhdfcbank|okicici|okaxis|oksbi|pthdfc|ptsbi|ptyes|yesbank|idfcbank|barodampay|rbl)\b(?!\.[A-Za-z]{2,})/gi, score: 0.88, reason: "UPI handle" },
  { type: "UPI_ID", re: /\b[A-Za-z0-9._-]{2,}@[a-z]{2,15}\b(?!\.[A-Za-z]{2,})/g, score: 0.3, context: ["upi", "vpa", "gpay", "phonepe", "paytm"], boost: 0.4, requireContext: true, reason: "handle@bank format" },
  { type: "PASSPORT", re: /\b[A-Z][1-9]\d\s?\d{4}[1-9]\b/g, score: 0.35, context: ["passport"], boost: 0.45, reason: "passport number format" },
  { type: "PASSPORT", re: /\b\d{9}\b/g, score: 0.3, context: ["passport"], boost: 0.45, requireContext: true, reason: "9-digit passport number after a passport label" },
  { type: "VOTER_ID", re: /\b[A-Z]{3}\d{7}\b/g, score: 0.4, context: ["voter", "epic", "election"], boost: 0.4, reason: "EPIC voter ID format" },
  { type: "DRIVING_LICENSE", re: /\b[A-Z]{2}[-\s]?\d{2}[-\s]?(?:19|20)\d{2}\d{7}\b/g, score: 0.72, context: ["licence", "license", "dl no", "driving"], reason: "driving licence format" },
  { type: "VEHICLE_REG", re: /\b[A-Z]{2}[-\s]?\d{1,2}[A-Z]?[-\s]?[A-Z]{1,3}[-\s]?\d{4}\b/g, score: 0.6, context: ["vehicle", "registration", "reg no", "car", "bike"], reason: "vehicle number plate format" },
]);
