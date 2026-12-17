// span-level evaluation of the masking engine on labelled chat/document text.
// reports per-type precision/recall, false positives on clean sentences, and the
// leak rate: labelled sensitive values that would still reach the AI.
// run: npx tsx eval/text-harness.mts [corpus.json]   (default eval/text-corpus.json)

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { redactText } from "@redact/core";

const here = dirname(fileURLToPath(import.meta.url));
const corpusFile = process.argv[2] ?? join(here, "text-corpus.json");
const { cases } = JSON.parse(readFileSync(corpusFile, "utf8")) as { cases: { text: string; entities: [string, string][] }[] };

// some types are interchangeable for privacy purposes (a key is a key)
const FAMILY: Record<string, string> = { API_KEY: "SECRET", PASSWORD: "SECRET", PRIVATE_KEY: "SECRET" };
const fam = (t: string) => FAMILY[t] ?? t;
const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);

const per: Record<string, { tp: number; fp: number; fn: number }> = {};
const bump = (t: string, k: "tp" | "fp" | "fn") => ((per[fam(t)] ??= { tp: 0, fp: 0, fn: 0 })[k]++);
let labelled = 0, leaked = 0, cleanCases = 0, cleanFlagged = 0;
const leaks: string[] = [];
const falsePositives: string[] = [];
const t0 = performance.now();

for (const c of cases) {
  const r = redactText(c.text);
  const hidden = r.replacements.map((x) => ({ type: x.type, text: x.original, used: false }));
  if (!c.entities.length) {
    cleanCases++;
    if (hidden.length) cleanFlagged++;
  }
  for (const [type, text] of c.entities) {
    labelled++;
    const covered = hidden.filter((h) => overlaps(h.text, text));
    if (!covered.length) {
      leaked++;
      leaks.push(`${type} "${text}" in: ${c.text}`);
    }
    const exact = covered.find((h) => !h.used && fam(h.type) === fam(type));
    if (exact) {
      exact.used = true;
      bump(type, "tp");
    } else bump(type, "fn");
    covered.forEach((h) => (h.used = true));
  }
  for (const h of hidden.filter((x) => !x.used)) {
    bump(h.type, "fp");
    falsePositives.push(`${h.type} "${h.text}" in: ${c.text}`);
  }
}
const ms = performance.now() - t0;

const f = (n: number) => +n.toFixed(3);
const prf = ({ tp, fp, fn }: { tp: number; fp: number; fn: number }) => {
  const p = tp + fp ? tp / (tp + fp) : 1;
  const rcl = tp + fn ? tp / (tp + fn) : 1;
  return { precision: f(p), recall: f(rcl), f1: f(p + rcl ? (2 * p * rcl) / (p + rcl) : 0), ...{ tp, fp, fn } };
};
const total = Object.values(per).reduce((a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn }), { tp: 0, fp: 0, fn: 0 });

const report = {
  cases: cases.length,
  labelledValues: labelled,
  overall: prf(total),
  leakRate: f(leaked / labelled),
  leakedValues: leaked,
  cleanSentences: cleanCases,
  cleanSentencesFlagged: cleanFlagged,
  msPerCase: f(ms / cases.length),
  perType: Object.fromEntries(Object.entries(per).sort().map(([k, v]) => [k, prf(v)])),
  leaks,
  falsePositives,
};

console.log(`\n=== REDACT text eval: ${corpusFile.split(/[\\/]/).pop()} ===\n`);
console.log(`cases ${report.cases} · labelled values ${labelled} · ${report.msPerCase} ms per case`);
console.log("overall         ->", report.overall);
console.log(`leak rate       -> ${(report.leakRate * 100).toFixed(1)}% (${leaked} of ${labelled} sensitive values not hidden)`);
console.log(`clean sentences -> ${cleanFlagged} of ${cleanCases} wrongly had something hidden`);
console.table(Object.fromEntries(Object.entries(report.perType).map(([k, v]) => [k, { P: v.precision, R: v.recall, F1: v.f1 }])));
if (leaks.length) console.log("LEAKS:\n  " + leaks.join("\n  "));
if (falsePositives.length) console.log("FALSE POSITIVES:\n  " + falsePositives.join("\n  "));
const out = corpusFile.replace(/corpus\.json$/, "report.json");
writeFileSync(out, JSON.stringify({ corpus: corpusFile.split(/[\\/]/).pop(), ...report }, null, 2));
console.log(`\nreport written -> ${out}\n`);
