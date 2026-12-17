/**
 * office files (docx, pptx, xlsx) are zip archives of xml. we redact each paragraph's
 * text, the embedded pictures (via OCR), and author metadata, then zip it back.
 * when a paragraph holds sensitive data its text is merged into one run, so inline
 * formatting inside that paragraph is simplified; untouched paragraphs keep theirs.
 */

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { redactText } from "@redact/core";
import { canvasToBytes, imageToCanvas } from "./canvas";
import { redactCanvas } from "./image";
import type { FileRedactOptions, FileRedactResult, InputFile } from "./types";

// paragraph tag -> text tag, per format
const SHAPES = [
  { files: /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/, para: "w:p", text: "w:t" },
  { files: /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/, para: "a:p", text: "a:t" },
  { files: /^xl\/sharedStrings\.xml$/, para: "si", text: "t" },
  { files: /^xl\/worksheets\/sheet\d+\.xml$/, para: "is", text: "t" },
];
const META = /^docProps\/(core|app)\.xml$/;
const MEDIA = /^(word|ppt|xl)\/media\/.+\.(png|jpe?g)$/i;

export async function redactOffice(file: InputFile, opts: FileRedactOptions): Promise<FileRedactResult> {
  const zip: Record<string, Uint8Array> = unzipSync(file.bytes);
  const replacements: FileRedactResult["replacements"] = [];
  const stats: Record<string, number> = {};
  const notes: string[] = [];
  const texts: string[] = [];
  let mediaSkipped = 0;
  const add = (s: Record<string, number>) => { for (const [k, v] of Object.entries(s)) stats[k] = (stats[k] ?? 0) + v; };

  for (const path of Object.keys(zip).sort()) {
    const shape = SHAPES.find((s) => s.files.test(path));
    if (shape) {
      const xml = new DOMParser().parseFromString(strFromU8(zip[path]), "application/xml");
      for (const p of Array.from(xml.getElementsByTagName(shape.para))) {
        const runs = Array.from(p.getElementsByTagName(shape.text));
        const original = runs.map((r) => r.textContent ?? "").join("");
        if (!original.trim()) continue;
        const res = redactText(original, opts);
        texts.push(res.text);
        if (!res.replacements.length) continue;
        runs[0].textContent = res.text;
        runs[0].setAttribute("xml:space", "preserve");
        for (const r of runs.slice(1)) r.textContent = "";
        replacements.push(...res.replacements);
        add(res.stats);
      }
      zip[path] = strToU8(new XMLSerializer().serializeToString(xml));
    } else if (META.test(path)) {
      // author / last-modified-by / company are personal data hiding in metadata
      const xml = new DOMParser().parseFromString(strFromU8(zip[path]), "application/xml");
      let n = 0;
      for (const tag of ["dc:creator", "cp:lastModifiedBy", "Company", "Manager"]) {
        for (const el of Array.from(xml.getElementsByTagName(tag))) {
          if (el.textContent?.trim()) {
            el.textContent = opts.vault.token(tag === "Company" ? "CUSTOM" : "PERSON", el.textContent);
            n++;
          }
        }
      }
      if (n) {
        notes.push(`Removed ${n} author/company name(s) from the file's hidden metadata.`);
        stats.PERSON = (stats.PERSON ?? 0) + n;
      }
      zip[path] = strToU8(new XMLSerializer().serializeToString(xml));
    } else if (MEDIA.test(path) && !opts.ocr) {
      mediaSkipped++;
    } else if (MEDIA.test(path)) {
      opts.onProgress?.(`Checking embedded picture ${path.split("/").pop()}…`);
      try {
        const jpeg = /jpe?g$/i.test(path);
        const canvas = await imageToCanvas(zip[path], jpeg ? "image/jpeg" : "image/png");
        const res = await redactCanvas(canvas, opts);
        if (res.replacements.length || res.stats.IMAGE_PII) {
          zip[path] = await canvasToBytes(canvas, jpeg ? "image/jpeg" : "image/png");
          replacements.push(...res.replacements);
          add(res.stats);
          notes.push(`Redacted text inside the embedded picture ${path.split("/").pop()}.`);
        }
      } catch {
        notes.push(`Could not read the embedded picture ${path.split("/").pop()}; it was left as is.`);
      }
    }
  }

  if (mediaSkipped) notes.push(`${mediaSkipped} embedded picture(s) were not checked because text recognition is unavailable.`);
  const ext = file.name.match(/\.(docx|pptx|xlsx)$/i)?.[1] ?? "docx";
  return {
    name: file.name.replace(/(\.(docx|pptx|xlsx))?$/i, `-redacted.${ext}`),
    type: file.type || "application/octet-stream",
    bytes: zipSync(zip, { level: 6 }),
    kind: "office",
    text: texts.join("\n"),
    replacements,
    stats,
    notes,
  };
}
