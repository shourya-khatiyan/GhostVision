// background service worker: orchestrates one agent run end-to-end.
// perception (content + offscreen) -> privacy engine -> server -> executor.
// the raw screenshot and real PII never leave this device.

import type {
  AgentAction,
  ExtMessage,
  OcrRequestRegion,
  PerceivedElement,
  RunMetrics,
} from "./types";
import { runPrivacyEngine } from "./privacy/engine";
import { countLeaks, emptyMetrics } from "./metrics";

const DEFAULT_SERVER = "http://127.0.0.1:8000";

/** read the configured server url */
async function getServerUrl(): Promise<string> {
  const { serverUrl } = await chrome.storage.local.get("serverUrl");
  return serverUrl || DEFAULT_SERVER;
}

/** make sure the offscreen document (WebGPU + OCR host) exists */
async function ensureOffscreen(): Promise<void> {
  const has = await chrome.offscreen.hasDocument?.();
  if (has) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: "Run on-device vision (WebGPU) and OCR for local privacy filtering.",
  });
}

/** ask the content script to extract the DOM of a tab */
function extractDom(tabId: number): Promise<Extract<ExtMessage, { type: "EXTRACT_DOM_RESULT" }>> {
  return chrome.tabs.sendMessage(tabId, { type: "EXTRACT_DOM" } as ExtMessage);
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

/** call the server with the sanitized context, get back an action */
async function callServer(server: string, sanitized: unknown): Promise<AgentAction> {
  const res = await fetch(`${server}/agent/act`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(sanitized),
  });
  if (!res.ok) throw new Error(`server ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.action as AgentAction;
}

/** the full pipeline for one task */
async function runTask(task: string, tabId: number): Promise<Extract<ExtMessage, { type: "RUN_RESULT" }>> {
  const metrics: RunMetrics = emptyMetrics();
  const start = performance.now();

  // 1. perceive the DOM (content script)
  const tDom = performance.now();
  const dom = await extractDom(tabId);
  metrics.timings.dom = performance.now() - tDom;
  metrics.domCount = dom.elements.length;

  // 2. capture the screenshot (stays on device)
  const tShot = performance.now();
  const tab = await chrome.tabs.get(tabId);
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  metrics.timings.capture = performance.now() - tShot;

  // 3. on-device vision + OCR (offscreen doc)
  await ensureOffscreen();
  const opaque = dom.elements.filter((e) => e.isOpaque);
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
  Object.assign(metrics.timings, analysis.timings);

  // 4. merge OCR text into the opaque elements so the engine can classify it
  const ocrById = new Map(analysis.ocrTexts.map((o) => [o.id, o.text]));
  const elements: PerceivedElement[] = dom.elements.map((e) =>
    e.isOpaque && ocrById.get(e.id)
      ? { ...e, text: ocrById.get(e.id)!, source: "ocr" }
      : e
  );

  // 5. privacy engine: classify -> policy -> semantic masking
  const tEng = performance.now();
  const result = runPrivacyEngine(elements, task, dom.url, dom.viewport);
  metrics.timings.engine = performance.now() - tEng;
  metrics.piiDetected = result.counts.piiDetected;
  metrics.redactedCount = result.counts.redacted;
  metrics.allowedCount = result.counts.allowed;

  // 6. verify nothing sensitive leaks into the transmitted payload
  const serialized = JSON.stringify(result.sanitized);
  metrics.sensitiveTransmitted = countLeaks(serialized, result.mapping);

  // 7. cloud reasoning on the sanitized context only
  const tSrv = performance.now();
  const server = await getServerUrl();
  const action = await callServer(server, result.sanitized);
  metrics.timings.server = performance.now() - tSrv;

  // 8. highlight + execute locally (real values re-substituted on device)
  chrome.tabs.sendMessage(tabId, {
    type: "HIGHLIGHT",
    redactedIds: result.redactedIds,
    allowedIds: result.allowedIds,
  } as ExtMessage);
  chrome.tabs.sendMessage(tabId, {
    type: "EXECUTE_ACTION",
    action,
    mapping: result.mapping,
  } as ExtMessage);

  metrics.endToEndMs = performance.now() - start;

  return { type: "RUN_RESULT", metrics, action, sanitizedPreview: result.sanitized };
}

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type !== "RUN_TASK") return;
  (async () => {
    try {
      const tabId = msg.tabId ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      if (!tabId) throw new Error("no active tab");
      sendResponse(await runTask(msg.task, tabId));
    } catch (e) {
      sendResponse({ type: "RUN_ERROR", error: (e as Error).message } as ExtMessage);
    }
  })();
  return true; // async
});
