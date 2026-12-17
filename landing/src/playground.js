// REDACT playground: chat, files, vault and receipt rooms sharing one vault.
// everything runs in this tab; nothing is uploaded.

import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/600.css";
import { redactText, Vault, info } from "@redact/core";
import { configure, redactFile } from "@redact/files";
import { getDocument } from "pdfjs-dist";
import { gsap, reduced, smoothScroll, sectionThemes, reveals } from "./lib/motion.js";
import { play, soundToggle } from "./lib/sound.js";
import { scramble } from "./lib/scramble.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TOKEN = /\[[A-Z][A-Z_]*_\d+\]/g;
const tokHtml = (s) => esc(s).replace(TOKEN, (t) => `<span class="tk">${t}</span>`);

configure({
  pdf: { workerSrc: "/vendor/pdfjs/pdf.worker.min.mjs", standardFontDataUrl: "/vendor/pdfjs/standard_fonts/", cMapUrl: "/vendor/pdfjs/cmaps/", wasmUrl: "/vendor/pdfjs/wasm/" },
  tesseract: { workerPath: "/vendor/tesseract/worker.min.js", corePath: "/vendor/tesseract/", langPath: "/vendor/tesseract/lang" },
});

$("#sound-slot").replaceWith(soundToggle());
smoothScroll();
sectionThemes();
document.querySelectorAll(".room-title, .drop, .samples, .vault-grid, .receipt").forEach((el) => el.setAttribute("data-reveal", ""));
reveals();

let vault = new Vault("square");
const outgoing = []; // what left this tab: { text } or { file, hidden }

// ---------- chat ----------

const log = $("#log");
const prompt = $("#prompt");
let queued = [];

prompt.addEventListener("input", () => {
  prompt.style.height = "auto";
  prompt.style.height = `${Math.min(prompt.scrollHeight, 200)}px`;
});
prompt.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("#composer").requestSubmit();
  }
});
$("#starters").addEventListener("click", (e) => {
  const p = e.target.closest("button")?.dataset.p;
  if (!p) return;
  prompt.value = p;
  prompt.dispatchEvent(new Event("input"));
  $("#composer").requestSubmit();
});
$("#attach").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", () => {
  queued.push(...$("#file").files);
  $("#file").value = "";
  $("#attached").innerHTML = queued.map((f) => `<span class="file-chip"><i></i><span>${esc(f.name)}<small>will be checked first</small></span></span>`).join("");
});

/** the user's message with sensitive spans marked, ready to scramble into tokens */
function userBubble(text, res) {
  let html = "";
  let at = 0;
  for (const r of res.replacements) {
    html += esc(text.slice(at, r.start)) + `<span class="pii" data-token="${esc(r.replacement)}">${esc(r.original)}</span>`;
    at = r.end;
  }
  html += esc(text.slice(at));
  const el = document.createElement("div");
  el.className = "u-msg";
  el.innerHTML = html + '<span class="sweep" aria-hidden="true"></span>';
  return el;
}

/** a reply that could only be written from placeholders */
function draftReply(masked) {
  const seen = [...new Set(masked.match(TOKEN) ?? [])];
  const first = (type) => seen.find((t) => t.startsWith(`[${type}_`));
  const lines = [`Hello ${first("PERSON") ?? "there"},`, "", "I only received placeholders, so I will use them as they are:"];
  for (const t of seen) lines.push(`• ${info(t.slice(1, t.lastIndexOf("_"))).label}: ${t}`);
  if (seen.some((t) => /PASSWORD|API_KEY|SECRET/.test(t))) lines.push("", "Tip: rotate the secrets you shared, even though I never saw them.");
  if (!seen.length) lines.push("Nothing sensitive was in your message.");
  lines.push("", "Regards,", "Your assistant");
  return lines.join("\n");
}

/** show the reply either as the AI wrote it or with real values put back */
function renderReply(el, masked, mine) {
  el.innerHTML = esc(masked).replace(TOKEN, (t) => {
    const real = vault.lookup(t);
    return mine && real ? `<span class="tk real">${esc(real)}</span>` : `<span class="tk">${t}</span>`;
  });
}

$("#composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = prompt.value.trim();
  const files = queued;
  if (!text && !files.length) return;
  queued = [];
  $("#attached").innerHTML = "";
  prompt.value = "";
  prompt.style.height = "auto";
  $(".hello", log)?.remove();
  $("#starters")?.remove();

  const res = redactText(text, { vault });
  const bubble = userBubble(text, res);
  log.appendChild(bubble);
  play("whoosh");

  // sweep across the bubble, then each value turns into its token
  if (!reduced) await gsap.fromTo($(".sweep", bubble), { x: -100 }, { x: bubble.offsetWidth + 40, duration: 0.7, ease: "power2.inOut" });
  for (const span of bubble.querySelectorAll(".pii")) {
    span.classList.replace("pii", "tk");
    await scramble(span, span.dataset.token, { duration: 380 });
  }
  if (res.replacements.length) {
    const b = document.createElement("div");
    b.className = "badge-hidden";
    b.textContent = `🔒 ${res.replacements.length} hidden before sending`;
    log.appendChild(b);
  }
  if (text) outgoing.push({ text: res.text });

  // files: checked here, only safe copies count as sent
  let fileTokens = "";
  for (const f of files) {
    const chip = document.createElement("div");
    chip.className = "file-chip";
    chip.style.justifySelf = "end";
    chip.innerHTML = `<i></i><span>${esc(f.name)}<small>checking…</small></span>`;
    log.appendChild(chip);
    try {
      const r = await runFile(f);
      const n = r.replacements.length;
      chip.querySelector("small").textContent = `${n} hidden · open in Files ↓`;
      chip.style.cursor = "pointer";
      chip.addEventListener("click", () => $("#docs").scrollIntoView({ behavior: "smooth" }));
      fileTokens += " " + r.text;
    } catch {
      chip.querySelector("small").textContent = "could not check: not sent";
    }
  }

  const masked = draftReply(res.text + fileTokens);
  const wrap = document.createElement("div");
  wrap.className = "a-wrap";
  wrap.innerHTML = `<div class="view-switch" role="group" aria-label="Reply view"><button aria-pressed="true" data-v="ai">What the AI sees</button><button aria-pressed="false" data-v="me">What you see</button></div><div class="a-msg"></div>`;
  log.appendChild(wrap);
  const msg = $(".a-msg", wrap);
  // stream the reply like a chatbot, then allow switching views
  if (reduced) renderReply(msg, masked, false);
  else for (let i = 0; i <= masked.length; i += 3) { renderReply(msg, masked.slice(0, i), false); await new Promise((r) => setTimeout(r, 12)); }
  renderReply(msg, masked, false);
  wrap.querySelector(".view-switch").addEventListener("click", (ev) => {
    const btn = ev.target.closest("button");
    if (!btn) return;
    const mine = btn.dataset.v === "me";
    wrap.querySelectorAll(".view-switch button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    renderReply(msg, masked, mine);
    play(mine ? "restore" : "tick");
  });
  refreshVault();
  refreshReceipt();
});

// ---------- documents ----------

const viewer = $("#viewer");
const urls = [];

/** redact one file with the shared vault and show it in the lab */
async function runFile(file) {
  viewer.hidden = false;
  $("#v-name").textContent = file.name;
  $("#v-status").textContent = "scanning…";
  $("#v-found").innerHTML = "";
  $("#ba-before").innerHTML = "";
  $("#ba-after").innerHTML = "";
  $("#v-dl").removeAttribute("href");
  const beam = reduced ? null : gsap.fromTo("#ba-beam", { x: 0 }, { x: () => $("#ba").offsetWidth + 140, duration: 1.1, ease: "none", repeat: -1 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const res = await redactFile({ name: file.name, type: file.type, bytes }, { vault, onProgress: (m) => ($("#v-status").textContent = m) });
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    const outUrl = URL.createObjectURL(new Blob([res.bytes], { type: res.type }));
    const inUrl = URL.createObjectURL(new Blob([bytes], { type: file.type }));
    urls.push(outUrl, inUrl);
    await showCompare(res, bytes, inUrl, outUrl);
    $("#v-dl").href = outUrl;
    $("#v-dl").download = res.name;
    $("#v-status").textContent = res.kind === "unsupported" ? "cannot check this type" : `${res.replacements.length} hidden`;
    $("#v-found").innerHTML =
      Object.entries(res.stats).map(([k, v]) => `<span>${esc(info(k).label)} × ${v}</span>`).join("") +
      res.notes.map((n) => `<span class="note">${esc(n)}</span>`).join("");
    outgoing.push({ file: res.name, hidden: res.replacements.length, text: res.text });
    play("lock");
    refreshVault();
    refreshReceipt();
    return res;
  } finally {
    beam?.kill();
    gsap.set("#ba-beam", { x: -200 });
  }
}

/** render page 1 of a pdf into a canvas */
async function pdfCanvas(bytes) {
  const doc = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const vp = page.getViewport({ scale: 1.6 });
  const c = document.createElement("canvas");
  c.width = vp.width;
  c.height = vp.height;
  await page.render({ canvas: c, viewport: vp }).promise;
  return c;
}

/** the before/after slider content for each kind of file */
async function showCompare(res, bytes, inUrl, outUrl) {
  const before = $("#ba-before");
  const after = $("#ba-after");
  if (res.kind === "image") {
    before.innerHTML = `<img src="${inUrl}" alt="original" />`;
    after.innerHTML = `<img src="${outUrl}" alt="safe copy" />`;
  } else if (res.kind === "pdf") {
    before.replaceChildren(await pdfCanvas(bytes));
    after.replaceChildren(await pdfCanvas(res.bytes));
  } else {
    const masked = res.text || new TextDecoder().decode(res.bytes);
    const real = vault.rehydrate(masked, { bare: false });
    let marked = esc(masked).replace(TOKEN, (t) => `<span class="pii">${esc(vault.lookup(t) ?? t)}</span>`);
    if (real === masked) marked = esc(masked);
    before.innerHTML = `<pre>${marked}</pre>`;
    after.innerHTML = `<pre>${tokHtml(masked)}</pre>`;
  }
  setCut(50);
}

const ba = $("#ba");
const setCut = (v) => ba.style.setProperty("--cut", `${v}%`);
$("#ba-range").addEventListener("input", (e) => setCut(e.target.value));

const drop = $("#drop");
drop.addEventListener("click", () => $("#docfile").click());
drop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && $("#docfile").click());
$("#docfile").addEventListener("change", () => { const f = $("#docfile").files[0]; $("#docfile").value = ""; if (f) runFile(f); });
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) runFile(f); });
$("#samples").addEventListener("click", async (e) => {
  const name = e.target.closest("button")?.dataset.s;
  if (!name) return;
  const blob = await (await fetch(`/samples/${name}`)).blob();
  runFile(new File([blob], name, { type: blob.type }));
});

// ---------- vault ----------

const COLORS = { identity: "#6fd6b5", contact: "#e0b24a", "government-id": "#ff8a70", financial: "#8fb7ff", credential: "#f06292", technical: "#b39ddb", location: "#4dd0e1", organisation: "#a5d6a7", custom: "#cfd8dc" };

function refreshVault() {
  const entries = vault.entries();
  $("#v-total").textContent = String(entries.length);
  // donut by category
  const byCat = {};
  for (const e of entries) byCat[info(e.type).category] = (byCat[info(e.type).category] ?? 0) + 1;
  const r = 80;
  const C = 2 * Math.PI * r;
  let off = 0;
  $("#donut").innerHTML =
    `<circle cx="100" cy="100" r="${r}" stroke="#2c3038" />` +
    Object.entries(byCat).map(([cat, n]) => {
      const len = (n / entries.length) * C;
      const seg = `<circle cx="100" cy="100" r="${r}" stroke="${COLORS[cat] ?? "#cfd8dc"}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}"><title>${esc(cat)}: ${n}</title></circle>`;
      off += len;
      return seg;
    }).join("");
  $("#cards").innerHTML = entries.length
    ? entries.slice().reverse().map((e) => `<button class="card" aria-label="${esc(e.token)}, click to reveal"><span class="card-in"><span class="face front"><b>${esc(e.token)}</b><small>${esc(info(e.type).label)} · AI sees this</small></span><span class="face back"><b>${esc(e.original)}</b><small>only on this device</small></span></span></button>`).join("")
    : '<p class="empty">Send a chat message or drop a file. Hidden values appear here.</p>';
}
$("#cards").addEventListener("click", (e) => {
  const c = e.target.closest(".card");
  if (!c) return;
  c.classList.toggle("open");
  play(c.classList.contains("open") ? "restore" : "tick");
});
$("#forget").addEventListener("click", () => {
  vault = new Vault("square");
  outgoing.length = 0;
  refreshVault();
  refreshReceipt();
  play("lock");
});

// ---------- receipt ----------

function refreshReceipt() {
  $("#r-time").textContent = new Date().toLocaleTimeString();
  $("#r-body").innerHTML = outgoing.length
    ? outgoing.map((o) => (o.file ? `<p>📎 ${esc(o.file)} <span class="tk">${o.hidden} hidden</span></p>` : `<p>${tokHtml(o.text)}</p>`)).join("")
    : '<p class="empty">Nothing sent yet.</p>';
  // honest check: does any real value appear in what left the tab?
  const sent = outgoing.map((o) => o.text ?? "").join("\n");
  const leaked = vault.entries().filter((e) => sent.includes(e.original)).length;
  $("#r-stamp").textContent = String(leaked);
  $("#r-stamp").style.color = leaked ? "#c2381b" : "";
}

refreshVault();
refreshReceipt();
