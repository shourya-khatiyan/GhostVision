// offscreen document entrypoint. this is the only extension context that can use
// WebGPU, so all heavy on-device inference (vision + OCR) lives here.

import type { ExtMessage } from "./types";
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
