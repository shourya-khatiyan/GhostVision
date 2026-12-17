/** a tesseract.js OCR engine with locally hosted worker and wasm files. */

import { createWorker, type Worker } from "tesseract.js";
import type { OcrEngine } from "./types";

export interface TesseractPaths {
  workerPath: string;
  corePath: string;
  /** folder holding eng.traineddata.gz and hin.traineddata.gz (hindi, ~1.4 MB). ship it locally: the public mirror can be very slow */
  langPath?: string;
}

/** lazily start one tesseract worker and reuse it */
export function tesseractOcr(paths: TesseractPaths): OcrEngine {
  let worker: Promise<Worker> | null = null;
  return {
    async recognize(image) {
      worker ??= createWorker("eng+hin", 1, {
        workerPath: paths.workerPath,
        corePath: paths.corePath,
        langPath: paths.langPath ?? "https://tessdata.projectnaptha.com/4.0.0",
        workerBlobURL: false,
        logger: () => {},
      });
      const w = await worker;
      const { data } = await w.recognize(image as never);
      return { words: (data.words ?? []).filter((x) => x.text.trim()).map((x) => ({ text: x.text, bbox: x.bbox })) };
    },
  };
}
