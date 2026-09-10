// offline eval harness. reuses the REAL privacy engine (no duplicated logic) to
// score PII detection precision/recall and redaction precision against labeled
// fixtures. metrics 1 (visual accuracy), 4 (resources) and 5 (latency) are
// measured live in the extension popup; this harness covers metrics 2 and 3.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runPrivacyEngine } from "../extension/src/privacy/engine";
import type { PerceivedElement } from "../extension/src/types";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, "fixtures.json"), "utf8"));

const elements: PerceivedElement[] = fixture.elements.map((e: any) => ({
  rect: { x: 0, y: 0, width: 10, height: 10 },
  ...e,
}));

const result = runPrivacyEngine(elements, fixture.task, "https://sandbox.local", {
  width: 1280,
  height: 800,
});

const redacted = new Set(result.redactedIds);
const clsById = new Map(result.classifications.map((c) => [c.elementId, c]));

// ground truth: anything not tagged "allow" must be protected
const isSensitive = (e: PerceivedElement) => e.gtSensitivity && e.gtSensitivity !== "allow";

let detTP = 0, detFP = 0, detFN = 0;
let redTP = 0, redFP = 0, redFN = 0;
const leaks: string[] = [];

for (const e of elements) {
  const sensitive = !!isSensitive(e);
  const detected = (clsById.get(e.id)?.piiType ?? null) !== null;
  const wasRedacted = redacted.has(e.id);

  if (detected && sensitive) detTP++;
  if (detected && !sensitive) detFP++;
  if (!detected && sensitive) detFN++;

  if (wasRedacted && sensitive) redTP++;
  if (wasRedacted && !sensitive) redFP++;
  if (!wasRedacted && sensitive) {
    redFN++;
    leaks.push(`${e.id} (${e.gtType}): "${e.text}"`);
  }
}

const f = (n: number) => Number.isFinite(n) ? +n.toFixed(3) : 0;
const prf = (tp: number, fp: number, fn: number) => {
  const p = tp + fp ? tp / (tp + fp) : 0;
  const r = tp + fn ? tp / (tp + fn) : 0;
  const f1 = p + r ? (2 * p * r) / (p + r) : 0;
  return { precision: f(p), recall: f(r), f1: f(f1) };
};

const report = {
  task: fixture.task,
  totalElements: elements.length,
  sensitiveElements: elements.filter(isSensitive).length,
  piiDetection: prf(detTP, detFP, detFN),
  redaction: { ...prf(redTP, redFP, redFN), redactedTotal: redacted.size },
  sensitiveLeaked: redFN,
  leaks,
};

console.log("\n=== GhostVision offline eval (metrics 2 & 3) ===\n");
console.log(`task: ${report.task}`);
console.log(`elements: ${report.totalElements}  sensitive: ${report.sensitiveElements}\n`);
console.log("PII detection   ->", report.piiDetection);
console.log("Redaction       ->", report.redaction);
console.log(`\nsensitive values leaked (redaction false-negatives): ${report.sensitiveLeaked}`);
if (leaks.length) {
  console.log("LEAKS:");
  leaks.forEach((l) => console.log("  -", l));
} else {
  console.log("no leaks: every sensitive element was redacted.");
}

writeFileSync(join(here, "report.json"), JSON.stringify(report, null, 2));
console.log(`\nreport written -> eval/report.json\n`);
