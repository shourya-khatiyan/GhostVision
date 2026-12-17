// copies the runtime files that pdf.js and tesseract.js load at run time into a
// web folder, so pages can redact documents without any CDN (except OCR language data).
// usage: node scripts/copy-runtime-assets.mjs <target-dir>

import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(process.argv[2] ?? "public/vendor");
const nm = join(root, "node_modules");

const copies = [
  ["pdfjs-dist/build/pdf.worker.min.mjs", "pdfjs/pdf.worker.min.mjs"],
  ["pdfjs-dist/standard_fonts", "pdfjs/standard_fonts"],
  ["pdfjs-dist/cmaps", "pdfjs/cmaps"],
  ["pdfjs-dist/wasm", "pdfjs/wasm"],
  ["tesseract.js/dist/worker.min.js", "tesseract/worker.min.js"],
  ["tesseract.js-core", "tesseract"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "tesseract/lang/eng.traineddata.gz"],
  ["@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz", "tesseract/lang/hin.traineddata.gz"],
];
for (const [from, to] of copies) {
  const src = join(nm, from);
  if (!existsSync(src)) {
    console.warn(`[assets] missing ${from} (run npm install)`);
    continue;
  }
  mkdirSync(dirname(join(target, to)), { recursive: true });
  cpSync(src, join(target, to), { recursive: true });
}
// demo sample files
cpSync(join(root, "samples"), join(target, "..", "samples"), { recursive: true });
console.log(`[assets] copied pdf.js, tesseract and samples into ${target}`);
