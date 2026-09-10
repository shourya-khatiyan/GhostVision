// popup UI: collects the task, triggers a run, and renders the live metrics
// dashboard so judges can see exactly what was redacted and what was sent.

import type { ExtMessage, RunMetrics, SanitizedContext, AgentAction } from "../types";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const taskEl = $("task") as HTMLTextAreaElement;
const runBtn = $("run") as HTMLButtonElement;
const statusEl = $("status");
const resultEl = $("result");
const serverEl = $("server") as HTMLInputElement;

/** load the saved server url into the footer input */
chrome.storage.local.get("serverUrl").then(({ serverUrl }) => {
  serverEl.value = serverUrl || "http://127.0.0.1:8000";
});
serverEl.addEventListener("change", () => {
  chrome.storage.local.set({ serverUrl: serverEl.value.trim() });
});

for (const chip of Array.from(document.querySelectorAll<HTMLButtonElement>(".chip"))) {
  chip.addEventListener("click", () => {
    taskEl.value = chip.dataset.task || "";
  });
}

function setStatus(msg: string, isErr = false) {
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
  statusEl.classList.toggle("err", isErr);
}

function render(metrics: RunMetrics, action: AgentAction, sanitized: SanitizedContext) {
  resultEl.hidden = false;

  const leak = $("leak");
  $("leakn").textContent = String(metrics.sensitiveTransmitted);
  leak.classList.toggle("bad", metrics.sensitiveTransmitted > 0);

  $("m-pii").textContent = String(metrics.piiDetected);
  $("m-red").textContent = String(metrics.redactedCount);
  $("m-allow").textContent = String(metrics.allowedCount);
  $("m-dom").textContent = String(metrics.domCount);
  $("m-ocr").textContent = String(metrics.ocrCount);
  $("m-vis").textContent = String(metrics.visionCount);
  $("m-backend").textContent = metrics.visionBackend;
  $("m-e2e").textContent = `${metrics.endToEndMs.toFixed(0)} ms`;

  const timings = $("timings");
  timings.innerHTML = "";
  for (const [k, v] of Object.entries(metrics.timings)) {
    const pill = document.createElement("span");
    pill.className = "tpill";
    pill.textContent = `${k}: ${v.toFixed(0)}ms`;
    timings.appendChild(pill);
  }

  $("action").textContent = JSON.stringify(action, null, 2);
  $("sanitized").textContent = JSON.stringify(sanitized, null, 2);
}

runBtn.addEventListener("click", async () => {
  const task = taskEl.value.trim();
  if (!task) {
    setStatus("enter a task first", true);
    return;
  }
  runBtn.disabled = true;
  setStatus("perceiving page, redacting, reasoning...");
  try {
    const res: ExtMessage = await chrome.runtime.sendMessage({ type: "RUN_TASK", task } as ExtMessage);
    if (res.type === "RUN_ERROR") {
      setStatus(`error: ${res.error}`, true);
    } else if (res.type === "RUN_RESULT") {
      setStatus("");
      render(res.metrics, res.action, res.sanitizedPreview);
    }
  } catch (e) {
    setStatus(`error: ${(e as Error).message}`, true);
  } finally {
    runBtn.disabled = false;
  }
});
