// build script for the redact MV3 extension.
// bundles the TS entrypoints with esbuild and copies static assets + runtime
// wasm files (onnxruntime-web, tesseract) into dist/.

import { build, context } from "esbuild";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const dist = join(root, "dist");
const watch = process.argv.includes("--watch");

// npm workspaces hoist deps to the repo root, so resolve node_modules from the
// extension dir first, then fall back to the monorepo root.
const NM_ROOTS = [join(root, "node_modules"), join(root, "..", "node_modules")];
function pkg(rel) {
  for (const base of NM_ROOTS) {
    const p = join(base, rel);
    if (existsSync(p)) return p;
  }
  return join(NM_ROOTS[0], rel); // non-existent; callers handle gracefully
}

// entrypoints -> output file names
const entries = {
  background: "src/background.ts",
  content: "src/content.ts",
  offscreen: "src/offscreen.ts",
  sidepanel: "src/sidepanel/sidepanel.ts",
  chatshield: "src/chatshield/chatshield.ts",
  options: "src/options/options.ts",
};

/** copy a single file if it exists */
function copyFile(from, to) {
  if (!existsSync(from)) return false;
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
  return true;
}

/** copy every file from a dir (non recursive by default) into a target dir */
function copyInto(fromDir, toDir, { recursive = false } = {}) {
  if (!existsSync(fromDir)) return 0;
  mkdirSync(toDir, { recursive: true });
  let n = 0;
  for (const name of readdirSync(fromDir, { withFileTypes: true })) {
    const src = join(fromDir, name.name);
    const dst = join(toDir, name.name);
    if (name.isDirectory()) {
      if (recursive) n += copyInto(src, dst, { recursive });
    } else {
      cpSync(src, dst);
      n++;
    }
  }
  return n;
}

// self-hosted side-panel fonts (IBM Plex) so the ui works fully offline
const FONT_FILES = [
  "ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2",
  "ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2",
  "ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2",
  "ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff2",
  "ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2",
  "ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2",
  "ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2",
];

/** copy the popup font files into dist/fonts */
function copyFonts() {
  let n = 0;
  for (const rel of FONT_FILES) {
    const from = pkg(join("@fontsource", rel));
    const to = join(dist, "fonts", rel.split("/").pop());
    if (copyFile(from, to)) n++;
  }
  return n;
}

/** copy html/css/manifest and the runtime assets */
function copyStatic() {
  copyFile(join(root, "manifest.json"), join(dist, "manifest.json"));
  copyFile(join(root, "src/offscreen.html"), join(dist, "offscreen.html"));
  copyFile(join(root, "src/sidepanel/sidepanel.html"), join(dist, "sidepanel.html"));
  copyFile(join(root, "src/sidepanel/sidepanel.css"), join(dist, "sidepanel.css"));
  copyFile(join(root, "src/panel/panel.css"), join(dist, "panel.css"));
  copyFile(join(root, "src/options/options.html"), join(dist, "options.html"));

  // pdf.js worker + fonts/cmaps/decoders, used by the offscreen document to redact pdfs
  const pdfjs = pkg("pdfjs-dist");
  const pdfN =
    (copyFile(join(pdfjs, "build/pdf.worker.min.mjs"), join(dist, "pdfjs/pdf.worker.min.mjs")) ? 1 : 0) +
    copyInto(join(pdfjs, "standard_fonts"), join(dist, "pdfjs/standard_fonts")) +
    copyInto(join(pdfjs, "cmaps"), join(dist, "pdfjs/cmaps")) +
    copyInto(join(pdfjs, "wasm"), join(dist, "pdfjs/wasm"));

  const fontN = copyFonts();

  // onnxruntime-web wasm + worker glue
  const ortN = copyInto(pkg("onnxruntime-web/dist"), join(dist, "ort"));

  // tesseract worker + core wasm (traineddata is fetched at runtime, see ocr.ts)
  const twN = copyFile(
    pkg("tesseract.js/dist/worker.min.js"),
    join(dist, "tesseract/worker.min.js")
  );
  const tcN = copyInto(pkg("tesseract.js-core"), join(dist, "tesseract"));
  // english ocr model, shipped so ocr works offline and never waits on a public mirror
  copyFile(pkg("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), join(dist, "tesseract/lang/eng.traineddata.gz"));
  copyFile(pkg("@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz"), join(dist, "tesseract/lang/hin.traineddata.gz"));

  // converted vision model(s), if present
  const mdN = copyInto(join(root, "public/models"), join(dist, "models"));

  console.log(
    `[assets] ort:${ortN} tesseract-worker:${twN ? 1 : 0} tesseract-core:${tcN} pdfjs:${pdfN} models:${mdN} fonts:${fontN}`
  );
  if (ortN === 0)
    console.warn("[assets] onnxruntime-web not found - run npm install first");
}

const options = {
  entryPoints: Object.fromEntries(
    Object.entries(entries).map(([k, v]) => [k, join(root, v)])
  ),
  outdir: dist,
  bundle: true,
  format: "esm",
  target: "es2022",
  platform: "browser",
  sourcemap: true,
  logLevel: "info",
  // ort ships wasm loaded at runtime from ort/ ; keep it external-free but do not
  // try to bundle the .wasm binaries.
  loader: { ".wasm": "file" },
};

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

if (watch) {
  const ctx = await context(options);
  await ctx.rebuild();
  copyStatic();
  await ctx.watch();
  console.log("[watch] esbuild watching. copying assets once (restart to re-copy).");
} else {
  await build(options);
  copyStatic();
  console.log("[build] done -> extension/dist");
}
