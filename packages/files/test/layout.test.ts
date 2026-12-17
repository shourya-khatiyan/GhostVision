import { test } from "node:test";
import assert from "node:assert/strict";
import { boxesFor, layoutText } from "../src/layout";

const piece = (text: string, x: number, y = 0) => ({ text, box: { x, y, w: text.length * 10, h: 12 } });

test("pieces become text with spaces and new lines", () => {
  const { text } = layoutText([piece("Rahul", 0), piece("Menon,", 60), piece("hello", 0, 30)]);
  assert.equal(text, "Rahul Menon,\nhello");
});

test("a box covers the whole word when only punctuation would stay visible", () => {
  const { placed } = layoutText([piece("I,", 0), piece("Rahul", 30), piece("Menon,", 90)]);
  const r = { type: "PERSON", action: "redact" as const, start: 3, end: 14, original: "Rahul Menon", replacement: "[PERSON_1]", score: 0.9, recognizer: "t", reason: "t" };
  const [box] = boxesFor(r, placed);
  assert.equal(box.x, 30);
  assert.equal(box.x + box.w, 90 + 60); // right edge of "Menon," including the comma
  assert.equal(box.label, "[PERSON_1]");
});
