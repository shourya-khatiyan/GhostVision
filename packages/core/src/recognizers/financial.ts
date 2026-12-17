/** payment cards, bank accounts, IBAN and money amounts. */

import { patterns } from "./base";
import { iban, luhn } from "../validators";

export const financial = patterns("financial", "core", [
  { type: "CARD", re: /\b(?:\d[ -]?){12,18}\d\b/g, score: 0.95, validate: luhn, context: ["card", "visa", "mastercard", "rupay", "credit", "debit"], boost: 0.04, reason: "card number that passes the Luhn checksum" },
  { type: "BANK_ACCOUNT", re: /\b\d{8,18}\b/g, score: 0.2, context: ["account", "a/c", "acct", "ac no", "account no", "account number", "bank"], boost: 0.5, requireContext: true, reason: "long number labelled as an account" },
  { type: "IBAN", re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g, score: 0.92, validate: iban, reason: "IBAN that passes mod-97" },
  { type: "AMOUNT", re: /(?:₹|rs\.?|inr|\$|usd|eur|€)\s?\d{1,3}(?:[,\d]{0,12})(?:\.\d{1,2})?(?:\s?(?:lakh|crore|k|m))?/gi, score: 0.6, reason: "money amount" },
]);
