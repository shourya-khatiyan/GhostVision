/** images: OCR the text, paint over sensitive words, add any visual-detector regions. */

import { burnBoxes, canvasToBytes, imageToCanvas } from "./canvas";
import { redactPieces, type Piece } from "./layout";
import type { Box, FileRedactOptions, FileRedactResult, InputFile, OcrEngine } from "./types";

/** OCR a canvas into positioned pieces */
export async function ocrPieces(ocr: OcrEngine, canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Piece[]> {
  const { words } = await ocr.recognize(canvas as CanvasImageSource);
  return words.map((w) => ({ text: w.text, box: { x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 } }));
}

/** redact what is drawn on a canvas, in place. returns what was found */
export async function redactCanvas(canvas: HTMLCanvasElement | OffscreenCanvas, opts: FileRedactOptions) {
  const notes: string[] = [];
  let boxes: Box[] = [];
  let text = "";
  let replacements: FileRedactResult["replacements"] = [];
  let stats: Record<string, number> = {};
  if (opts.ocr) {
    opts.onProgress?.("Reading text in the image (OCR)…");
    const res = redactPieces(await ocrPieces(opts.ocr, canvas), opts);
    boxes = res.boxes;
    text = res.text;
    replacements = res.replacements;
    stats = res.stats;
  } else {
    // no OCR available: we cannot tell what the image says, so cover all of it
    boxes = [{ x: 0, y: 0, w: canvas.width, h: canvas.height, label: opts.vault.token("IMAGE_PII", `image-${Date.now()}`) }];
    stats = { IMAGE_PII: 1 };
    notes.push("Text recognition was unavailable, so the whole image was covered.");
  }
  for (const detect of opts.visual ?? []) {
    opts.onProgress?.("looking for photos (vision model)…");
    const extra = await detect(canvas);
    if (extra.length) {
      boxes.push(...extra);
      stats.IMAGE_PII = (stats.IMAGE_PII ?? 0) + extra.length;
      notes.push(`${extra.length} region(s) flagged by the vision model.`);
    }
  }
  burnBoxes(canvas, boxes);
  return { text, replacements, stats, notes };
}

export async function redactImage(file: InputFile, opts: FileRedactOptions): Promise<FileRedactResult> {
  const canvas = await imageToCanvas(file.bytes, file.type);
  const res = await redactCanvas(canvas, opts);
  const jpeg = /jpe?g/i.test(file.type || file.name);
  const type = jpeg ? "image/jpeg" : "image/png";
  return {
    name: file.name.replace(/(\.[^.]+)?$/, jpeg ? "-redacted.jpg" : "-redacted.png"),
    type,
    bytes: await canvasToBytes(canvas, type),
    kind: "image",
    ...res,
  };
}
