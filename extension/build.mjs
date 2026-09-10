// build script for the ghostvision MV3 extension.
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
  popup: "src/popup/popup.ts",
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

/** copy html/css/manifest and the runtime assets */
function copyStatic() {
  copyFile(join(root, "manifest.json"), join(dist, "manifest.json"));
  copyFile(join(root, "src/offscreen.html"), join(dist, "offscreen.html"));
  copyFile(join(root, "src/popup/popup.html"), join(dist, "popup.html"));
  copyFile(join(root, "src/popup/popup.css"), join(dist, "popup.css"));
  copyFile(join(root, "src/panel/panel.css"), join(dist, "panel.css"));

  // onnxruntime-web wasm + worker glue
  const ortN = copyInto(pkg("onnxruntime-web/dist"), join(dist, "ort"));

  // tesseract worker + core wasm (traineddata is fetched at runtime, see ocr.ts)
  const twN = copyFile(
    pkg("tesseract.js/dist/worker.min.js"),
    join(dist, "tesseract/worker.min.js")
  );
  const tcN = copyInto(pkg("tesseract.js-core"), join(dist, "tesseract"));

  // converted vision model(s), if present
  const mdN = copyInto(join(root, "public/models"), join(dist, "models"));

  console.log(
    `[assets] ort:${ortN} tesseract-worker:${twN ? 1 : 0} tesseract-core:${tcN} models:${mdN}`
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
