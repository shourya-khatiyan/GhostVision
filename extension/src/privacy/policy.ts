// compatibility shim over the shared policy: sensitivity tier + task-aware decision.

import { info, unlockedTypes } from "@redact/core";
import type { Sensitivity } from "../types";

export interface PolicyDecision {
  sensitivity: Sensitivity;
  decision: "redact" | "allow";
}

/** redact never-tier types always; conditional types only when the task does not need them */
export function decide(piiType: string, task: string): PolicyDecision {
  const tier = info(piiType).tier;
  if (tier === "never") return { sensitivity: "never", decision: "redact" };
  return { sensitivity: "conditional", decision: unlockedTypes(task).has(piiType) ? "allow" : "redact" };
}
