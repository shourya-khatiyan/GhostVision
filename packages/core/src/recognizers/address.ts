/**
 * postal addresses. two signals:
 * 1. a label ("Address:", "Residing at") followed by the address, possibly over a few lines
 * 2. a street word (Road, Nagar, Sector...) with a PIN code or known city on the same line
 */

import type { Finding } from "../types";
import type { Recognizer } from "./base";

const STREET = ["Road", "Rd", "Street", "St", "Marg", "Nagar", "Lane", "Sector", "Block", "Colony", "Layout", "Avenue", "Apartment",
  "Apartments", "Apt", "Floor", "Flat", "Cross", "Main", "Phase", "Society", "Enclave", "Vihar", "Puram", "Bagh", "Chowk", "Gali", "Taluk", "District",
  "Terrace", "Drive", "Dr", "Boulevard", "Blvd", "Court", "Ct", "Way", "Place", "Pl", "Close", "Crescent", "Square", "Highway", "Parkway"];
const CITIES = ["Mumbai", "Delhi", "New Delhi", "Bengaluru", "Bangalore", "Hyderabad", "Ahmedabad", "Chennai", "Kolkata", "Pune", "Jaipur",
  "Lucknow", "Kanpur", "Nagpur", "Indore", "Thane", "Bhopal", "Visakhapatnam", "Patna", "Vadodara", "Ghaziabad", "Ludhiana", "Agra",
  "Nashik", "Faridabad", "Meerut", "Rajkot", "Varanasi", "Srinagar", "Amritsar", "Ranchi", "Coimbatore", "Kochi", "Thiruvananthapuram",
  "Mysuru", "Mysore", "Gurugram", "Gurgaon", "Noida", "Chandigarh", "Guwahati", "Bhubaneswar", "Dehradun", "Sriharikota",
  "Dubai", "Abu Dhabi", "Sharjah", "Doha", "Riyadh", "Jeddah", "Muscat", "Kuwait City", "Singapore", "Kuala Lumpur", "Petaling Jaya",
  "Jakarta", "Bangkok", "Manila", "Hong Kong", "Tokyo", "Sydney", "Melbourne", "Toronto", "Vancouver", "London", "Manchester",
  "Birmingham", "Edinburgh", "Dublin", "Paris", "Berlin", "Munich", "Amsterdam", "Rotterdam", "Madrid", "Barcelona", "Rome", "Milan",
  "New York", "San Francisco", "Los Angeles", "Chicago", "Boston", "Seattle", "Dhaka", "Colombo", "Kathmandu", "Karachi", "Lahore"];

const streetAlt = STREET.flatMap((w) => [w, w.toLowerCase(), w.toUpperCase()]).join("|");
const PIN = String.raw`\b[1-9]\d{2}\s?\d{3}\b`;
const CITY = `\\b(?:${CITIES.join("|")})\\b`;
// us "IL 62704" / "CA 95814-1234" and uk "NW1 6XE" endings
const US_ZIP = String.raw`\b[A-Z]{2}\s\d{5}(?:-\d{4})?\b`;
const UK_POST = String.raw`\b[A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2}\b`;
const NL_POST = String.raw`\b\d{4}\s?[A-Z]{2}\s+\p{Lu}\p{Ll}+`;
const LEAD = String.raw`(?:(?:#|[Nn]o\.?|[Ff]lat|[Hh]ouse|[Pp]lot|[Dd]oor)\s*[\w\/-]+,?\s*)?(?:\d{1,5}[A-Za-z]?(?:\/\d+)?,?\s+)?`;
// words before the street name may not contain a full stop, so a match never starts in the previous sentence
const RE_STREET = new RegExp(`${LEAD}(?:[A-Z0-9][\\w'\\/-]*,?[ \\t]+){0,5}\\b(?:${streetAlt})\\b[^\\n]{0,90}?(?:\\n[^\\n]{0,60}?)?(?:${CITY}(?:[ \\t,-]*(?:${PIN}|${UK_POST}|${US_ZIP}))?|${PIN}|${US_ZIP}|${UK_POST}|${NL_POST})`, "gu");
// a label at a line start, after a sentence, or anywhere when written "Address:" with a colon
const RE_LABEL = /(?:^|\n|[.;!?][ \t]+|(?<=[ \t])(?=[Aa]ddress:|ADDRESS:))[ \t]*(?:[Aa]ddress|ADDRESS|[Aa]ddr\.?|[Rr]esiding at|[Rr]esides at|[Ll]ives at|[Pp]ermanent address|[Cc]urrent address|[Cc]orrespondence address|[Oo]ffice address)[ \t]*[:-]?[ \t]*(?<v>[^\n]+)/g;
// a following line belongs to the address only if it has a postcode, city or street word
const ADDRESSY = new RegExp(`${PIN}|${CITY}|${UK_POST}|${US_ZIP}|\\b(?:${streetAlt})\\b`, "u");
const ENDS = new RegExp(`${PIN}|${UK_POST}|${US_ZIP}`, "u");

export const address: Recognizer = {
  id: "address",
  pack: "core",
  recognize(text) {
    const out: Finding[] = [];
    for (const m of text.matchAll(RE_LABEL)) {
      const first = m.groups!.v;
      const start = m.index! + m[0].lastIndexOf(first);
      let end = start + first.length;
      // continue onto up to 3 following short lines that still look like an address
      for (let i = 0; i < 3 && !ENDS.test(text.slice(start, end)); i++) {
        const nl = text.indexOf("\n", end);
        if (nl < 0) break;
        const next = text.slice(nl + 1, text.indexOf("\n", nl + 1) < 0 ? text.length : text.indexOf("\n", nl + 1));
        if (!next.trim() || next.length > 90 || !ADDRESSY.test(next) || /:/.test(next)) break;
        end = nl + 1 + next.length;
      }
      const v = text.slice(start, end).replace(/\s+$/, "");
      out.push({ type: "ADDRESS", start, end: start + v.length, text: v, score: 0.88, recognizer: "address", reason: "text after an address label" });
    }
    for (const m of text.matchAll(RE_STREET)) {
      out.push({ type: "ADDRESS", start: m.index!, end: m.index! + m[0].length, text: m[0], score: 0.78, recognizer: "address", reason: "street word with a PIN code or city" });
    }
    return out;
  },
};
