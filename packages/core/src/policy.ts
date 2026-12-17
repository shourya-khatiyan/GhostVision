/**
 * decides what happens to each finding: hide it (placeholder), partially mask it,
 * generalize it, or allow it. this is "minimum necessary disclosure": a value that
 * is only sometimes sensitive is released only when the task needs it.
 */

import { info } from "./catalog";
import type { Action, Finding, PolicyOptions } from "./types";

/** task words that make a conditional type necessary */
export const TASK_UNLOCKS: Array<{ keywords: string[]; unlock: string[] }> = [
  { keywords: ["escalate", "anomaly", "ticket", "report", "incident"], unlock: ["TICKET_ID"] },
  { keywords: ["schedule", "window", "launch", "when", "date"], unlock: ["LAUNCH_DATE"] },
  { keywords: ["orbit", "position", "location", "coordinate", "track", "map"], unlock: ["COORD"] },
  { keywords: ["pay", "invoice", "amount", "refund", "bill", "price"], unlock: ["AMOUNT", "GSTIN"] },
  { keywords: ["mission", "spacecraft", "satellite"], unlock: ["MISSION_ID"] },
  { keywords: ["server", "network", "firewall", "ip", "debug", "logs"], unlock: ["IP_ADDRESS", "MAC_ADDRESS"] },
  { keywords: ["bank transfer", "neft", "rtgs", "ifsc", "branch"], unlock: ["IFSC"] },
  { keywords: ["deliver", "delivery", "courier", "pin code", "postal"], unlock: ["PIN_CODE"] },
  { keywords: ["vehicle", "parking", "challan"], unlock: ["VEHICLE_REG"] },
];

/** types a task explicitly needs */
export function unlockedTypes(task = ""): Set<string> {
  const t = task.toLowerCase();
  const out = new Set<string>();
  for (const rule of TASK_UNLOCKS) if (rule.keywords.some((k) => new RegExp(`\\b${k}\\b`).test(t))) rule.unlock.forEach((u) => out.add(u));
  return out;
}

export interface Decision {
  action: Action;
  /** plain-english reason, shown in the ui and audit log */
  why: string;
}

/**
 * decide one finding. returns null when the finding is too uncertain to act on.
 * fail-safe: a never-tier value that is only somewhat likely (>= 0.35) is still hidden.
 */
export function decide(f: Finding, opts: PolicyOptions = {}): Decision | null {
  const profile = opts.profile ?? "balanced";
  const threshold = opts.threshold ?? (profile === "strict" ? 0.35 : 0.5);
  const meta = info(f.type);

  if (f.score < threshold) {
    if (meta.tier === "never" && f.score >= 0.35) return { action: "redact", why: "uncertain, hidden to be safe" };
    return null;
  }
  const override = opts.overrides?.[f.type];
  if (override) return { action: override, why: `your setting for ${meta.label}` };
  if (meta.tier === "never") return { action: meta.action, why: `${meta.label} is always protected` };
  if (profile === "task" && unlockedTypes(opts.task).has(f.type)) return { action: "allow", why: "the task needs it" };
  // some conditional types (money amounts) are allowed by default; strict mode hides them too
  if (meta.action === "allow") return profile === "strict" ? { action: "redact", why: "strict mode hides every finding" } : { action: "allow", why: `${meta.label} is usually not personal` };
  return { action: meta.action, why: profile === "task" ? "this task does not need it" : `${meta.label} is protected` };
}
