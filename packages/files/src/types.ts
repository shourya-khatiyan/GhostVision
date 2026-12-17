/** shared types for file redaction. */

import type { Replacement, TextRedactOptions, Vault } from "@redact/core";

export interface InputFile {
  name: string;
  /** mime type if known; the extension decides when it is empty */
  type?: string;
  bytes: Uint8Array;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** placeholder drawn on the box, e.g. [EMAIL_1] */
  label?: string;
}

export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/** anything that can read words and their positions from an image */
export interface OcrEngine {
  recognize(image: CanvasImageSource | Blob): Promise<{ words: OcrWord[] }>;
}

/** extra visual detectors (e.g. a vision model) that return regions to cover */
export type VisualDetector = (canvas: HTMLCanvasElement | OffscreenCanvas) => Promise<Box[]>;

export interface FileRedactOptions extends TextRedactOptions {
  /** one vault per conversation, so placeholders match the chat text */
  vault: Vault;
  /** OCR for images and scanned pages; without it those are covered entirely (fail-safe) */
  ocr?: OcrEngine | null;
  visual?: VisualDetector[];
  onProgress?: (message: string) => void;
}

export interface FileRedactResult {
  name: string;
  type: string;
  bytes: Uint8Array;
  kind: "text" | "pdf" | "office" | "image" | "unsupported";
  /** sanitized text content, for previews and for chatbots that read text */
  text: string;
  replacements: Replacement[];
  stats: Record<string, number>;
  /** plain-english notes for the user, e.g. "page 2 was scanned, used OCR" */
  notes: string[];
}
