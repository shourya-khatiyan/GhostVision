// the agent's privacy engine: an adapter from perceived page elements to the shared
// @redact/core engine. values are masked at the span level ("Owner: <PERSON_1>"),
// html semantics act as whole-field hints, and the task decides which conditional
// types are released (minimum necessary disclosure).

import { info, redactFields, type FieldInput } from "@redact/core";
import type { Classification, PerceivedElement, SanitizedContext, Sensitivity } from "../types";

/** a whole-field type implied by html semantics, e.g. a password input */
function domHint(el: PerceivedElement): { type: string; score: number } | null {
  if (el.inputType === "password") return { type: "SECRET", score: 0.99 };
  const ac = (el.autocomplete || "").toLowerCase();
  if (ac === "one-time-code") return { type: "OTP", score: 0.99 };
  if (ac.startsWith("cc-number")) return { type: "CARD", score: 0.99 };
  if (ac === "email" || el.inputType === "email") return el.text ? { type: "EMAIL", score: 0.95 } : null;
  if (ac === "name" || ac === "given-name" || ac === "family-name") return el.text ? { type: "PERSON", score: 0.9 } : null;
  if (ac === "tel" || el.inputType === "tel") return el.text ? { type: "PHONE", score: 0.9 } : null;
  if (ac === "street-address" || ac.startsWith("address-line")) return el.text ? { type: "ADDRESS", score: 0.9 } : null;
  if (ac === "bday") return el.text ? { type: "DOB", score: 0.9 } : null;
  // an image whose text could not be read: fail-safe, never send it as allowed
  if (el.isOpaque && !(el.text || "").trim()) return { type: "IMAGE_PII", score: 0.95 };
  // sandbox ground truth on an opaque region (before OCR has run)
  if (el.isOpaque && el.gtSensitivity === "never" && !(el.text || "").trim()) return { type: el.gtType || "IMAGE_PII", score: 0.99 };
  return null;
}

/** map a DOM tag to a coarse role for the server context */
export function roleFor(el: PerceivedElement): string {
  const tag = (el.tag || "").toLowerCase();
  if (tag === "button" || el.inputType === "submit") return "button";
  if (tag === "a") return "link";
  if (tag === "input" || tag === "textarea" || tag === "select") return "input";
  if (el.isOpaque) return "image";
  return "text";
}

export interface EngineResult {
  sanitized: SanitizedContext;
  classifications: Classification[];
  mapping: Record<string, string>;
  redactedIds: string[];
  allowedIds: string[];
  counts: { piiDetected: number; redacted: number; allowed: number };
}

/**
 * run the privacy pipeline over perceived elements for a task.
 * returns the sanitized context (safe to transmit) and the on-device mapping.
 */
export function runPrivacyEngine(
  elements: PerceivedElement[],
  task: string,
  url: string,
  viewport: { width: number; height: number }
): EngineResult {
  const inputs: FieldInput[] = elements.map((el) => ({ id: el.id, text: el.text || "", hint: domHint(el) }));
  const { fields, vault } = redactFields(inputs, { profile: "task", task, tokenStyle: "angle" });

  const classifications: Classification[] = [];
  const redactedIds: string[] = [];
  const allowedIds: string[] = [];
  const sanitizedElements: SanitizedContext["elements"] = [];
  let piiDetected = 0;

  elements.forEach((el, i) => {
    const f = fields[i];
    const p = f.primary;
    if (p) piiDetected++;
    const redacted = f.replacements.length > 0;
    (redacted ? redactedIds : allowedIds).push(el.id);
    classifications.push({
      elementId: el.id,
      piiType: p?.type ?? null,
      sensitivity: (p ? info(p.type).tier : "allow") as Sensitivity,
      confidence: p?.score ?? 0,
      decision: redacted ? "redact" : "allow",
      placeholder: redacted ? f.replacements.map((r) => r.replacement).join(" ") : undefined,
      matchedText: el.text || "",
    });
    if (f.text.trim() || roleFor(el) !== "text") {
      sanitizedElements.push({ id: el.id, text: f.text, rect: el.rect, tag: el.tag, selector: el.selector, role: roleFor(el) });
    }
  });

  return {
    sanitized: { task, url, viewport, elements: sanitizedElements },
    classifications,
    mapping: vault.mapping(),
    redactedIds,
    allowedIds,
    counts: { piiDetected, redacted: redactedIds.length, allowed: allowedIds.length },
  };
}
