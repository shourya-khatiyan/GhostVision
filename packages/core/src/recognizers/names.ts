/**
 * person-name recognizer. three signals, strongest first:
 * 1. an honorific: "Dr. Ananya Krishnan", "Smt. Lakshmi Devi"
 * 2. a label: "Name: MEGHNA PILLAI", "Dear Rahul,", "Regards,\nSneha Iyer"
 * 3. a name list (gazetteer) hit inside a run of capitalised words
 * a small stop-list keeps ui labels such as "Submit Report" from being flagged.
 */

import type { Finding } from "../types";
import type { Recognizer } from "./base";

const FIRST = new Set(
  ("aarav aditi aditya akash akshay amit amita amrita ananya anand anil anita anjali ankit anu anupam anusha arjun arun aruna arvind asha ashok " +
    "bharat bhavna chetan deepa deepak deepika dev devika dinesh divya gaurav geeta girish gita gopal harish hema imran isha jaya jayant karan " +
    "kavita kiran krishna kunal lakshmi lata madhu mahesh manish manoj meena meera meghna mohan mohit mukesh naveen neha nikhil nisha nitin " +
    "pankaj parth pooja prakash pranav prasad prateek priya priyanka rahul raj rajesh rajiv rakesh ramesh rani ravi rekha ritu rohan rohit " +
    "sachin sahil sandeep sanjay sanjana santosh sarita seema shalini shanti sharad shilpa shreya shruti siddharth simran sneha sonia suman " +
    "sunil sunita suresh swati tanvi tarun uma usha varun vijay vikram vinay vinod vishal yash yogesh zoya ahmed ali ayesha farhan fatima " +
    "irfan salman sana zainab gurpreet harpreet manpreet jaspreet john james robert michael david william richard thomas mary patricia " +
    "jennifer linda elizabeth susan sarah emily emma olivia sophia daniel matthew andrew joshua " +
    "karthik kavya meenakshi abhishek ritu lakshmi sriram srinivas venkat vignesh harini keerthi divyanshu ishaan vivaan reyansh " +
    "aanya diya saanvi myra ira riya kiara aadhya advik ayaan kabir dhruv arnav shaurya atharv aarush anika navya pari " +
    "mohammed mohammad abdul rehan arif nazia shabnam tariq yusuf zaid hamza aisha maryam noor").split(" ")
);
const LAST = new Set(
  ("sharma verma gupta singh kumar kumari reddy rao nair menon pillai iyer iyengar krishnan das dutta bose banerjee chatterjee mukherjee " +
    "ghosh sen roy joshi patel shah mehta desai kulkarni deshpande jain agarwal aggarwal bansal goyal mishra pandey tiwari tripathi dubey " +
    "yadav chauhan rathore thakur saxena srivastava chaudhary malhotra kapoor khanna bhatia arora sethi gill sandhu sidhu naidu shetty " +
    "hegde bhat kamath prabhu murthy swamy subramanian raman natarajan venkatesh rajan pillay khan ahmed qureshi siddiqui ansari sheikh " +
    "fernandes dsouza pereira smith johnson williams brown jones miller davis wilson anderson taylor").split(" ")
);
// capitalised words that are almost never names in ui and business text
const STOP = new Set(
  ("report submit control director console flight mission anomaly attitude system team project department office manager engineer " +
    "account bank card number date address street road city state india indian government ministry university college hospital " +
    "company limited ltd private pvt inc corp services the and for from with dear regards thanks total amount invoice order " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october " +
    "november december overview personnel reports anomalies severity subsystem description propulsion comms power " +
    "hi hello hey sure yes no ok okay thanks thank please also can sorry never my our your his her their this that it i we you " +
    "customer agent user assistant support admin dob pan otp upi ifsc id email phone mobile ssn uid uhid mrn dl kyc pin " +
    "street road lane avenue city villa apartment i'm i’m im i aadhaar aadhar passport father's mother's licence license " +
    "date birth place gender male female").split(" ")
);

const TITLES = "Dr|Mr|Mrs|Ms|Miss|Prof|Shri|Smt|Sri|Kumari|Er|Adv|Capt|Col|Maj|Lt|Sir";
// unicode-aware: "Lucía", "Fernández", "Brennan-Okafor"; particles join names: "Sanne de Vries", "binti Ahmad"
const CAP = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}[\\p{Ll}'’]+)?";
const UP = "\\p{Lu}{2,}";
const INI = "\\p{Lu}\\.?(?!\\p{Ll})";
const PART = "(?:de|van|der|von|den|da|di|du|del|la|le|bin|binti|al|el|ibn|bint)";
const NAME_WORDS = `(?:${CAP}|${UP})(?:[ \\t]+(?:${PART}[ \\t]+)?(?:${CAP}|${UP}|${INI})){0,3}`;

// case-insensitive literal for label words without making the name part case-insensitive
const ci = (w: string) => w.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
// strong labels introduce a name for sure; weak ones (greetings, sign-offs) only
// count when what follows looks like a real name
const STRONG = [
  "name", "full name", "applicant", "employee name", "patient", "patient name", "customer name", "candidate", "beneficiary",
  "account holder", "card holder", "holder", "guardian", "father's name", "mother's name", "spouse", "nominee",
  "contact person", "signed by", "prepared by", "reported by", "assigned to", "attn",
  "name on card", "policyholder", "policy holder", "insured", "claimant", "driver", "traveller", "traveler", "passenger", "guest",
  "naam", "s/o", "d/o", "w/o", "c/o", "child", "student", "tenant", "landlord", "owner", "member", "parent", "customer", "client", "consultant", "doctor", "referred by",
].map(ci).join("|");
const WEAK = ["dear", "hi", "hello", "regards", "sincerely", "thanks", "thank you", "cc", "yours faithfully", "yours sincerely",
  "best regards", "kind regards", "warm regards", "cheers", "met vriendelijke groet", "mit freundlichen grüßen", "cordialement",
  "saludos", "atentamente", "cordiali saluti"].map(ci).join("|");

const RE_TITLE = new RegExp(`\\b(?:${TITLES})\\.?[ \\t]+(?:${INI}[ \\t]+)?${CAP}(?:[ \\t]+(?:${PART}[ \\t]+)?(?:${INI}|${CAP})){0,3}`, "gu");
const labelRe = (labels: string) => new RegExp(`(?:^|[^\\p{L}])(?:${labels})[ \\t]*[:,-]?[ \\t]*\\n?[ \\t]*(?<v>${NAME_WORDS})`, "gu");
const RE_STRONG = labelRe(STRONG);
const RE_WEAK = labelRe(WEAK);
const RE_RUN = new RegExp(`(?<![\\p{L}])(?:${CAP}|${UP})(?:[ \\t]+(?:${PART}[ \\t]+)?(?:${CAP}|${UP}|${INI})){0,4}(?![\\p{L}])`, "gu");
// lowercase "arjun nair": both words must be on the name lists
const RE_LOWER = /(?<![\p{L}])([a-z]+)[ \t]+([a-z]+)(?![\p{L}])/gu;

// phrases that introduce a person, and contact details that usually follow one
const INTRO = /(?:\b(?:I'm|I am|[Ii]t'?s|[Mm]y name is|[Tt]his is|[Ii]ssued to|[Nn]ew hire,?|[Ee]mployee,?|[Cc]ontact|[Aa]ttendees:|[Mm]eet|[Ww]ith|(?:[Ww]ire|[Pp]ay|[Ss]end|[Tt]ransfer|[Rr]efund)\b[^.\n]{0,40}?\bto)[ \t]+)$/;
const CONTACT_AFTER = /^[ \t]*[,(:-]?[ \t]*(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+?\d[\d \t-]{7,})/;
const RE_FIELD = /\b(?:first_?name|last_?name|full_?name|given_?name|fname|lname|surname|name)=(?<v>[^&\s]{2,})/gi;
const RE_JSON_NAME = /["'](?:name|full_?name|first_?name|last_?name|customer_?name|patient_?name|user_?name|display_?name)["']\s*:\s*["'](?<v>[^"'\n]{2,60})["']/gi;

const words = (s: string) => s.replace(/\./g, "").split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());

/** drop trailing words that are clearly not part of a name ("Rahul Menon Phone") */
function trimRun(text: string): string {
  const parts = text.split(/([ \t]+)/);
  while (parts.length && STOP.has(parts[parts.length - 1].toLowerCase())) parts.splice(-2, 2);
  return parts.join("").trim();
}

export const names: Recognizer = {
  id: "names",
  pack: "core",
  recognize(text) {
    const out: Finding[] = [];
    const push = (start: number, value: string, score: number, reason: string) => {
      const v = trimRun(value);
      if (!v || words(v).every((w) => STOP.has(w))) return;
      out.push({ type: "PERSON", start, end: start + v.length, text: v, score, recognizer: "names", reason });
    };

    for (const m of text.matchAll(RE_TITLE)) push(m.index!, m[0], 0.9, "name after an honorific (Dr., Mr., Smt. ...)");

    for (const [re, strong] of [[RE_STRONG, true], [RE_WEAK, false]] as const) {
      for (const m of text.matchAll(re)) {
        const v = m.groups!.v;
        const start = m.index! + m[0].lastIndexOf(v);
        const w = words(v);
        if (w.some((x) => STOP.has(x))) continue;
        const known = w.some((x) => FIRST.has(x) || LAST.has(x));
        if (strong) push(start, v, 0.85, "name after a label (Name:, Account holder...)");
        else if (known || w.length > 1) push(start, v, 0.8, "name after a greeting or sign-off");
      }
    }

    for (const raw of text.matchAll(RE_RUN)) {
      // drop leading non-name words ("I'm Nguyen Thi Thu Ha" -> "Nguyen Thi Thu Ha")
      const rawParts = raw[0].split(/[ \t]+/);
      let skip = 0;
      while (skip < rawParts.length - 1 && STOP.has(rawParts[skip].replace(/\./g, "").toLowerCase())) skip++;
      const trimmed = rawParts.slice(skip).join(" ");
      const m = Object.assign([trimmed], { index: raw.index! + raw[0].indexOf(rawParts[skip]) }) as unknown as RegExpMatchArray;
      // start the run at the first word that is a known name ("Ask Ananya Krishnan" -> "Ananya Krishnan")
      const parts = m[0].split(/[ \t]+/);
      const lead = parts.findIndex((p) => FIRST.has(p.replace(/\./g, "").toLowerCase()) || LAST.has(p.replace(/\./g, "").toLowerCase()));
      if (lead < 0) {
        // no name-list word: still a name when introduced or followed by contact details
        const w0 = words(m[0]);
        const caps = m[0].split(/[ \t]+/);
        if (caps.length >= 2 && caps.length <= 4 && !w0.some((x) => STOP.has(x))) {
          const before = text.slice(Math.max(0, m.index! - 60), m.index!);
          const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 40);
          if (INTRO.test(before) || CONTACT_AFTER.test(after)) push(m.index!, m[0], 0.78, "capitalised name next to an introduction or contact details");
        }
        continue;
      }
      // a surname hit pulls in the capitalised given name before it ("Kavya Iyer")
      let from = lead;
      if (lead > 0 && LAST.has(parts[lead].toLowerCase()) && !FIRST.has(parts[lead].toLowerCase()) && !STOP.has(parts[lead - 1].toLowerCase())) from = lead - 1;
      const runText = parts.slice(from).join(" ");
      const runStart = m.index! + m[0].indexOf(parts[from]);
      const w = words(runText);
      if (w.some((x) => STOP.has(x))) continue;
      const firstHit = FIRST.has(w[0]);
      const lastHit = w.slice(1).some((x) => LAST.has(x)) || (w.length === 1 && LAST.has(w[0]));
      if (w.length >= 2 && (firstHit || lastHit)) push(runStart, runText, firstHit && lastHit ? 0.88 : 0.75, "capitalised words that match a name list");
      else if (w.length === 1 && firstHit && /^[A-Z][a-z]/.test(runText)) push(runStart, runText, 0.55, "common first name");
    }
    for (const m of text.matchAll(RE_LOWER)) {
      if (FIRST.has(m[1]) && LAST.has(m[2])) push(m.index!, m[0], 0.72, "lowercase first and last name on the name lists");
    }
    for (const m of text.matchAll(RE_JSON_NAME)) {
      const v = m.groups!.v;
      if (/^[\p{L} .'’-]+$/u.test(v) && /\p{Lu}|\s/u.test(v)) out.push({ type: "PERSON", start: m.index! + m[0].lastIndexOf(v), end: m.index! + m[0].lastIndexOf(v) + v.length, text: v, score: 0.85, recognizer: "names", reason: "value of a name field" });
    }
    for (const m of text.matchAll(RE_FIELD)) {
      let v = m.groups!.v.replace(/\+/g, " ");
      // a broken %-escape (e.g. "%zz") must not stop the whole scan
      try { v = decodeURIComponent(v); } catch { /* keep the raw value */ }
      if (/^[A-Za-z][A-Za-z .'-]+$/.test(v)) out.push({ type: "PERSON", start: m.index! + m[0].indexOf(m.groups!.v), end: m.index! + m[0].length, text: m.groups!.v, score: 0.85, recognizer: "names", reason: "value of a name field" });
    }
    return out;
  },
};
