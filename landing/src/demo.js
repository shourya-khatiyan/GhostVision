// guided demo: runs the extension's real privacy engine on a sample page and
// shows, side by side, what the cloud receives with the firewall off and on.

import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-mono/400.css";
import { runPrivacyEngine, roleFor } from "../../extension/src/privacy/engine";
import { decide } from "../../extension/src/privacy/policy";
import { apiBase } from "./data.js";
import { smoothScroll, sectionThemes, reveals } from "./lib/motion.js";
import { play, soundToggle } from "./lib/sound.js";
import { ELEMENTS, FIELDS, PAGE_URL, TASKS, VIEWPORT } from "./demo-data.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const byId = new Map(FIELDS.map((f) => [f.id, f]));
const isToken = (s) => /^<[A-Z_]+_\d+>$/.test(s);

let task = TASKS[0].task;
let cur = null;

/** run the real engine and build both payloads for the current task */
function compute() {
  const res = runPrivacyEngine(ELEMENTS, task, PAGE_URL, VIEWPORT);
  const cls = new Map(res.classifications.map((c) => [c.elementId, c]));
  // same shape the extension builds when the firewall is off: real values, no masking
  const raw = ELEMENTS.filter((e) => (e.text || "").trim() || roleFor(e) !== "text").map((e) => ({
    id: e.id, text: e.text || "", rect: e.rect, tag: e.tag, selector: e.selector, role: roleFor(e),
  }));
  const on = res.sanitized.elements;
  const onText = new Map(on.map((e) => [e.id, e.text]));
  // a real value counts as leaked when it appears in the payload that is sent
  const leaks = (els) => {
    const json = JSON.stringify(els);
    return Object.values(res.mapping).filter((v) => v && json.includes(JSON.stringify(v).slice(1, -1))).length;
  };
  return { res, cls, raw, on, onText, offLeaks: leaks(raw), onLeaks: leaks(on) };
}

/** plain-english reason for one decision */
function why(c) {
  if (!c.piiType) return "Nothing sensitive. Kept so the agent can find its way around.";
  const pol = decide(c.piiType, task);
  if (c.decision === "redact") {
    if (pol.decision === "allow") return "Not sure it is safe, so hidden (fail-safe).";
    if (pol.sensitivity === "never") return "Personal or secret. Always hidden.";
    return "Sometimes sensitive. This task does not need it.";
  }
  return "Sometimes sensitive. This task needs it, so it is released.";
}

// ---------- 1. the page ----------

function renderPage() {
  const v = (id, shown) => {
    const c = cur.cls.get(id);
    const k = !c.piiType ? "" : c.decision === "redact" ? "hide" : "keep";
    return `<span class="pv ${k}" data-id="${id}" tabindex="0" title="${esc(byId.get(id).label)}">${esc(shown ?? byId.get(id).text)}</span>`;
  };
  $("pageview").innerHTML = `
    <div class="pg-nav"><span>${v("nav1")}</span><span>${v("nav2")}</span><span>${v("nav3")}</span><span>${v("nav4")}</span>
      <span class="pg-user">${v("user")}<small>${v("role")}</small></span></div>
    <div class="pg-card">
      <div class="pg-h"><b>${v("title")}</b><span class="pg-pill">${v("ticket")}</span></div>
      <div class="pg-strip"><span>Spacecraft <br>${v("mission")}</span><span>Next window<br>${v("window")}</span><span>Sub-satellite point<br>${v("coord")}</span></div>
      <div class="pg-form">
        <label>Reporter name ${v("f-name")}</label>
        <label>Reporter email ${v("f-email")}</label>
        <label>Subsystem ${v("f-sub")}</label>
        <label>Severity ${v("f-sev")}</label>
        <label class="full">Description ${v("f-desc")}</label>
        <label>Access key ${v("f-key", "••••••••••••••")}</label>
        <label>2FA code ${v("f-otp")}</label>
        <div class="pg-btn">${v("submit")}</div>
      </div>
      <div class="pg-badge"><div class="pg-img">badge photo</div><div>${v("badge")}</div></div>
    </div>`;
}

// ---------- 2. ledger ----------

function renderLedger() {
  const rows = FIELDS.map((f) => {
    const c = cur.cls.get(f.id);
    const sent = cur.onText.get(f.id) ?? "";
    const hide = c.decision === "redact";
    const found = c.piiType ? `<span class="type">${esc(c.piiType)}</span><small>${Math.round(c.confidence * 100)}% sure</small>` : `<small>nothing</small>`;
    const sentHtml = isToken(sent) ? `<span class="tok">${esc(sent)}</span>` : esc(clip(sent, 40));
    return `<tr data-id="${f.id}" class="${hide ? "hide" : c.piiType ? "keep" : ""}">
      <td>${esc(f.label)}</td>
      <td class="mono">${esc(clip(f.text, 40))}</td>
      <td>${found}</td>
      <td><span class="dec ${hide ? "hide" : "keep"}">${hide ? "HIDE" : "KEEP"}</span><small>${esc(why(c))}</small></td>
      <td class="mono ${hide ? "bad" : ""}">${esc(clip(f.text, 40))}</td>
      <td class="mono">${sentHtml}</td></tr>`;
  }).join("");
  $("ledger").innerHTML = `<thead><tr><th>Item on the page</th><th>Real value</th><th>Detected</th><th>Decision for this task</th><th class="c-off">Firewall OFF sends</th><th class="c-on">Firewall ON sends</th></tr></thead><tbody>${rows}</tbody>`;
}

// ---------- 3. payloads ----------

function renderPayloads() {
  const line = (e, text, cls) =>
    `<span class="id">${esc(e.id.padEnd(8))}</span><span class="role">${esc((e.role || "").padEnd(7))}</span>${cls ? `<span class="${cls}">${esc(text)}</span>` : esc(text)}\n`;
  $("off-payload").innerHTML = cur.raw.map((e) => line(e, e.text, cur.cls.get(e.id).decision === "redact" ? "leak" : "")).join("");
  $("on-payload").innerHTML = cur.on.map((e) => line(e, e.text, isToken(e.text) ? "tok" : "")).join("");
  $("off-count").textContent = `${cur.offLeaks} sensitive values sent in the clear`;
  $("on-count").textContent = `${cur.onLeaks} sensitive values sent`;

  const sens = cur.res.counts.redacted;
  const kept = cur.on.filter((e) => !isToken(e.text)).length;
  const kpi = (n, c, tone = "") => `<div class="kpi"><div class="kpi-n ${tone}">${n}</div><div class="kpi-c">${c}</div></div>`;
  $("score").innerHTML =
    kpi(FIELDS.length, "items on the page") +
    kpi(cur.res.counts.piiDetected, "sensitive-looking items found") +
    kpi(cur.offLeaks, "real values exposed with the firewall off", cur.offLeaks ? "risk" : "") +
    kpi(cur.onLeaks, "real values exposed with the firewall on", "safe") +
    kpi(kept, "items still visible, so the agent keeps working");
  void sens;
}

// ---------- 5. mapping ----------

function renderMapping() {
  const entries = Object.entries(cur.res.mapping);
  $("mapping").innerHTML = entries.length
    ? entries.map(([t, real]) => `<button class="map" data-t="${esc(t)}"><span class="tok">${esc(t)}</span><i>→</i><span class="mono">${esc(clip(real, 44))}</span></button>`).join("")
    : '<p class="fine">Nothing was hidden for this task, so there is nothing to look up.</p>';
  $("action").textContent = "click a placeholder →";
  $("resolved").textContent = "…";
}

function resolveToken(token) {
  const el = cur.on.find((e) => e.text === token);
  const f = el && byId.get(el.id);
  const real = cur.res.mapping[token];
  const isInput = f && ["input", "textarea", "select"].includes(f.tag);
  $("action").textContent = JSON.stringify(
    { type: isInput ? "type" : "click", selector: f ? f.selector : "…", value: isInput ? token : undefined }, null, 2);
  $("resolved").innerHTML = `Looks up <span class="tok">${esc(token)}</span> in the private table<br>→ <b class="mono">${esc(real)}</b><br><small>${isInput ? `types it into “${esc(f.label)}”` : "uses it only locally"}. The cloud never learns this value.</small>`;
}

// ---------- 4. send to the real server ----------

async function send() {
  const out = $("cloud-out");
  out.hidden = false;
  out.innerHTML = '<p class="fine">Sending…</p>';
  const base = apiBase();
  const body = (elements, mode) => ({ task, url: PAGE_URL, viewport: VIEWPORT, elements, mode, step: 1, history: [] });
  try {
    const post = async (b) => {
      const r = await fetch(`${base}/agent/act`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
      if (!r.ok) throw new Error(`server ${r.status}`);
      return r.json();
    };
    const offR = await post(body(cur.raw, "off"));
    const onR = await post(body(cur.on, "on"));
    const log = await (await fetch(`${base}/cloud/received`)).json();
    const seen = (mode) => (log.entries || []).find((e) => e.mode === mode && e.url === PAGE_URL && e.task === task);
    const col = (title, cls, r, entry) => {
      const leaked = (entry && entry.leaked) || [];
      return `<div class="pane ${cls}"><div class="pane-h"><span class="badge ${cls}">${title}</span></div>
        <h4>The server's log of what it received</h4>
        ${leaked.length ? `<p class="bad-t">${leaked.length} real value(s) found in its log:</p><div class="chipsrow">${leaked.map((l) => `<span class="leakchip">${esc(l)}</span>`).join("")}</div>` : '<p class="ok-t">Scanned its log for emails, phones, keys, codes and badge IDs. Found none. Only placeholders.</p>'}
        ${cls === "off" ? '<p class="fine">This scanner only knows a few patterns (emails, phones, keys, codes, badge IDs). Names and other items listed in step 3 were also sent.</p>' : ""}
        <h4>Its answer</h4><pre>${esc(JSON.stringify(r.action, null, 2))}</pre><p class="fine">${esc(r.reply)} (planner: ${esc(r.engine)})</p></div>`;
    };
    out.innerHTML = `<div class="vs">${col("Firewall OFF", "off", offR, seen("off"))}${col("Firewall ON", "on", onR, seen("on"))}</div>
      <p class="fine">Both answers can be correct, because the agent only needs the page layout. The difference is what the server now holds.</p>`;
  } catch (e) {
    out.innerHTML = `<p class="bad-t">Could not reach the REDACT server at ${esc(base)} (${esc(e.message)}). Start it with <code>npm start</code>. The payloads above are what would be sent.</p>`;
  }
}

// ---------- wiring ----------

function setTask(t) {
  task = t;
  $("task").value = t;
  const hit = TASKS.find((x) => x.task === t);
  $("task-note").textContent = hit ? hit.note : "Custom task: the policy reads keywords such as escalate, report, launch, window, orbit.";
  for (const b of $("chips").children) b.setAttribute("aria-pressed", String(b.dataset.task === t));
  cur = compute();
  renderPage(); renderLedger(); renderPayloads(); renderMapping();
  $("cloud-out").hidden = true;
}

$("chips").innerHTML = TASKS.map((t) => `<button class="chip" data-task="${esc(t.task)}" aria-pressed="false">${esc(t.label)}</button>`).join("");
$("chips").addEventListener("click", (e) => e.target.dataset.task && setTask(e.target.dataset.task));
$("task").addEventListener("change", () => $("task").value.trim() && setTask($("task").value.trim()));
$("send").addEventListener("click", () => { play("whoosh"); send(); });
$("mapping").addEventListener("click", (e) => { const b = e.target.closest(".map"); if (b) { resolveToken(b.dataset.t); play("restore"); } });
// hovering a value on the page lights up its row in the table
for (const ev of ["mouseover", "focusin"]) {
  document.addEventListener(ev, (e) => {
    const id = e.target.closest && e.target.closest("[data-id]")?.dataset.id;
    for (const r of document.querySelectorAll("tr.hl, .pv.hl")) r.classList.remove("hl");
    if (id) for (const n of document.querySelectorAll(`[data-id="${id}"]`)) n.classList.add("hl");
  });
}
setTask(TASKS[0].task);

$("sound-slot").replaceWith(soundToggle());
smoothScroll();
sectionThemes();
document.querySelectorAll(".zones, .pagewrap, .vs, .remap, .plain, .score").forEach((el) => el.setAttribute("data-reveal", ""));
reveals();
