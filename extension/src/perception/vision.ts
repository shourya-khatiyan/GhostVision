// on-device vision model (runs in the offscreen document, which can access WebGPU).
// loads WebRedact (YOLO-style ONNX) and returns text/image region boxes.
// degrades to backend "none" only after a real load attempt fails.

import * as ort from "onnxruntime-web";
import type { VisionBox, Rect } from "../types";

const MODEL_URL = chrome.runtime.getURL("models/webredact.onnx");
const INPUT = 640;
const CONF = 0.25;
const IOU = 0.45;
const CLASSES: Array<"text" | "image"> = ["text", "image"];

let session: ort.InferenceSession | null = null;
let backend = "none";
let lastError = "";
let triedInit = false;

/** point onnxruntime-web at the locally bundled wasm binaries */
function configureOrt() {
  ort.env.wasm.wasmPaths = chrome.runtime.getURL("ort/");
  ort.env.wasm.numThreads = 1;
}

/**
 * lazily create the inference session.
 * skip HEAD probes (unreliable on chrome-extension://) — try loading directly.
 */
export async function initVision(): Promise<string> {
  if (triedInit) return backend;
  triedInit = true;
  configureOrt();

  const providers: Array<"webgpu" | "wasm"> = ["webgpu", "wasm"];
  const errors: string[] = [];

  for (const ep of providers) {
    try {
      session = await ort.InferenceSession.create(MODEL_URL, {
        executionProviders: [ep],
        graphOptimizationLevel: "all",
      });
      backend = ep;
      lastError = "";
      console.info(`[vision] loaded webredact.onnx via ${ep}`);
      return backend;
    } catch (e) {
      const msg = (e as Error).message || String(e);
      errors.push(`${ep}: ${msg}`);
      console.warn(`[vision] provider ${ep} failed:`, msg);
      session = null;
    }
  }

  backend = "none";
  lastError = errors.join(" | ") || "model load failed";
  console.error("[vision] unavailable:", lastError);
  return backend;
}

export function getBackend(): string {
  return backend;
}

export function getVisionError(): string {
  return lastError;
}

/** allow a later run to retry after a failed init (e.g. model just bundled) */
export function resetVision(): void {
  triedInit = false;
  session = null;
  backend = "none";
  lastError = "";
}

/** letterbox ImageData into a 640x640 NCHW float tensor */
function preprocess(img: ImageData): { data: Float32Array; scale: number; padX: number; padY: number } {
  const scale = Math.min(INPUT / img.width, INPUT / img.height);
  const nw = Math.round(img.width * scale);
  const nh = Math.round(img.height * scale);
  const padX = Math.floor((INPUT - nw) / 2);
  const padY = Math.floor((INPUT - nh) / 2);

  const canvas = new OffscreenCanvas(INPUT, INPUT);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#727272";
  ctx.fillRect(0, 0, INPUT, INPUT);
  const tmp = new OffscreenCanvas(img.width, img.height);
  tmp.getContext("2d")!.putImageData(img, 0, 0);
  ctx.drawImage(tmp, 0, 0, img.width, img.height, padX, padY, nw, nh);

  const resized = ctx.getImageData(0, 0, INPUT, INPUT).data;
  const data = new Float32Array(INPUT * INPUT * 3);
  const plane = INPUT * INPUT;
  for (let p = 0; p < plane; p++) {
    data[p] = resized[p * 4] / 255;
    data[p + plane] = resized[p * 4 + 1] / 255;
    data[p + 2 * plane] = resized[p * 4 + 2] / 255;
  }
  return { data, scale, padX, padY };
}

interface Cand { rect: Rect; score: number; cls: number; }

function nms(cands: Cand[]): Cand[] {
  cands.sort((a, b) => b.score - a.score);
  const keep: Cand[] = [];
  for (const c of cands) {
    let ok = true;
    for (const k of keep) {
      if (k.cls !== c.cls) continue;
      const x1 = Math.max(c.rect.x, k.rect.x);
      const y1 = Math.max(c.rect.y, k.rect.y);
      const x2 = Math.min(c.rect.x + c.rect.width, k.rect.x + k.rect.width);
      const y2 = Math.min(c.rect.y + c.rect.height, k.rect.y + k.rect.height);
      const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      const uni = c.rect.width * c.rect.height + k.rect.width * k.rect.height - inter;
      if (uni > 0 && inter / uni > IOU) { ok = false; break; }
    }
    if (ok) keep.push(c);
  }
  return keep;
}

/** run detection; boxes are in original screenshot pixel coordinates */
export async function detect(img: ImageData): Promise<VisionBox[]> {
  if (!session) return [];
  const { data, scale, padX, padY } = preprocess(img);
  const input = new ort.Tensor("float32", data, [1, 3, INPUT, INPUT]);
  const feeds: Record<string, ort.Tensor> = { [session.inputNames[0]]: input };
  const out = await session.run(feeds);
  const t = out[session.outputNames[0]];
  const dims = t.dims;
  const arr = t.data as Float32Array;

  // support yolov8 [1, 4+nc, N] and some exports [1, N, 4+nc]
  let cands: Cand[] = [];
  if (dims.length === 3 && dims[1] === 4 + CLASSES.length) {
    const n = dims[2];
    for (let i = 0; i < n; i++) {
      let bestCls = 0;
      let bestScore = 0;
      for (let c = 0; c < CLASSES.length; c++) {
        const s = arr[(4 + c) * n + i];
        if (s > bestScore) { bestScore = s; bestCls = c; }
      }
      if (bestScore < CONF) continue;
      const cx = arr[0 * n + i];
      const cy = arr[1 * n + i];
      const w = arr[2 * n + i];
      const h = arr[3 * n + i];
      cands.push({
        rect: {
          x: (cx - w / 2 - padX) / scale,
          y: (cy - h / 2 - padY) / scale,
          width: w / scale,
          height: h / scale,
        },
        score: bestScore,
        cls: bestCls,
      });
    }
  } else if (dims.length === 3 && dims[2] === 4 + CLASSES.length) {
    const n = dims[1];
    const stride = dims[2];
    for (let i = 0; i < n; i++) {
      const base = i * stride;
      let bestCls = 0;
      let bestScore = 0;
      for (let c = 0; c < CLASSES.length; c++) {
        const s = arr[base + 4 + c];
        if (s > bestScore) { bestScore = s; bestCls = c; }
      }
      if (bestScore < CONF) continue;
      const cx = arr[base];
      const cy = arr[base + 1];
      const w = arr[base + 2];
      const h = arr[base + 3];
      cands.push({
        rect: {
          x: (cx - w / 2 - padX) / scale,
          y: (cy - h / 2 - padY) / scale,
          width: w / scale,
          height: h / scale,
        },
        score: bestScore,
        cls: bestCls,
      });
    }
  } else {
    console.warn("[vision] unexpected output shape", dims);
  }

  return nms(cands).map((c) => ({ cls: CLASSES[c.cls], score: c.score, rect: c.rect }));
}
