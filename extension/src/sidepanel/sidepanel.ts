// side panel UI: a bounded chatbot over the on-device pipeline.
// the user sends a request; the firewall redacts (or, when off, leaks) and asks
// to proceed; the reply + live metrics + "what the cloud saw" are shown here.

import type { AgentAction, ExtMessage, RunMetrics, SanitizedContext, StepHistory } from "../types";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const taskEl = $("task") as HTMLTextAreaElement;
const runBtn = $("run") as HTMLButtonElement;
const statusEl = $("status");
const chatEl = $("chat");
const resultEl = $("result");
const serverEl = $("server") as HTMLInputElement;
const connEl = $("conn");
const connText = $("conn-t");
const fwToggle = $("fw-toggle") as HTMLButtonElement;
const fwTxt = $("fw-txt");
const cloudLog = $("cloud-log");
const cloudClear = $("cloud-clear") as HTMLButtonElement;
const metricsEmpty = $("metrics-empty");
const mx = $("mx");
const mxToggle = $("mx-toggle") as HTMLButtonElement;
const mxClose = $("mx-close") as HTMLButtonElement;
const mxAlert = $("mx-alert");

const DEFAULT_SERVER = "http://127.0.0.1:8000";
let firewallEnabled = true;

/** escape user/model text before putting it in innerHTML */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function serverUrl(): string {
  return (serverEl.value.trim() || DEFAULT_SERVER).replace(/\/$/, "");
}

// ---------- connection + server config ----------

/** ping the reasoning server's /health and reflect it in the header dot */
async function checkConn(url: string) {
  connEl.classList.remove("on", "off");
  connText.textContent = "checking";
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(`${url.replace(/\/$/, "")}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    const body = await res.json();
    connEl.classList.add("on");
    connText.textContent = body?.nim_configured && !body?.nim_last_error ? "NIM ready" : "offline planner";
  } catch {
    connEl.classList.add("off");
    connText.textContent = "no server";
  }
}

chrome.storage.local.get(["serverUrl", "firewallEnabled"]).then(({ serverUrl: s, firewallEnabled: fw }) => {
  serverEl.value = s || DEFAULT_SERVER;
  firewallEnabled = fw !== false; // default on
  reflectFirewall();
  checkConn(serverEl.value);
  refreshCloud();
});
serverEl.addEventListener("change", () => {
  chrome.storage.local.set({ serverUrl: serverEl.value.trim() });
  checkConn(serverUrl());
  refreshCloud();
});

// ---------- firewall toggle ----------

function reflectFirewall() {
  fwToggle.classList.toggle("on", firewallEnabled);
  fwToggle.classList.toggle("off", !firewallEnabled);
  fwToggle.setAttribute("aria-checked", String(firewallEnabled));
  fwTxt.textContent = firewallEnabled ? "Firewall on" : "Firewall off";
}

// ---------- metrics drawer ----------

// open/close the metrics drawer. highlights on the page are gated on this: they
// show only while the panel is open, and clear when it closes.
function setMetrics(open: boolean) {
  mx.hidden = !open;
  if (open) mxAlert.hidden = true; // acknowledged
  chrome.runtime.sendMessage({ type: "METRICS_VIEW", open } as ExtMessage);
}
mxToggle.addEventListener("click", () => setMetrics(mx.hidden));
mxClose.addEventListener("click", () => setMetrics(false));
fwToggle.addEventListener("click", () => {
  firewallEnabled = !firewallEnabled;
  chrome.storage.local.set({ firewallEnabled });
  reflectFirewall();
});

// ---------- presets ----------

for (const chip of Array.from(document.querySelectorAll<HTMLButtonElement>(".chip"))) {
  chip.addEventListener("click", () => {
    taskEl.value = chip.dataset.task || "";
    taskEl.focus();
  });
}

// ---------- chat helpers ----------

function scrollChat() {
  chatEl.scrollTop = chatEl.scrollHeight;
}

function addMsg(role: "user" | "bot" | "note", html: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;
  wrap.innerHTML = `<div class="bubble">${html}</div>`;
  chatEl.appendChild(wrap);
  scrollChat();
  return wrap;
}

function setStatus(msg: string, isErr = false) {
  statusEl.hidden = !msg;
  statusEl.classList.toggle("err", isErr);
  statusEl.innerHTML = msg ? `<span class="pulse"></span><span>${esc(msg)}</span>` : "";
}

function setBusy(busy: boolean) {
  runBtn.disabled = busy;
  runBtn.classList.toggle("busy", busy);
}

// ---------- metrics render ----------

function setSanitized(sanitized: SanitizedContext) {
  $("sanitized").textContent = JSON.stringify(sanitized, null, 2);
}

function renderMetrics(metrics: RunMetrics) {
  metricsEmpty.hidden = true;
  resultEl.hidden = false;

  const leaked = metrics.sensitiveTransmitted;
  const verdict = $("verdict");
  $("leakn").textContent = String(leaked);
  verdict.classList.toggle("bad", leaked > 0);
  $("verdict-t").textContent = leaked > 0 ? "Data leaked to cloud" : "No data leaked";
  $("verdict-ic").innerHTML =
    leaked > 0
      ? '<path d="M12 2 4 5v6c0 5 3.5 8 8 11 4.5-3 8-6 8-11V5l-8-3Z"/><path d="M12 8v4"/><path d="M12 16h.01"/>'
      : '<path d="M12 2 4 5v6c0 5 3.5 8 8 11 4.5-3 8-6 8-11V5l-8-3Z"/><path d="m9 11.5 2 2 4-4"/>';

  $("m-pii").textContent = String(metrics.piiDetected);
  $("m-red").textContent = String(metrics.redactedCount);
  $("m-allow").textContent = String(metrics.allowedCount);
  $("m-dom").textContent = String(metrics.domCount);
  $("m-ocr").textContent = String(metrics.ocrCount);
  $("m-vis").textContent = String(metrics.visionCount);
  $("m-backend").textContent = metrics.visionBackend;
  if (metrics.visionBackend === "none" && metrics.visionError) {
    $("m-backend").title = metrics.visionError;
    $("m-backend").textContent = "none — see console";
  }
  $("m-e2e").textContent = `${metrics.endToEndMs.toFixed(0)} ms`;

  const note = $("vision-note");
  if (metrics.visionBackend === "none" && (metrics.opaqueCount ?? 0) === 0) {
    note.hidden = false;
    note.textContent = "No images on this page — vision skipped for speed. Text PII handled by the DOM + regex engine.";
  } else if (metrics.visionBackend === "none") {
    note.hidden = false;
    note.textContent = `Vision offline${metrics.visionError ? `: ${metrics.visionError.slice(0, 120)}` : ""}. Badge/image PII uses fail-safe IMAGE_PII redaction until the ONNX model loads. Opaque regions: ${metrics.opaqueCount ?? 0}, OCR hits: ${metrics.ocrCount}.`;
  } else {
    note.hidden = false;
    note.textContent = `Vision: ${metrics.visionBackend} · boxes ${metrics.visionCount} · OCR ${metrics.ocrCount}/${metrics.opaqueCount ?? 0} opaque`;
  }

  const timings = $("timings");
  timings.innerHTML = "";
  for (const [k, v] of Object.entries(metrics.timings)) {
    const pill = document.createElement("span");
    pill.className = "tpill";
    pill.innerHTML = `${k} <b>${v.toFixed(0)}ms</b>`;
    timings.appendChild(pill);
  }
}

function setAction(action: AgentAction) {
  $("action").textContent = JSON.stringify(action, null, 2);
}

// ---------- what the cloud saw ----------

async function refreshCloud() {
  try {
    const res = await fetch(`${serverUrl()}/cloud/received`);
    const data = await res.json();
    const entries: Array<{ mode: string; task: string; body: { elements: unknown[] }; leaked: string[] }> = data.entries || [];
    if (!entries.length) {
      cloudLog.innerHTML = '<div class="cloud-empty">Nothing sent yet.</div>';
      return;
    }
    cloudLog.innerHTML = entries
      .map((e) => {
        const leaked = e.leaked || [];
        const chips = leaked.map((l) => `<span class="leakchip">${esc(l)}</span>`).join("");
        const detail = leaked.length
          ? `<div class="leaks">${chips}</div>`
          : `<div class="clean">only placeholders — no real PII</div>`;
        return `<div class="centry ${leaked.length ? "leak" : ""}">
          <div class="centry-h">
            <span class="cbadge ${e.mode === "off" ? "off" : "on"}">firewall ${esc(e.mode)}</span>
            <span class="centry-task">${esc(e.task)}</span>
          </div>
          <div class="centry-line">${e.body?.elements?.length ?? 0} elements received${leaked.length ? ` · ${leaked.length} real value(s) exposed` : ""}</div>
          ${detail}
        </div>`;
      })
      .join("");
  } catch {
    cloudLog.innerHTML = '<div class="cloud-empty">Server unreachable.</div>';
  }
}

cloudClear.addEventListener("click", async () => {
  try {
    await fetch(`${serverUrl()}/cloud/clear`, { method: "POST" });
  } catch {
    /* ignore */
  }
  refreshCloud();
});

// ---------- agent loop ----------

const MAX_STEPS = 24;
let currentTask = "";

/** friendly page name from a url */
function pageName(url: string): string {
  if (/personnel/.test(url)) return "Personnel";
  if (/reports/.test(url)) return "Reports";
  if (/queue/.test(url)) return "Anomalies";
  return "Overview";
}

interface Working {
  root: HTMLElement;
  steps: HTMLElement;
  title: HTMLElement;
  count: HTMLElement;
  last: HTMLElement | null;
}

/** a live "working" bubble with a typing header and a checkable step list */
function addWorking(): Working {
  const wrap = document.createElement("div");
  wrap.className = "msg bot";
  wrap.innerHTML = `<div class="work">
    <div class="work-h"><span class="work-spin"></span><span class="work-title">Working on it</span><span class="dots"><i></i><i></i><i></i></span><span class="work-count" hidden></span></div>
    <div class="work-steps"></div>
  </div>`;
  chatEl.appendChild(wrap);
  scrollChat();
  return {
    root: wrap,
    steps: wrap.querySelector(".work-steps") as HTMLElement,
    title: wrap.querySelector(".work-title") as HTMLElement,
    count: wrap.querySelector(".work-count") as HTMLElement,
    last: null,
  };
}

/** show the running "protected/exposed N across M pages" chip */
function updateCount(w: Working, total: number, pages: number, off: boolean) {
  if (total <= 0) return;
  w.count.hidden = false;
  w.count.classList.toggle("bad", off);
  w.count.textContent = `${off ? "exposed" : "protected"} ${total} · ${pages} page${pages === 1 ? "" : "s"}`;
}

function addStep(w: Working, text: string) {
  if (w.last) w.last.classList.add("done"); // tick the previous step
  const line = document.createElement("div");
  line.className = "wstep active";
  line.innerHTML = `<span class="wtick"></span><span class="wtext">${esc(text)}</span>`;
  w.steps.appendChild(line);
  w.last = line;
  scrollChat();
}

function finishWorking(w: Working, label: string, ok = true) {
  if (w.last) w.last.classList.add("done");
  (w.root.querySelector(".work") as HTMLElement).classList.add(ok ? "complete" : "failed");
  w.title.textContent = label;
}

/** post one completion summary bubble (fixes repetitive per-step replies) */
function postSummary(summary: string, pageCount: number, redacted: number, leaked: number, steps: number) {
  const privacy = firewallEnabled
    ? `Privacy: ${redacted} sensitive value(s) redacted across ${pageCount} page(s) · 0 leaked.`
    : `Firewall was OFF: ${leaked} real value(s) exposed to the cloud across ${pageCount} page(s).`;
  const head = summary || `Finished across ${pageCount} page(s) in ${steps} step(s).`;
  addMsg("bot", `<b>${esc(head)}</b><br><span class="sub ${firewallEnabled ? "" : "warn"}">${esc(privacy)}</span>`);
}

/** send one finished-run record (counts and timings only) to the dashboard store */
function reportRun(run: Record<string, unknown>) {
  fetch(`${serverUrl()}/analytics/run`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(run),
  }).catch(() => {});
}

/** run the multi-step loop until the server says done or the step cap is hit */
async function runLoop(firstRunId: string) {
  setBusy(true);
  const w = addWorking();
  const history: StepHistory[] = [];
  let step = 1;
  let lastSummary = "";
  // per-page counts so multiple steps on one page don't double-count
  const pageRedacted = new Map<string, number>();
  const pageLeaked = new Map<string, number>();
  const pagePii = new Map<string, number>();
  let allowed = 0;
  let e2e = 0;
  let backend = "none";
  let finished = false;
  let showedPlan = false;

  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

  try {
    while (step <= MAX_STEPS) {
      const res: ExtMessage =
        step === 1
          ? await chrome.runtime.sendMessage({ type: "SEND_APPROVED", runId: firstRunId } as ExtMessage)
          : await chrome.runtime.sendMessage({ type: "AGENT_STEP", task: currentTask, firewallEnabled, history, step } as ExtMessage);

      if (res.type === "RUN_ERROR") {
        finishWorking(w, "Stopped", false);
        addMsg("bot", `Sorry — ${esc(res.error)}`);
        return;
      }
      if (res.type !== "STEP_RESULT") {
        finishWorking(w, "Stopped", false);
        return;
      }

      const page = pageName(res.url);
      pageRedacted.set(page, res.metrics.redactedCount);
      pageLeaked.set(page, res.leaked);
      pagePii.set(page, res.metrics.piiDetected);
      allowed += res.metrics.allowedCount;
      e2e += res.metrics.endToEndMs;
      if (res.metrics.visionBackend !== "none") backend = res.metrics.visionBackend;
      if (!showedPlan && res.plan && res.plan.length > 1) {
        showedPlan = true;
        addMsg("note", `Plan: ${res.plan.map((p, i) => `${i + 1}. ${esc(p)}`).join(" &nbsp;·&nbsp; ")}`);
      }
      if (res.summary) lastSummary = res.summary;

      renderMetrics(res.metrics);
      setAction(res.action);
      // headline number = cumulative sensitive values found across visited pages
      const totalRedacted = sum(pageRedacted);
      const totalLeaked = sum(pageLeaked);
      $("m-red").textContent = String(totalRedacted);
      updateCount(w, firewallEnabled ? totalRedacted : totalLeaked, pageRedacted.size, !firewallEnabled);

      addStep(w, res.reply || `${res.action.type} action`);
      if (res.metrics.injections) addStep(w, `Read shield: ${res.metrics.injections} hidden or injected instruction${res.metrics.injections > 1 ? "s" : ""} on this page kept from the AI`);
      if (res.blocked) addStep(w, `Blocked: ${res.blocked}`);
      if (res.leaked > 0 && mx.hidden) mxAlert.hidden = false;

      history.push({ url: res.url, action: res.action.type, reason: res.blocked ? `refused by user policy (${res.blocked})` : res.action.reason });
      refreshCloud();

      if (res.done) {
        finished = true;
        break;
      }
      if (res.navigated) addStep(w, `Navigated to ${page} — scanning for sensitive data`);
      step++;
    }
    finishWorking(w, finished ? "Done" : "Stopped at step limit", finished);
    postSummary(lastSummary, pageRedacted.size, sum(pageRedacted), sum(pageLeaked), history.length);
    reportRun({
      task: currentTask,
      mode: firewallEnabled ? "on" : "off",
      steps: history.length,
      done: finished,
      e2e_ms: e2e,
      pii_detected: sum(pagePii),
      redacted: sum(pageRedacted),
      allowed,
      leaked: sum(pageLeaked),
      backend,
    });
  } finally {
    setBusy(false);
  }
}

// ---------- gate / warning cards ----------

/** wire a card's Proceed/Cancel buttons */
function wireCard(card: HTMLElement, runId: string) {
  const review = card.querySelector(".review") as HTMLElement;
  card.querySelector('[data-act="go"]')!.addEventListener("click", () => {
    review.classList.add("done");
    runLoop(runId);
  });
  card.querySelector('[data-act="cancel"]')!.addEventListener("click", () => {
    review.classList.add("done");
    addMsg("note", "Cancelled — nothing was sent.");
  });
}

/** firewall-on gate: shows what was redacted, waits for approval */
function askGate(runId: string, redacted: number) {
  const card = document.createElement("div");
  card.className = "msg bot";
  card.innerHTML = `<div class="review">
    <div class="review-t">Redacted ${redacted} sensitive value${redacted === 1 ? "" : "s"} on this page</div>
    <div class="review-s">Only placeholders will be sent. I'll scan and protect each new page as I move through the task, and the count will grow. Proceed?</div>
    <div class="review-b">
      <button class="btn-primary" data-act="go">Proceed to send</button>
      <button class="btn-ghost" data-act="cancel">Cancel</button>
    </div>
  </div>`;
  chatEl.appendChild(card);
  scrollChat();
  wireCard(card, runId);
}

/** firewall-off risk warning: must confirm before any real PII is sent */
function askWarn(runId: string) {
  const card = document.createElement("div");
  card.className = "msg bot";
  card.innerHTML = `<div class="review warn">
    <div class="review-t">Firewall is OFF — data exposure risk</div>
    <div class="review-s">Real PII (names, emails, OTP <code>482913</code>, the access key and badge text) will be sent to the cloud unprotected on every step of this task.</div>
    <div class="review-b">
      <button class="btn-danger" data-act="go">Send anyway</button>
      <button class="btn-ghost" data-act="cancel">Cancel</button>
    </div>
  </div>`;
  chatEl.appendChild(card);
  scrollChat();
  wireCard(card, runId);
}

// ---------- send ----------

/** perceive + redact page 1, then gate (on) or warn (off) before the loop */
async function onSend() {
  const task = taskEl.value.trim();
  if (!task) {
    setStatus("type a request first", true);
    return;
  }
  currentTask = task;
  addMsg("user", esc(task));
  taskEl.value = "";
  taskEl.style.height = "auto";
  setBusy(true);
  setStatus("perceiving page, redacting\u2026");

  try {
    const prep: ExtMessage = await chrome.runtime.sendMessage({
      type: "PREPARE_TASK",
      task,
      firewallEnabled,
    } as ExtMessage);
    setStatus("");

    if (prep.type === "RUN_ERROR") {
      addMsg("bot", `Sorry — ${esc(prep.error)}`);
      return;
    }
    if (prep.type !== "PREPARE_RESULT") return;

    renderMetrics(prep.metrics);
    setSanitized(prep.sanitizedPreview);

    if (prep.mode === "on") askGate(prep.runId, prep.metrics.redactedCount);
    else askWarn(prep.runId);
  } catch (e) {
    setStatus("");
    addMsg("bot", `Sorry — ${esc((e as Error).message)}`);
  } finally {
    setBusy(false);
  }
}

runBtn.addEventListener("click", onSend);

// enter to send, shift+enter for newline; auto-grow the textarea
taskEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    onSend();
  }
});
taskEl.addEventListener("input", () => {
  taskEl.style.height = "auto";
  taskEl.style.height = `${Math.min(taskEl.scrollHeight, 120)}px`;
});
