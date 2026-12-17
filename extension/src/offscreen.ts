// offscreen document entrypoint. this is the only extension context that can use
// WebGPU, so all heavy on-device inference (vision + OCR) lives here.

import type { ExtMessage } from "./types";

// an offscreen document never paints, so requestAnimationFrame never fires. pdf.js
// waits on it between render chunks; a timer keeps rendering moving here.
window.requestAnimationFrame = (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 0);
window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
import { detect, getVisionError, initVision } from "./perception/vision";
import { getOcrError, ocrRegions } from "./perception/ocr";

/** decode a dataURL screenshot into a canvas + ImageData */
async function loadScreenshot(dataUrl: string): Promise<{ canvas: HTMLCanvasElement; image: ImageData }> {
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, image };
}

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type !== "OFFSCREEN_ANALYZE") return;

  (async () => {
    const timings: Record<string, number> = {};
    const t0 = performance.now();
    const { canvas, image } = await loadScreenshot(msg.screenshot);
    timings.decode = performance.now() - t0;

    const tV = performance.now();
    const backend = await initVision();
    const visionBoxes = backend !== "none" ? await detect(image) : [];
    timings.vision = performance.now() - tV;

    const tO = performance.now();
    const ocrTexts = await ocrRegions(canvas, msg.ocrRegions);
    timings.ocr = performance.now() - tO;

    sendResponse({
      type: "OFFSCREEN_RESULT",
      visionBoxes,
      ocrTexts,
      backend,
      timings,
      visionError: backend === "none" ? getVisionError() : undefined,
      ocrError: getOcrError() || undefined,
      opaqueRegionCount: msg.ocrRegions.length,
    });
  })().catch((e) => {
    sendResponse({
      type: "OFFSCREEN_RESULT",
      visionBoxes: [],
      ocrTexts: [],
      backend: "none",
      timings: {},
      visionError: (e as Error).message,
      opaqueRegionCount: (msg as { ocrRegions?: unknown[] }).ocrRegions?.length ?? 0,
    });
  });

  return true; // async response
});

// ---------- chat shield: redact uploaded files on the device ----------

import { Vault } from "@redact/core";
import { configure, redactFile, type Box } from "@redact/files";
import { fromB64, toB64 } from "./chatshield/b64";

const url = (p: string) => chrome.runtime.getURL(p);
configure({
  pdf: { workerSrc: url("pdfjs/pdf.worker.min.mjs"), standardFontDataUrl: url("pdfjs/standard_fonts/"), cMapUrl: url("pdfjs/cmaps/"), wasmUrl: url("pdfjs/wasm/") },
  tesseract: { workerPath: url("tesseract/worker.min.js"), corePath: url("tesseract/"), langPath: url("tesseract/lang") },
});

/** the on-device vision model, when loaded, also covers photos (faces on id cards) */
async function photoRegions(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Box[]> {
  // the vision model is optional here: if it is not ready within 8 s, skip it
  const backend = await Promise.race([initVision(), new Promise<"none">((ok) => setTimeout(() => ok("none"), 8000))]);
  if (backend === "none") return [];
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const boxes = await detect(ctx.getImageData(0, 0, canvas.width, canvas.height));
  return boxes.filter((b) => b.cls === "image" && b.score >= 0.5).map((b) => ({ x: b.rect.x, y: b.rect.y, w: b.rect.width, h: b.rect.height }));
}

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type !== "OFFSCREEN_REDACT_FILE") return;
  (async () => {
    const vault = Vault.from(msg.vault as never, "square");
    let stage = "starting";
    const work = redactFile(
      { name: msg.file.name, type: msg.file.type, bytes: fromB64(msg.file.b64) },
      { ...(msg.options as object), vault, visual: [photoRegions], onProgress: (m) => (stage = m) }
    );
    // never leave the upload hanging: give up (and refuse the file) after a minute
    const res = await Promise.race([
      work,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`timed out while: ${stage}`)), 60_000)),
    ]);
    // originals stay in the vault (returned to the same tab); the result lists types only
    sendResponse({
      ok: true,
      kind: res.kind,
      file: { name: res.name, type: res.type, b64: toB64(res.bytes) },
      stats: res.stats,
      notes: res.notes,
      vault: vault.toJSON(),
    });
  })().catch((e) => sendResponse({ ok: false, error: (e as Error).message }));
  return true;
});
