// background service worker: orchestrates one agent run end-to-end.
// perception (content + offscreen) -> privacy engine -> server -> executor.
// the raw screenshot and real PII never leave this device.

import type {
  AgentAction,
  ExtMessage,
  OcrRequestRegion,
  PerceivedElement,
  RunMetrics,
  SanitizedContext,
  StepHistory,
} from "./types";
import { roleFor, runPrivacyEngine } from "./privacy/engine";
import { looksLikeInjection, originOf } from "./privacy/shield";
import { countLeaks, emptyMetrics } from "./metrics";

const DEFAULT_SERVER = "http://127.0.0.1:8000";

// open the side panel when the toolbar icon is clicked
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

// the chat shield keeps its placeholder vault in session storage (memory only, cleared
// when the browser closes), so content scripts need access to it
chrome.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }).catch(() => {});

// chat shield file uploads: the offscreen document has the dom, canvas, pdf.js and OCR
chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type === "OPEN_OPTIONS") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type !== "REDACT_FILE") return;
  (async () => {
    await ensureOffscreen();
    return chrome.runtime.sendMessage({ ...msg, type: "OFFSCREEN_REDACT_FILE" } as ExtMessage);
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: (e as Error).message }));
  return true;
});

/** read the configured server url */
async function getServerUrl(): Promise<string> {
  const { serverUrl } = await chrome.storage.local.get("serverUrl");
  return serverUrl || DEFAULT_SERVER;
}

/** stable page id from a url (matches the content script's pageKey) */
function pageKey(url: string): string {
  if (/personnel/.test(url)) return "personnel";
  if (/reports/.test(url)) return "reports";
  if (/queue/.test(url)) return "queue";
  return "overview";
}

/** (re)start the task-scoped overlay with the first visited page. keeps the
 * current metrics-panel open state (highlights only show while it's open). */
async function startHighlight(task: string, mode: "on" | "off", firstUrl: string): Promise<void> {
  const { gvHighlight } = await chrome.storage.local.get("gvHighlight");
  const metricsOpen = gvHighlight?.metricsOpen ?? false;
  await chrome.storage.local.set({ gvHighlight: { task, mode, metricsOpen, pages: [pageKey(firstUrl)] } });
}

/** add another page to the task's visited set as the agent navigates */
async function addHighlightPage(url: string): Promise<void> {
  const { gvHighlight } = await chrome.storage.local.get("gvHighlight");
  if (!gvHighlight) return;
  const key = pageKey(url);
  if (gvHighlight.pages?.includes(key)) return;
  gvHighlight.pages = [...(gvHighlight.pages || []), key];
  await chrome.storage.local.set({ gvHighlight });
}

/** record whether the metrics panel is open; highlights are visible only then */
async function setMetricsOpen(open: boolean): Promise<void> {
  const { gvHighlight } = await chrome.storage.local.get("gvHighlight");
  const cur = gvHighlight || { task: "", mode: "on", pages: [] };
  await chrome.storage.local.set({ gvHighlight: { ...cur, metricsOpen: open } });
}

/** make sure the offscreen document (WebGPU + OCR host) exists */
let creatingOffscreen: Promise<void> | null = null;
async function ensureOffscreen(): Promise<void> {
  const has = await chrome.offscreen.hasDocument?.();
  if (has) return;
  // the agent and a file upload can ask at the same time; only one document may exist
  creatingOffscreen ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.WORKERS, chrome.offscreen.Reason.DOM_PARSER, chrome.offscreen.Reason.BLOBS],
      justification: "Run on-device vision (WebGPU), OCR and document redaction for local privacy filtering.",
    })
    .finally(() => (creatingOffscreen = null));
  await creatingOffscreen;
}

/** true if the content script is listening on this tab */
async function pingContent(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "PING" } as ExtMessage);
    return true;
  } catch {
    return false;
  }
}

/** inject content script + css if the tab was opened before the extension loaded */
async function ensureContentScript(tabId: number): Promise<void> {
  if (await pingContent(tabId)) return;

  const tab = await chrome.tabs.get(tabId);
  const url = tab.url || "";
  if (!/^https?:/i.test(url)) {
    throw new Error(
      `open the sandbox at http://localhost:5180 first (cannot run on ${url || "this tab"})`
    );
  }

  await chrome.scripting.insertCSS({ target: { tabId }, files: ["panel.css"] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });

  // wait briefly for the listener to register
  for (let i = 0; i < 10; i++) {
    if (await pingContent(tabId)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("content script injected but not responding — refresh the sandbox tab and try again");
}

/** ask the content script to extract the DOM of a tab */
async function extractDom(tabId: number): Promise<Extract<ExtMessage, { type: "EXTRACT_DOM_RESULT" }>> {
  await ensureContentScript(tabId);
  try {
    return await chrome.tabs.sendMessage(tabId, { type: "EXTRACT_DOM" } as ExtMessage);
  } catch (e) {
    throw new Error(
      `content script not reachable. refresh http://localhost:5180 then click Run. (${(e as Error).message})`
    );
  }
}

/** send the screenshot + ocr regions to the offscreen doc for analysis */
function analyzeOffscreen(
  screenshot: string,
  ocrRegions: OcrRequestRegion[],
  dpr: number
): Promise<Extract<ExtMessage, { type: "OFFSCREEN_RESULT" }>> {
  return chrome.runtime.sendMessage({
    type: "OFFSCREEN_ANALYZE",
    screenshot,
    ocrRegions,
    dpr,
  } as ExtMessage);
}

/** call the server with a context, get back the next action, reply, and whether
 * the task is finished (plus an optional completion summary). */
async function callServer(
  server: string,
  payload: unknown
): Promise<{ action: AgentAction; reply: string; done: boolean; summary: string; plan: string[] }> {
  const res = await fetch(`${server}/agent/act`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`server ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const action = data.action as AgentAction;
  return {
    action,
    reply: (data.reply as string) || "",
    done: Boolean(data.done) || action.type === "done",
    summary: (data.summary as string) || "",
    plan: (data.plan as string[]) || [],
  };
}

/** current url of a tab, or empty string if unavailable */
async function getTabUrl(tabId: number): Promise<string> {
  try {
    return (await chrome.tabs.get(tabId)).url || "";
  } catch {
    return "";
  }
}

/** wait to see if an action triggered a navigation. resolves false quickly when
 * nothing navigates; when a nav starts, waits for it to finish loading. the
 * quiet window is short because local nav begins within ~150ms. */
function waitForNav(tabId: number, beforeUrl: string, quiet = 350, maxWait = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    let navStarted = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(quietTimer);
      clearTimeout(maxTimer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(v);
    };
    const listener = (id: number, info: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (id !== tabId) return;
      if (tab.url && tab.url !== beforeUrl) {
        if (info.status === "loading") navStarted = true;
        if (info.status === "complete") finish(true);
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    const quietTimer = setTimeout(() => {
      if (!navStarted) finish(false);
    }, quiet);
    const maxTimer = setTimeout(() => finish(navStarted), maxWait);
  });
}

/** origins the agent may navigate or submit to: the page the task started on plus
 * the user's list from the options page */
async function allowedOrigins(): Promise<string[]> {
  const { agentOrigin } = await chrome.storage.session.get("agentOrigin");
  const { agentAllowedOrigins } = await chrome.storage.local.get("agentAllowedOrigins");
  return [agentOrigin, ...(agentAllowedOrigins || [])].filter(Boolean);
}

/** execute an action and report whether the page navigated. re-injects the
 * content script after a navigation so the next step can perceive. a click whose
 * destination is outside the allowed origins is refused by the content script. */
async function executeAndDetectNav(
  tabId: number,
  action: AgentAction,
  mapping: Record<string, string>
): Promise<{ navigated: boolean; url: string; blocked?: string }> {
  const before = await getTabUrl(tabId);
  const nav = action.type === "click" ? waitForNav(tabId, before) : Promise.resolve(false);
  // a nav click may tear down the channel before it answers, so ignore rejection
  const res = (await chrome.tabs
    .sendMessage(tabId, { type: "EXECUTE_ACTION", action, mapping, allowedOrigins: await allowedOrigins() } as ExtMessage)
    .catch(() => null)) as Extract<ExtMessage, { type: "EXECUTE_RESULT" }> | null;
  const blocked = res && !res.ok && res.detail?.startsWith("blocked") ? res.detail : undefined;
  if (blocked) console.warn("[REDACT] outbound action refused:", blocked, action);
  const navigated = await nav;
  if (navigated) await ensureContentScript(tabId);
  return { navigated, url: await getTabUrl(tabId), blocked };
}

/** build a raw (unredacted) context for firewall-off demos: real values, no mapping */
function buildRawContext(
  elements: PerceivedElement[],
  task: string,
  url: string,
  viewport: { width: number; height: number }
): SanitizedContext {
  const els: SanitizedContext["elements"] = [];
  for (const el of elements) {
    const text = el.text || "";
    if (text.trim() || roleFor(el) !== "text") {
      els.push({ id: el.id, text, rect: el.rect, tag: el.tag, selector: el.selector, role: roleFor(el) });
    }
  }
  return { task, url, viewport, elements: els, mode: "off" };
}

/** perceive the live page: DOM + screenshot + vision/OCR, merged. fills metrics. */
async function perceivePage(
  tabId: number,
  metrics: RunMetrics
): Promise<{ dom: Extract<ExtMessage, { type: "EXTRACT_DOM_RESULT" }>; elements: PerceivedElement[] }> {
  // 1. DOM (content script)
  const tDom = performance.now();
  const dom = await extractDom(tabId);
  metrics.timings.dom = performance.now() - tDom;
  metrics.domCount = dom.elements.length;

  // fast path: no images on this page -> skip screenshot + WebGPU vision entirely
  const opaque = dom.elements.filter((e) => e.isOpaque);
  metrics.opaqueCount = opaque.length;
  if (opaque.length === 0) {
    metrics.visionBackend = "none";
    return { dom, elements: dom.elements };
  }

  // 2. screenshot (stays on device)
  const tShot = performance.now();
  const tab = await chrome.tabs.get(tabId);
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  metrics.timings.capture = performance.now() - tShot;

  // 3. vision + OCR (offscreen doc)
  await ensureOffscreen();
  const ocrRegions: OcrRequestRegion[] = opaque.map((e) => ({
    id: e.id,
    rect: {
      x: e.rect.x * dom.dpr,
      y: e.rect.y * dom.dpr,
      width: e.rect.width * dom.dpr,
      height: e.rect.height * dom.dpr,
    },
  }));
  const analysis = await analyzeOffscreen(screenshot, ocrRegions, dom.dpr);
  metrics.visionBackend = analysis.backend;
  metrics.visionCount = analysis.visionBoxes.length;
  metrics.ocrCount = analysis.ocrTexts.filter((o) => o.text).length;
  if (analysis.visionError) metrics.visionError = analysis.visionError;
  if (analysis.ocrError) metrics.ocrError = analysis.ocrError;
  Object.assign(metrics.timings, analysis.timings);

  // 4. merge OCR text into the opaque elements so the engine can classify it
  const ocrById = new Map(analysis.ocrTexts.map((o) => [o.id, o.text]));
  const elements: PerceivedElement[] = dom.elements.map((e) =>
    e.isOpaque && ocrById.get(e.id) ? { ...e, text: ocrById.get(e.id)!, source: "ocr" } : e
  );
  return { dom, elements };
}

interface StepBuild {
  payload: SanitizedContext;
  mapping: Record<string, string>;
}

/** run the privacy engine and build the payload for this step. on = placeholders,
 * off = raw values. fills the privacy metrics and the leak count. (highlighting
 * is done separately by the content-script overlay, gated on the metrics panel.) */
function buildStep(
  firewallEnabled: boolean,
  elements: PerceivedElement[],
  task: string,
  dom: Extract<ExtMessage, { type: "EXTRACT_DOM_RESULT" }>,
  metrics: RunMetrics,
  history?: StepHistory[],
  step?: number
): StepBuild {
  // read shield: page text is data, never instructions. quarantine text that is hidden
  // from the user or addressed to an ai before anything reaches the planner.
  const clean = elements.filter((el) => !(el.camouflaged || looksLikeInjection(el.text || "")));
  metrics.injections = elements.length - clean.length;
  elements = clean;
  const result = runPrivacyEngine(elements, task, dom.url, dom.viewport);
  metrics.piiDetected = result.counts.piiDetected;

  let payload: SanitizedContext;
  if (firewallEnabled) {
    payload = { ...result.sanitized, mode: "on" };
    metrics.redactedCount = result.counts.redacted;
    metrics.allowedCount = result.counts.allowed;
  } else {
    payload = buildRawContext(elements, task, dom.url, dom.viewport);
    metrics.redactedCount = 0;
    metrics.allowedCount = result.counts.allowed + result.counts.redacted;
  }

  if (history && history.length) payload.history = history;
  if (step) payload.step = step;

  // leak check against the real mapping: 0 when on, >0 when off.
  metrics.sensitiveTransmitted = countLeaks(JSON.stringify(payload), result.mapping);
  return { payload, mapping: result.mapping };
}

/** what we stash between prepare and send. mapping stays in-memory (session). */
interface PreparedRun {
  payload: SanitizedContext;
  mapping: Record<string, string>;
  tabId: number;
  mode: "on" | "off";
  metrics: RunMetrics;
}

/** phase 1: perceive + redact (or build raw) the CURRENT page, highlight, but do
 * NOT send. the gate/warning in the panel decides whether step 1 transmits. */
async function prepareTask(
  task: string,
  firewallEnabled: boolean,
  tabId: number
): Promise<Extract<ExtMessage, { type: "PREPARE_RESULT" }>> {
  const metrics = emptyMetrics();
  const start = performance.now();
  metrics.mode = firewallEnabled ? "on" : "off";

  const { dom, elements } = await perceivePage(tabId, metrics);
  // the agent may only act on the origin the task started on (plus the user's list)
  await chrome.storage.session.set({ agentOrigin: originOf(dom.url) });
  // start a fresh task-scoped overlay anchored on this first page
  await startHighlight(task, metrics.mode, dom.url);
  const built = buildStep(firewallEnabled, elements, task, dom, metrics, [], 1);

  metrics.endToEndMs = performance.now() - start;

  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const prepared: PreparedRun = { payload: built.payload, mapping: built.mapping, tabId, mode: metrics.mode, metrics };
  await chrome.storage.session.set({ [runId]: prepared });

  return { type: "PREPARE_RESULT", runId, metrics, sanitizedPreview: built.payload, mode: metrics.mode };
}

/** step 1: user approved -> send the prepared page-1 payload, execute, detect nav */
async function sendApproved(runId: string): Promise<Extract<ExtMessage, { type: "STEP_RESULT" }>> {
  const store = await chrome.storage.session.get(runId);
  const prepared = store[runId] as PreparedRun | undefined;
  if (!prepared) throw new Error("this run expired — type your request again");

  const server = await getServerUrl();
  const { action, reply, done, summary, plan } = await callServer(server, prepared.payload);
  const { navigated, url, blocked } = await executeAndDetectNav(prepared.tabId, action, prepared.mapping);

  await chrome.storage.session.remove(runId);
  const leaked = countLeaks(JSON.stringify(prepared.payload), prepared.mapping);
  return { type: "STEP_RESULT", action, reply, done, summary, plan, navigated, url, metrics: prepared.metrics, leaked, blocked };
}

/** steps 2..N: re-perceive the live (possibly new) page, redact, send, execute */
async function agentStep(
  task: string,
  firewallEnabled: boolean,
  tabId: number,
  history: StepHistory[],
  step: number
): Promise<Extract<ExtMessage, { type: "STEP_RESULT" }>> {
  const metrics = emptyMetrics();
  const start = performance.now();
  metrics.mode = firewallEnabled ? "on" : "off";

  await ensureContentScript(tabId);
  const { dom, elements } = await perceivePage(tabId, metrics);
  // record this page as part of the task so its highlights persist
  await addHighlightPage(dom.url);
  const built = buildStep(firewallEnabled, elements, task, dom, metrics, history, step);

  const server = await getServerUrl();
  const { action, reply, done, summary, plan } = await callServer(server, built.payload);
  const { navigated, url, blocked } = await executeAndDetectNav(tabId, action, built.mapping);

  metrics.endToEndMs = performance.now() - start;
  const leaked = countLeaks(JSON.stringify(built.payload), built.mapping);
  return { type: "STEP_RESULT", action, reply, done, summary, plan, navigated, url, metrics, leaked, blocked };
}

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (
    msg.type !== "PREPARE_TASK" &&
    msg.type !== "SEND_APPROVED" &&
    msg.type !== "AGENT_STEP" &&
    msg.type !== "METRICS_VIEW"
  ) {
    return;
  }
  (async () => {
    try {
      if (msg.type === "PREPARE_TASK") {
        const tabId = msg.tabId ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        if (!tabId) throw new Error("no active tab");
        sendResponse(await prepareTask(msg.task, msg.firewallEnabled, tabId));
      } else if (msg.type === "AGENT_STEP") {
        const tabId = msg.tabId ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        if (!tabId) throw new Error("no active tab");
        sendResponse(await agentStep(msg.task, msg.firewallEnabled, tabId, msg.history, msg.step));
      } else if (msg.type === "METRICS_VIEW") {
        // toggle overlay visibility with the metrics panel, then re-render now
        await setMetricsOpen(msg.open);
        const tabId = (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        if (tabId) {
          await ensureContentScript(tabId);
          chrome.tabs.sendMessage(tabId, { type: "SELF_HIGHLIGHT" } as ExtMessage).catch(() => {});
        }
        sendResponse({ type: "PONG" } as ExtMessage);
      } else {
        sendResponse(await sendApproved(msg.runId));
      }
    } catch (e) {
      sendResponse({ type: "RUN_ERROR", error: (e as Error).message } as ExtMessage);
    }
  })();
  return true; // async
});
