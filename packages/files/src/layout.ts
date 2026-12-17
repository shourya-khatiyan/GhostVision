/**
 * turns positioned text pieces (OCR words or PDF text items) into one string the
 * engine can read, then maps engine findings back to rectangles to paint over.
 */

import { redactText } from "@redact/core";
import type { Replacement } from "@redact/core";
import type { Box, FileRedactOptions } from "./types";

export interface Piece {
  text: string;
  /** rectangle of the whole piece in canvas pixels */
  box: { x: number; y: number; w: number; h: number };
}

interface Placed extends Piece {
  start: number;
  end: number;
}

/** join pieces into text: a new line when the next piece sits lower, else a space */
export function layoutText(pieces: Piece[]): { text: string; placed: Placed[] } {
  let text = "";
  const placed: Placed[] = [];
  pieces.forEach((p, i) => {
    if (i > 0) {
      const prev = pieces[i - 1].box;
      const newLine = p.box.y > prev.y + prev.h * 0.6;
      const gap = p.box.x - (prev.x + prev.w);
      text += newLine ? "\n" : gap > prev.h * 0.15 ? " " : "";
    }
    const start = text.length;
    text += p.text;
    placed.push({ ...p, start, end: text.length });
  });
  return { text, placed };
}

/** rectangles that cover the characters [start, end) of the laid-out text */
export function boxesFor(r: Replacement, placed: Placed[]): Box[] {
  const out: Box[] = [];
  for (const p of placed) {
    if (p.end <= r.start || p.start >= r.end) continue;
    const len = Math.max(1, p.end - p.start);
    let a = Math.max(r.start, p.start) - p.start;
    let b = Math.min(r.end, p.end) - p.start;
    // character widths vary, so when only punctuation would stay uncovered ("Menon," / "1234K.")
    // cover the whole piece rather than risk leaving the last letter visible
    if (/^[\p{P}\s]*$/u.test(p.text.slice(b))) b = len;
    if (/^[\p{P}\s]*$/u.test(p.text.slice(0, a))) a = 0;
    out.push({ x: p.box.x + (p.box.w * a) / len, y: p.box.y, w: (p.box.w * (b - a)) / len, h: p.box.h });
  }
  // label only the first box of a replacement; merge boxes that sit on one line
  const merged: Box[] = [];
  for (const b of out) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.y - b.y) < b.h * 0.5 && b.x - (last.x + last.w) < b.h * 1.5) {
      const right = Math.max(last.x + last.w, b.x + b.w);
      last.w = right - last.x;
      last.h = Math.max(last.h, b.h);
    } else merged.push({ ...b });
  }
  if (merged[0]) merged[0].label = r.action === "redact" ? r.replacement : undefined;
  return merged;
}

/** redact positioned text: returns the safe text, replacements and boxes to paint */
export function redactPieces(pieces: Piece[], opts: FileRedactOptions) {
  const { text, placed } = layoutText(pieces);
  const res = redactText(text, opts);
  const boxes = res.replacements.flatMap((r) => boxesFor(r, placed));
  return { ...res, sourceText: text, boxes };
}
