/**
 * @redact/files: redact documents and images on the user's device before they
 * are uploaded to any AI. one vault is shared with the chat text, so a name in a
 * document gets the same placeholder as the same name typed in the prompt.
 *
 *   configure({ pdf, tesseract })     once, with locally hosted asset urls
 *   redactFile(file, { vault, ocr })  -> safe bytes + what was hidden
 */

import { redactText } from "@redact/core";
import { configurePdf, redactPdf, type PdfAssets } from "./pdf";
import { redactOffice } from "./ooxml";
import { redactImage } from "./image";
import { tesseractOcr, type TesseractPaths } from "./ocr";
import type { FileRedactOptions, FileRedactResult, InputFile, OcrEngine } from "./types";

export * from "./types";
export { tesseractOcr, redactPdf, redactOffice, redactImage };
export { redactCanvas } from "./image";
export { layoutText, boxesFor } from "./layout";

let defaultOcr: OcrEngine | null = null;

export function configure(cfg: { pdf?: PdfAssets; tesseract?: TesseractPaths }): void {
  if (cfg.pdf) configurePdf(cfg.pdf);
  if (cfg.tesseract) defaultOcr = tesseractOcr(cfg.tesseract);
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|log|xml|html?|ya?ml|ini|env|conf|cfg|sql|js|mjs|ts|tsx|jsx|py|java|go|rb|php|cs|c|cpp|h|sh|ps1|rtf|srt|vtt)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|gif)$/i;

export type FileKind = FileRedactResult["kind"];

export function kindOf(file: { name: string; type?: string }): FileKind {
  const t = file.type ?? "";
  if (/\.pdf$/i.test(file.name) || t === "application/pdf") return "pdf";
  if (/\.(docx|pptx|xlsx)$/i.test(file.name)) return "office";
  if (IMAGE_EXT.test(file.name) || t.startsWith("image/")) return "image";
  if (TEXT_EXT.test(file.name) || t.startsWith("text/") || t === "application/json") return "text";
  return "unsupported";
}

/** redact one file. never throws for unsupported types: it returns kind "unsupported" */
export async function redactFile(file: InputFile, opts: FileRedactOptions): Promise<FileRedactResult> {
  const o: FileRedactOptions = { ...opts, ocr: opts.ocr === undefined ? defaultOcr : opts.ocr };
  switch (kindOf(file)) {
    case "pdf":
      return redactPdf(file, o);
    case "office":
      return redactOffice(file, o);
    case "image":
      return redactImage(file, o);
    case "text": {
      const res = redactText(new TextDecoder().decode(file.bytes), o);
      return {
        name: file.name,
        type: file.type || "text/plain",
        bytes: new TextEncoder().encode(res.text),
        kind: "text",
        text: res.text,
        replacements: res.replacements,
        stats: res.stats,
        notes: [],
      };
    }
    default:
      return {
        name: file.name, type: file.type || "", bytes: file.bytes, kind: "unsupported", text: "",
        replacements: [], stats: {}, notes: ["This file type cannot be checked, so it was not changed."],
      };
  }
}
