/** credentials: provider api keys, tokens, private keys, passwords and one-time codes. */

import { patterns, type Recognizer } from "./base";
import { charClasses, entropy } from "../validators";

const keyed = patterns("secrets", "secrets", [
  { type: "API_KEY", re: /\bAKIA[0-9A-Z]{16}\b/g, score: 0.97, reason: "AWS access key id" },
  { type: "API_KEY", re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, score: 0.97, reason: "GitHub token" },
  { type: "API_KEY", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, score: 0.96, reason: "Slack token" },
  { type: "API_KEY", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g, score: 0.95, reason: "AI provider secret key" },
  { type: "API_KEY", re: /\bAIza[0-9A-Za-z_-]{35}\b/g, score: 0.96, reason: "Google API key" },
  { type: "API_KEY", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, score: 0.96, reason: "Stripe secret key" },
  { type: "API_KEY", re: /\bnvapi-[A-Za-z0-9_-]{20,}\b/g, score: 0.96, reason: "NVIDIA API key" },
  { type: "API_KEY", re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, score: 0.93, reason: "JSON web token" },
  { type: "PRIVATE_KEY", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g, score: 0.99, reason: "PEM private key block" },
  { type: "SECRET", re: /\b(?:GS|SK|AK|KEY)[-_][A-Za-z0-9]{2,}(?:[-_][A-Za-z0-9]{2,})+\b/g, score: 0.9, reason: "access-key format" },
  // label: value pairs. only the value is the span
  { type: "PASSWORD", re: /(?<![a-z0-9])(?:password|passwd|pwd|passcode|pass)\b\s*(?:is|:|=|set to|changed to|reset to|updated to)\s*["']?(?<v>[^\s"',;]{3,})/gi, score: 0.9, reason: "value after a password label" },
  { type: "SECRET", re: /(?<![a-z0-9])(?:api[_ -]?key|secret|token|(?:aws[_ -]?)?access[_ -]?key(?:[_ -]?id)?|(?:aws[_ -]?)?secret[_ -]?access[_ -]?key|client[_ -]?secret|auth)\b\s*(?:is|:|=)\s*["']?(?<v>[^\s"',;]{6,})/gi, score: 0.88, reason: "value after a secret/token label" },
  { type: "PASSWORD", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp|ftp|https?):\/\/[^\s:@/]+:(?<v>[^\s@/]+)@/gi, score: 0.98, reason: "password inside a connection URL" },
  { type: "SECRET", re: /[?&](?:token|key|sig|signature|access_token|api_key|apikey|auth|password|secret)=(?<v>[^&\s#]{8,})/gi, score: 0.9, reason: "secret in a URL query" },
  { type: "OTP", re: /\b\d{4,8}\b/g, score: 0.2, context: ["otp", "one time", "one-time", "verification code", "passcode", "2fa", "security code", "auth code", "code is"], boost: 0.5, requireContext: true, reason: "short code labelled as a one-time code" },
]);

/** long random-looking strings (likely keys) that match no known provider format */
const entropyRecognizer: Recognizer = {
  id: "entropy",
  pack: "secrets",
  recognize(text) {
    const out = [];
    for (const m of text.matchAll(/[A-Za-z0-9+/_=-]{24,}/g)) {
      // for key=value judge only the value (request_id=<uuid> is an id, not a key)
      const eq = m[0].lastIndexOf("=", m[0].length - 3);
      const v = eq > 0 ? m[0].slice(eq + 1) : m[0];
      if (v.length < 20) continue;
      // hex-only strings (hashes, uuids) are ids, not keys; labelled hex secrets are caught above
      if (/^[0-9a-f-]+$/i.test(v) || charClasses(v) < 3 || entropy(v) < 3.6) continue;
      const start = m.index! + (eq > 0 ? eq + 1 : 0);
      out.push({ type: "SECRET", start, end: start + v.length, text: v, score: 0.62, recognizer: "entropy", reason: "long high-randomness string (looks like a key)" });
    }
    return out;
  },
};

export const secrets = [keyed, entropyRecognizer];
