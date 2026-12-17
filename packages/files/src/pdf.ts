/**
 * pdf: read the text layer with positions, find sensitive spans, render each page,
 * paint over them, and rebuild the pdf from the painted page images. the output has
 * no hidden text layer, so nothing can be copied out from under a black box.
 * pages without a text layer (scans) go through OCR.
 */

import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { PDFDocument } from "pdf-lib";
import { burnBoxes, canvasToBytes, makeCanvas } from "./canvas";
import { redactPieces, type Piece } from "./layout";
import { redactCanvas } from "./image";
import type { FileRedactOptions, FileRedactResult, InputFile } from "./types";

export interface PdfAssets {
  /** url of pdf.worker.min.mjs */
  workerSrc: string;
  /** folder urls (ending in /) for fonts and decoders; optional but improves fidelity */
  standardFontDataUrl?: string;
  cMapUrl?: string;
  wasmUrl?: string;
}

let assets: PdfAssets | null = null;

export function configurePdf(a: PdfAssets): void {
  assets = a;
  GlobalWorkerOptions.workerSrc = a.workerSrc;
}

const SCALE = 2; // ~144 dpi: readable for people and for AI models, still small

export async function redactPdf(file: InputFile, opts: FileRedactOptions): Promise<FileRedactResult> {
  if (!assets) throw new Error("pdf support is not configured (call configure({ pdf }))");
  opts.onProgress?.("opening the pdf");
  const task = getDocument({
    data: file.bytes.slice(),
    standardFontDataUrl: assets.standardFontDataUrl,
    cMapUrl: assets.cMapUrl,
    cMapPacked: true,
    // defense in depth against malicious fonts (cf. CVE-2024-4367): never eval font code
    isEvalSupported: false,
    wasmUrl: assets.wasmUrl,
  } as never);
  const doc = await task.promise;

  const out = await PDFDocument.create();
  const notes: string[] = [];
  const replacements: FileRedactResult["replacements"] = [];
  const stats: Record<string, number> = {};
  const texts: string[] = [];

  for (let n = 1; n <= doc.numPages; n++) {
    opts.onProgress?.(`Page ${n} of ${doc.numPages}…`);
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: SCALE });
    const canvas = makeCanvas(viewport.width, viewport.height);
    await page.render({ canvas: canvas as HTMLCanvasElement, viewport } as never).promise;

    const content = await page.getTextContent();
    const pieces: Piece[] = [];
    for (const it of content.items as Array<{ str?: string; transform: number[]; width: number; height: number }>) {
      if (!it.str || !it.str.trim()) continue;
      const h = it.height || Math.hypot(it.transform[2], it.transform[3]);
      const [x1, y1] = viewport.convertToViewportPoint(it.transform[4], it.transform[5] - h * 0.25);
      const [x2, y2] = viewport.convertToViewportPoint(it.transform[4] + it.width, it.transform[5] + h);
      pieces.push({ text: it.str, box: { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) } });
    }

    let pageText: string;
    let pageRepl: FileRedactResult["replacements"];
    let pageStats: Record<string, number>;
    if (pieces.length) {
      const res = redactPieces(pieces, opts);
      burnBoxes(canvas, res.boxes);
      pageText = res.text;
      pageRepl = res.replacements;
      pageStats = res.stats;
    } else {
      notes.push(`Page ${n} has no text layer (scanned), so it was read with OCR.`);
      const res = await redactCanvas(canvas, opts);
      pageText = res.text;
      pageRepl = res.replacements;
      pageStats = res.stats;
      notes.push(...res.notes);
    }
    texts.push(pageText);
    replacements.push(...pageRepl);
    for (const [k, v] of Object.entries(pageStats)) stats[k] = (stats[k] ?? 0) + v;

    const img = await out.embedJpg(await canvasToBytes(canvas, "image/jpeg", 0.88));
    const base = page.getViewport({ scale: 1 });
    out.addPage([base.width, base.height]).drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
    page.cleanup();
  }
  await task.destroy();
  notes.push("Pages were rebuilt as images, so no hidden text or author metadata remains.");
  return {
    name: file.name.replace(/(\.pdf)?$/i, "-redacted.pdf"),
    type: "application/pdf",
    bytes: await out.save(),
    kind: "pdf",
    text: texts.join("\n\n"),
    replacements,
    stats,
    notes,
  };
}
