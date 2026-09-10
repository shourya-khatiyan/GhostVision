// content script: runs in the page. handles DOM extraction, highlighting,
// local action execution (with placeholder re-substitution) and a continuous
// privacy gate that re-checks newly added nodes.

import type { AgentAction, ExtMessage } from "./types";
import { extractDom } from "./perception/dom";
import { detectPII } from "./privacy/patterns";
import { decide } from "./privacy/policy";

// id -> element, rebuilt on every extraction so highlight/execute can resolve ids
let refs = new Map<string, Element>();
let lastTask = "";

/** clear previous outline classes */
function clearHighlights() {
  document.querySelectorAll(".gv-redacted, .gv-allowed").forEach((el) => {
    el.classList.remove("gv-redacted", "gv-allowed");
  });
}

/** outline redacted (red) and allowed-but-sensitive (green) elements */
function highlight(redactedIds: string[], allowedIds: string[]) {
  clearHighlights();
  for (const id of redactedIds) refs.get(id)?.classList.add("gv-redacted");
  // only outline allowed ids that were actually sensitive-looking to reduce noise
  for (const id of allowedIds) {
    const el = refs.get(id);
    if (el && el.getAttribute("data-gv-sensitivity") && el.getAttribute("data-gv-sensitivity") !== "allow") {
      el.classList.add("gv-allowed");
    }
  }
}

/** replace <TYPE_N> placeholders with real on-device values before typing */
function resolvePlaceholders(value: string, mapping: Record<string, string>): string {
  return value.replace(/<[A-Z_]+_\d+>/g, (tok) => mapping[tok] ?? tok);
}

/** run a single agent action locally */
function execute(action: AgentAction, mapping: Record<string, string>): { ok: boolean; detail?: string } {
  if (action.type === "done") return { ok: true, detail: action.reason };
  if (action.type === "scroll") {
    if (action.selector) document.querySelector(action.selector)?.scrollIntoView({ behavior: "smooth", block: "center" });
    else window.scrollBy({ top: window.innerHeight * 0.8, behavior: "smooth" });
    return { ok: true };
  }
  if (!action.selector) return { ok: false, detail: "no selector" };
  const el = document.querySelector(action.selector) as HTMLElement | null;
  if (!el) return { ok: false, detail: `selector not found: ${action.selector}` };
  el.scrollIntoView({ block: "center" });

  if (action.type === "click") {
    el.click();
    return { ok: true };
  }
  if (action.type === "type") {
    const input = el as HTMLInputElement;
    input.focus();
    input.value = resolvePlaceholders(action.value || "", mapping);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  }
  if (action.type === "select") {
    const sel = el as HTMLSelectElement;
    sel.value = action.value || sel.value;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  }
  return { ok: false, detail: `unknown action ${(action as AgentAction).type}` };
}

// continuous privacy gate: outline PII in nodes added after the first run.
// re-checks only the changed subtree, not the whole page.
const observer = new MutationObserver((mutations) => {
  if (!lastTask) return;
  for (const m of mutations) {
    for (const node of Array.from(m.addedNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const text = (el.textContent || "").trim();
      if (!text) continue;
      const hit = detectPII(text);
      if (hit && decide(hit.type, lastTask).decision === "redact") {
        el.classList.add("gv-redacted");
      }
    }
  }
});
observer.observe(document.body, { childList: true, subtree: true });

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  switch (msg.type) {
    case "EXTRACT_DOM": {
      const { elements, viewport, url, refs: r } = extractDom();
      refs = r;
      sendResponse({ type: "EXTRACT_DOM_RESULT", elements, viewport, url, dpr: window.devicePixelRatio || 1 });
      return true;
    }
    case "HIGHLIGHT": {
      highlight(msg.redactedIds, msg.allowedIds);
      return false;
    }
    case "EXECUTE_ACTION": {
      lastTask = lastTask || "task"; // enable the continuous gate after first run
      const res = execute(msg.action, msg.mapping);
      sendResponse({ type: "EXECUTE_RESULT", ...res });
      return true;
    }
    default:
      return false;
  }
});
