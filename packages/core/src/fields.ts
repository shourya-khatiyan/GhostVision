/**
 * redaction for structured page fields (what a browser agent perceives). a field can
 * carry a hint from its html semantics, e.g. a password input is a SECRET as a whole.
 */

import { analyze } from "./analyzer";
import { decide } from "./policy";
import { redactText, type TextRedactOptions } from "./redact";
import { Vault } from "./vault";
import type { Finding, Replacement } from "./types";

export interface FieldInput {
  id: string;
  text: string;
  /** whole-field type from html semantics (password, autocomplete=email, image region) */
  hint?: { type: string; score: number } | null;
}

export interface FieldResult {
  id: string;
  /** the text to send */
  text: string;
  replacements: Replacement[];
  /** the strongest finding in the field, for per-field summaries */
  primary: { type: string; score: number; decision: "redact" | "allow" } | null;
}

export function redactFields(fields: FieldInput[], opts: TextRedactOptions = {}): { fields: FieldResult[]; vault: Vault } {
  const vault = opts.vault ?? new Vault(opts.tokenStyle ?? "angle");
  const results = fields.map((field): FieldResult => {
    const text = field.text || "";
    let findings: Finding[];
    if (field.hint) {
      // an image region with no readable text still gets a placeholder (fail-safe)
      const value = text || field.hint.type;
      findings = [{ type: field.hint.type, start: 0, end: value.length, text: value, score: field.hint.score, recognizer: "field-semantics", reason: "the field's html type says what it holds" }];
      const res = redactText(value, { ...opts, vault, findings });
      return summarize(field.id, res.text, res.replacements, findings, opts);
    }
    findings = analyze(text, opts);
    const res = redactText(text, { ...opts, vault, findings });
    return summarize(field.id, res.text, res.replacements, findings, opts);
  });
  return { fields: results, vault };
}

function summarize(id: string, text: string, replacements: Replacement[], findings: Finding[], opts: TextRedactOptions): FieldResult {
  const top = [...findings].sort((a, b) => b.score - a.score)[0];
  if (!top) return { id, text, replacements, primary: null };
  const d = decide(top, opts);
  return { id, text, replacements, primary: { type: top.type, score: top.score, decision: replacements.length || (d && d.action !== "allow") ? "redact" : "allow" } };
}
