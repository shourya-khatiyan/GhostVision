// tiny helpers for building the per-run metrics object.

import type { RunMetrics } from "./types";

/** count how many real (unmasked) sensitive values leaked into a payload */
export function countLeaks(serialized: string, mapping: Record<string, string>): number {
  let leaked = 0;
  for (const real of Object.values(mapping)) {
    if (real && real.length >= 3 && serialized.includes(real)) leaked++;
  }
  return leaked;
}

export function emptyMetrics(): RunMetrics {
  return {
    domCount: 0,
    visionCount: 0,
    ocrCount: 0,
    opaqueCount: 0,
    piiDetected: 0,
    redactedCount: 0,
    allowedCount: 0,
    sensitiveTransmitted: 0,
    timings: {},
    endToEndMs: 0,
    visionBackend: "none",
  };
}
