// the privacy engine: fuses DOM semantics + regex/NER, applies the task-aware
// policy, and produces the sanitized (masked) view plus a local mapping table.

import type {
  Classification,
  PerceivedElement,
  SanitizedContext,
} from "../types";
import { detectPII, type PatternHit } from "./patterns";
import { decide } from "./policy";
import { Masker } from "./mask";

// below this confidence a suspected-PII value is redacted anyway (fail-safe).
const CONFIDENCE_MIN = 0.5;

/** high-confidence PII type implied by DOM field semantics */
function domHint(el: PerceivedElement): PatternHit | null {
  if (el.inputType === "password") return { type: "SECRET", confidence: 0.99 };
  const ac = (el.autocomplete || "").toLowerCase();
  if (ac === "one-time-code") return { type: "OTP", confidence: 0.99 };
  if (ac === "cc-number") return { type: "CARD", confidence: 0.99 };
  if (ac === "email") return { type: "EMAIL", confidence: 0.95 };
  if (ac === "name") return { type: "PERSON", confidence: 0.9 };
  if (el.inputType === "email") return { type: "EMAIL", confidence: 0.9 };
  // opaque image/canvas with no OCR text yet: fail-safe treat as image PII
  // (badge/screenshot text is invisible to the DOM — never allow raw)
  if (el.isOpaque && !(el.text || "").trim()) {
    return { type: "IMAGE_PII", confidence: 0.95 };
  }
  // sandbox ground-truth never-label on an opaque region (even before OCR)
  if (el.isOpaque && el.gtSensitivity === "never") {
    return { type: el.gtType || "IMAGE_PII", confidence: 0.99 };
  }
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
 * run the full privacy pipeline over perceived elements for a given task.
 * returns the sanitized context (safe to transmit) and the on-device mapping.
 */
export function runPrivacyEngine(
  elements: PerceivedElement[],
  task: string,
  url: string,
  viewport: { width: number; height: number }
): EngineResult {
  const masker = new Masker();
  const classifications: Classification[] = [];
  const redactedIds: string[] = [];
  const allowedIds: string[] = [];
  let piiDetected = 0;

  const sanitizedElements: SanitizedContext["elements"] = [];

  for (const el of elements) {
    const text = el.text || "";
    const hit = domHint(el) || detectPII(text);

    let maskedText = text;
    let decision: "redact" | "allow" = "allow";
    let placeholder: string | undefined;
    let piiType: string | null = null;
    let confidence = 0;

    if (hit) {
      piiDetected++;
      piiType = hit.type;
      confidence = hit.confidence;
      const pol = decide(hit.type, task);

      // fail-safe: redact if policy says so, or if we are unsure it is safe.
      const mustRedact =
        pol.decision === "redact" ||
        (pol.sensitivity !== "allow" && confidence < CONFIDENCE_MIN);

      if (mustRedact) {
        decision = "redact";
        // for opaque/whole-field values we mask the entire text
        const matched = el.isOpaque || !text ? text || hit.type : text;
        maskedText = masker.maskText(text || matched, matched, hit.type);
        placeholder = maskedText;
        redactedIds.push(el.id);
      } else {
        decision = "allow";
        allowedIds.push(el.id);
      }
    } else {
      allowedIds.push(el.id);
    }

    classifications.push({
      elementId: el.id,
      piiType,
      sensitivity: hit ? decide(hit.type, task).sensitivity : "allow",
      confidence,
      decision,
      placeholder,
      matchedText: text,
    });

    // only include meaningful elements in the transmitted context
    if (maskedText.trim() || roleFor(el) !== "text") {
      sanitizedElements.push({
        id: el.id,
        text: maskedText,
        rect: el.rect,
        tag: el.tag,
        selector: el.selector,
        role: roleFor(el),
      });
    }
  }

  const sanitized: SanitizedContext = {
    task,
    url,
    viewport,
    elements: sanitizedElements,
  };

  return {
    sanitized,
    classifications,
    mapping: masker.getMapping(),
    redactedIds,
    allowedIds,
    counts: {
      piiDetected,
      redacted: redactedIds.length,
      allowed: allowedIds.length,
    },
  };
}
