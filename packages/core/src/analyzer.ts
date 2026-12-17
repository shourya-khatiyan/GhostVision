/** runs every enabled recognizer over a text and resolves overlapping findings. */

import type { AnalyzeOptions, Finding } from "./types";
import type { Recognizer } from "./recognizers/base";
import { contact } from "./recognizers/contact";
import { india } from "./recognizers/india";
import { financial } from "./recognizers/financial";
import { secrets } from "./recognizers/secrets";
import { global } from "./recognizers/global";
import { names } from "./recognizers/names";
import { address } from "./recognizers/address";
import { isro } from "./recognizers/domain-isro";
import { custom } from "./recognizers/custom";
import { hindi } from "./recognizers/hindi";

/** every built-in recognizer. packs: core, india, secrets, domain-isro */
export const RECOGNIZERS: Recognizer[] = [contact, india, financial, ...secrets, global, names, hindi, address, isro, custom];

/** ids of the packs that exist, for settings screens */
export const PACKS = [...new Set(RECOGNIZERS.map((r) => r.pack))];

/**
 * keep the best finding where spans overlap: higher score first, then the longer
 * span. returns findings sorted by position.
 */
export function resolve(findings: Finding[]): Finding[] {
  const ranked = [...findings].sort((a, b) => b.score - a.score || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept: Finding[] = [];
  for (const f of ranked) {
    if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** find sensitive spans in a text. does not decide what to do with them. */
export function analyze(text: string, opts: AnalyzeOptions = {}): Finding[] {
  if (!text) return [];
  const packs = opts.packs ? new Set([...opts.packs, "core"]) : null;
  const allow = new Set((opts.allowList ?? []).map((s) => s.trim().toLowerCase()));
  // devanagari digits (०-९) become ascii so every number check applies; one code unit each, so offsets hold
  const ascii = text.replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x966));
  const all: Finding[] = [];
  for (const r of RECOGNIZERS) {
    if (packs && !packs.has(r.pack)) continue;
    for (const f of r.recognize(ascii, opts)) {
      f.text = text.slice(f.start, f.end);
      if (!allow.has(f.text.trim().toLowerCase())) all.push(f);
    }
  }
  return resolve(all);
}
