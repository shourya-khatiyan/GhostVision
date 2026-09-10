// task-aware minimum-necessary-disclosure policy.
// maps a detected pii type + the current task to a sensitivity tier, then to a
// final allow/redact decision. this is the layer that makes ghostvision more
// than a blunt "redact all pii" tool.

import type { Sensitivity } from "../types";

// base tier for each pii type when the task is unknown.
const BASE_TIER: Record<string, Sensitivity> = {
  SECRET: "never",
  OTP: "never",
  CARD: "never",
  PASSWORD: "never",
  AADHAAR: "never",
  PERSON: "never",
  EMAIL: "never",
  PHONE: "never",
  PAN: "never",
  IMAGE_PII: "never",
  COORD: "conditional",
  MISSION_ID: "conditional",
  TICKET_ID: "conditional",
  LAUNCH_DATE: "conditional",
  CLEARANCE: "conditional",
  ACCOUNT: "conditional",
  AMOUNT: "conditional",
};

// task keywords that make a normally-conditional field actually necessary.
// keeps the "minimum necessary" idea: only unlock what the task truly needs.
const TASK_UNLOCKS: Array<{ keywords: string[]; unlock: string[] }> = [
  { keywords: ["escalate", "anomaly", "ticket", "report"], unlock: ["TICKET_ID"] },
  { keywords: ["schedule", "window", "launch", "when", "date"], unlock: ["LAUNCH_DATE"] },
  { keywords: ["orbit", "position", "location", "coordinate", "track"], unlock: ["COORD"] },
  { keywords: ["pay", "invoice", "amount", "refund"], unlock: ["AMOUNT"] },
];

/** returns the set of pii types the task explicitly needs disclosed */
function unlockedTypes(task: string): Set<string> {
  const t = task.toLowerCase();
  const out = new Set<string>();
  for (const rule of TASK_UNLOCKS) {
    if (rule.keywords.some((k) => t.includes(k))) {
      rule.unlock.forEach((u) => out.add(u));
    }
  }
  return out;
}

export interface PolicyDecision {
  sensitivity: Sensitivity;
  decision: "redact" | "allow";
}

/**
 * decide whether a detected pii type should be redacted or allowed for a task.
 * fail-safe: unknown types default to "never" (redact).
 * low confidence is handled by the caller (uncertain -> redact).
 */
export function decide(piiType: string, task: string): PolicyDecision {
  const tier = BASE_TIER[piiType] ?? "never";

  if (tier === "never") return { sensitivity: "never", decision: "redact" };

  if (tier === "conditional") {
    const needed = unlockedTypes(task).has(piiType);
    return { sensitivity: "conditional", decision: needed ? "allow" : "redact" };
  }

  return { sensitivity: "allow", decision: "allow" };
}
