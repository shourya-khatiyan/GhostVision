/** applies policy decisions to a text: the main entry point for chat, documents and agents. */

import { analyze } from "./analyzer";
import { decide } from "./policy";
import { Vault } from "./vault";
import type { Action, Finding, RedactOptions, RedactResult, Replacement, TokenStyle } from "./types";

/** keep the last 4 letters/digits, replace the rest, keep separators: XXXX-XXXX-1234 */
export function partialMask(type: string, value: string): string {
  if (type === "EMAIL") {
    const [user, domain] = value.split("@");
    return `${user.slice(0, 1)}***@${domain}`;
  }
  const alnum = value.replace(/[^A-Za-z0-9]/g, "").length;
  let seen = 0;
  return value.replace(/[A-Za-z0-9]/g, (c) => (++seen > alnum - 4 ? c : "X"));
}

/** coarser but still useful version of a value, or null if the type has none */
export function generalize(type: string, value: string): string | null {
  if (type === "DOB") {
    const y = value.match(/(?:19|20)\d{2}/);
    return y ? `born ${y[0]}` : null;
  }
  if (type === "COORD") {
    return value.replace(/(\d+\.\d)\d+/g, "$1");
  }
  return null;
}

export interface TextRedactOptions extends RedactOptions {
  /** reuse a vault to keep placeholders stable across messages, pages and files */
  vault?: Vault;
  tokenStyle?: TokenStyle;
  /** findings to use instead of running the analyzer (e.g. from OCR or field hints) */
  findings?: Finding[];
}

/** replacement text for one finding under one action */
function replace(f: Finding, action: Action, vault: Vault): string {
  if (action === "partial") return partialMask(f.type, f.text);
  if (action === "generalize") return generalize(f.type, f.text) ?? vault.token(f.type, f.text);
  return vault.token(f.type, f.text);
}

/** find, decide and replace sensitive spans in one text */
export function redactText(text: string, opts: TextRedactOptions = {}): RedactResult {
  const vault = opts.vault ?? new Vault(opts.tokenStyle ?? "angle");
  const findings = opts.findings ?? analyze(text, opts);
  const replacements: Replacement[] = [];
  const allowed: Finding[] = [];
  const stats: Record<string, number> = {};
  let out = "";
  let cursor = 0;

  for (const f of findings) {
    const d = decide(f, opts);
    if (!d) continue;
    if (d.action === "allow") {
      allowed.push(f);
      continue;
    }
    const r = replace(f, d.action, vault);
    out += text.slice(cursor, f.start) + r;
    cursor = f.end;
    stats[f.type] = (stats[f.type] ?? 0) + 1;
    replacements.push({ type: f.type, action: d.action, start: f.start, end: f.end, original: f.text, replacement: r, score: f.score, recognizer: f.recognizer, reason: `${f.reason}; ${d.why}` });
  }
  out += text.slice(cursor);
  return { text: out, replacements, allowed, stats };
}
