// compatibility shim: the strongest finding in a text, from the shared engine.

import { analyze } from "@redact/core";

export interface PatternHit {
  type: string;
  confidence: number;
}

/** classify a text into its most likely sensitive type, or null */
export function detectPII(text: string): PatternHit | null {
  const top = analyze(text).sort((a, b) => b.score - a.score)[0];
  return top ? { type: top.type, confidence: top.score } : null;
}
