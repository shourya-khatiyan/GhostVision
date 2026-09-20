// OCR for opaque regions (runs in the offscreen document, which has a DOM).
// uses tesseract.js with locally bundled worker + core wasm. traineddata is
// fetched once from the tessdata CDN (model weights only — no page pixels leave).

import { createWorker, type Worker } from "tesseract.js";
import type { OcrRequestRegion } from "../types";

let worker: Worker | null = null;
let initFailed = false;
let lastError = "";

/** create the tesseract worker once, using bundled local assets */
async function getWorker(): Promise<Worker | null> {
  if (worker) return worker;
  if (initFailed) return null;
  try {
    worker = await createWorker("eng", 1, {
      workerPath: chrome.runtime.getURL("tesseract/worker.min.js"),
      corePath: chrome.runtime.getURL("tesseract/"),
      langPath: "https://tessdata.projectnaptha.com/4.0.0",
      workerBlobURL: false,
      logger: () => {},
    });
    lastError = "";
    return worker;
  } catch (e) {
    initFailed = true;
    lastError = (e as Error).message || String(e);
    console.error("[ocr] worker init failed:", lastError);
    return null;
  }
}

export function getOcrError(): string {
  return lastError;
}

/**
 * OCR a set of regions cropped from the full screenshot canvas.
 * region rects are expected in physical (device) pixels matching the screenshot.
 */
export async function ocrRegions(
  source: HTMLCanvasElement,
  regions: OcrRequestRegion[]
): Promise<Array<{ id: string; text: string }>> {
  if (!regions.length) return [];

  const w = await getWorker();
  if (!w) return regions.map((r) => ({ id: r.id, text: "" }));

  const results: Array<{ id: string; text: string }> = [];
  const crop = document.createElement("canvas");
  const cctx = crop.getContext("2d")!;

  for (const r of regions) {
    const width = Math.max(1, Math.round(r.rect.width));
    const height = Math.max(1, Math.round(r.rect.height));
    if (width < 24 || height < 12) {
      results.push({ id: r.id, text: "" });
      continue;
    }
    try {
      crop.width = width;
      crop.height = height;
      cctx.clearRect(0, 0, width, height);
      cctx.drawImage(source, r.rect.x, r.rect.y, width, height, 0, 0, width, height);
      const { data } = await w.recognize(crop);
      results.push({ id: r.id, text: (data.text || "").trim() });
    } catch (e) {
      console.warn("[ocr] region failed", r.id, (e as Error).message);
      results.push({ id: r.id, text: "" });
    }
  }
  return results;
}
