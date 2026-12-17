/** small canvas helpers that work in pages, extension offscreen documents and workers. */

import type { Box } from "./types";

export function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = Math.ceil(w);
    c.height = Math.ceil(h);
    return c;
  }
  return new OffscreenCanvas(Math.ceil(w), Math.ceil(h));
}

/** paint solid boxes over regions and write the placeholder inside when it fits */
export function burnBoxes(canvas: HTMLCanvasElement | OffscreenCanvas, boxes: Box[]): void {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  for (const b of boxes) {
    const pad = Math.max(1, b.h * 0.12);
    ctx.fillStyle = "#111318";
    ctx.fillRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
    if (b.label && b.h >= 9) {
      const size = Math.min(b.h * 0.8, 28);
      ctx.font = `600 ${size}px ui-monospace, monospace`;
      if (ctx.measureText(b.label).width <= b.w + pad * 2) {
        ctx.fillStyle = "#f3efe6";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, b.x, b.y + b.h / 2);
      }
    }
  }
}

export async function canvasToBytes(canvas: HTMLCanvasElement | OffscreenCanvas, type = "image/png", quality = 0.9): Promise<Uint8Array> {
  const blob = "convertToBlob" in canvas
    ? await canvas.convertToBlob({ type, quality })
    : await new Promise<Blob>((res, rej) => (canvas as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error("canvas export failed"))), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

/** decode image bytes onto a fresh canvas */
export async function imageToCanvas(bytes: Uint8Array, type = ""): Promise<HTMLCanvasElement | OffscreenCanvas> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const c = makeCanvas(bmp.width, bmp.height);
  (c.getContext("2d") as CanvasRenderingContext2D).drawImage(bmp, 0, 0);
  bmp.close();
  return c;
}
