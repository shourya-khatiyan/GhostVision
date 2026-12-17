// content script: runs in the page. handles DOM extraction, highlighting,
// local action execution (with placeholder re-substitution) and a continuous
// privacy gate that re-checks newly added nodes.

import type { AgentAction, ExtMessage } from "./types";
import { extractDom } from "./perception/dom";
import { detectPII } from "./privacy/patterns";
import { decide } from "./privacy/policy";
import { runPrivacyEngine } from "./privacy/engine";
import { isAllowedDestination, originOf } from "./privacy/shield";

// id -> element, rebuilt on every extraction so highlight/execute can resolve ids
let refs = new Map<string, Element>();
let lastTask = "";

/** outline redacted (red), allowed (green), and leaked (firewall-off, orange).
 * idempotent: elements already carrying the right mark are left as-is (no
 * flicker across re-perception); stale marks are dropped, new ones added. */
function highlight(redactedIds: string[], allowedIds: string[], leakedIds: string[] = []) {
  // build the desired mark per element for this pass
  const desired = new Map<Element, string>();
  for (const id of redactedIds) {
    const el = refs.get(id);
    if (el) desired.set(el, "gv-redacted");
  }
  // firewall off: these sensitive values were sent to the cloud unprotected
  for (const id of leakedIds) {
    const el = refs.get(id);
    if (el) desired.set(el, "gv-leaked");
  }
  for (const id of allowedIds) {
    const el = refs.get(id);
    if (!el) continue;
    const sens = el.getAttribute("data-gv-sensitivity");
    // if something labeled never slipped into allowed, show it as redacted (miss)
    if (sens === "never") desired.set(el, "gv-redacted");
    else if (sens && sens !== "allow") desired.set(el, "gv-allowed");
  }

  // drop marks that are no longer wanted
  for (const el of document.querySelectorAll(".gv-redacted, .gv-allowed, .gv-leaked")) {
    const want = desired.get(el);
    for (const cls of ["gv-redacted", "gv-allowed", "gv-leaked"]) {
      if (cls !== want) el.classList.remove(cls);
    }
  }
  // add wanted marks where missing (already-correct ones are ignored)
  for (const [el, cls] of desired) {
    if (!el.classList.contains(cls)) el.classList.add(cls);
  }
}

// ---------- persistent overlay ----------
// while an agent session is active, every page (including ones reached by
// navigation) re-highlights itself using the local engine, so the redacted /
// allowed map is always visible and survives page switches.

interface HighlightState {
  task: string;
  mode: "on" | "off";
  pages: string[]; // page keys the agent has actually visited this task
  metricsOpen: boolean; // highlights are only visible while the panel is open
}

/** read the overlay flag (stored in local so the content script can see it) */
async function getHighlightState(): Promise<HighlightState> {
  const { gvHighlight } = await chrome.storage.local.get("gvHighlight");
  return gvHighlight || { task: "", mode: "on", pages: [], metricsOpen: false };
}

/** only run the overlay on the demo sandbox, not on arbitrary sites */
function isSandbox(): boolean {
  return /^(localhost|127\.0\.0\.1)/.test(location.host);
}

/** stable page id from the url so highlights survive reloads/navigation */
function pageKey(url: string): string {
  if (/personnel/.test(url)) return "personnel";
  if (/reports/.test(url)) return "reports";
  if (/queue/.test(url)) return "queue";
  return "overview";
}

/** highlight only the pages the agent used in this task. on a page it never
 * visited, show nothing (that content wasn't part of the task). no vision here,
 * so sensitive opaque images (the badge) are flagged by their label. */
async function selfHighlight() {
  if (!isSandbox()) return;
  const state = await getHighlightState();
  const key = pageKey(location.href);
  // highlights show only while the metrics panel is open, and only for pages the
  // agent used in the last task. otherwise clear everything.
  if (!state.metricsOpen || !state.pages.includes(key)) {
    highlight([], [], []);
    return;
  }

  const { elements, refs: r } = extractDom();
  refs = r;
  const result = runPrivacyEngine(elements, state.task || "task", location.href, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  // add sensitive images the text engine can't see (badge = IMAGE_PII)
  const imgPii = elements
    .filter((e) => e.isOpaque && e.gtSensitivity && e.gtSensitivity !== "allow")
    .map((e) => e.id);
  const redacted = Array.from(new Set([...result.redactedIds, ...imgPii]));

  // firewall off: the same sensitive set is what leaks -> amber, not redacted
  if (state.mode === "off") highlight([], result.allowedIds, redacted);
  else highlight(redacted, result.allowedIds, []);
}

// small floating pill so judges can see the agent is driving this page
let actingPill: HTMLDivElement | null = null;
let actingTimer = 0;
function showActingPill(label: string) {
  if (!actingPill) {
    actingPill = document.createElement("div");
    actingPill.className = "gv-acting";
    document.body.appendChild(actingPill);
  }
  actingPill.innerHTML = `<span class="gv-acting-dot"></span>REDACT · ${label}`;
  actingPill.classList.add("show");
  clearTimeout(actingTimer);
  actingTimer = window.setTimeout(() => actingPill?.classList.remove("show"), 1800);
}

/** replace <TYPE_N> placeholders with real on-device values before typing */
function resolvePlaceholders(value: string, mapping: Record<string, string>): string {
  return value.replace(/<[A-Z_]+_\d+>/g, (tok) => mapping[tok] ?? tok);
}

/** where a click on this element would send the browser: a link's href or the form
 * a submit control posts to. null when the click stays on the page. */
function clickDestination(el: HTMLElement): string | null {
  const a = el.closest("a[href]") as HTMLAnchorElement | null;
  if (a) return a.href;
  const btn = el as HTMLButtonElement;
  const submits = (el.tagName === "BUTTON" && btn.type !== "button" && btn.type !== "reset") || (el.tagName === "INPUT" && /^(submit|image)$/.test(btn.type));
  if (submits && btn.form) return btn.hasAttribute("formaction") ? btn.formAction : btn.form.action;
  return null;
}

/** run a single agent action locally */
function execute(action: AgentAction, mapping: Record<string, string>, allowed: string[]): { ok: boolean; detail?: string } {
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
    // outbound allowlist: a page cannot talk the agent into sending data to another site
    const dest = clickDestination(el);
    if (dest !== null && !isAllowedDestination(originOf(dest, location.href), allowed)) {
      return { ok: false, detail: `blocked: ${originOf(dest, location.href) ?? dest.slice(0, 40)} is not an allowed destination` };
    }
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
    const want = resolvePlaceholders(action.value || "", mapping).trim();
    const opt = Array.from(sel.options).find((o) => o.value === want || o.text.trim() === want);
    if (want && !opt) return { ok: false, detail: `option not found: ${want}` };
    if (opt) sel.value = opt.value;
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

// re-apply the overlay when the flag changes (e.g. a run starts / metrics open)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.gvHighlight) selfHighlight();
});

// on every page load (including pages reached by navigation) restore highlights
selfHighlight();

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  switch (msg.type) {
    case "PING": {
      sendResponse({ type: "PONG" });
      return true;
    }
    case "EXTRACT_DOM": {
      const { elements, viewport, url, refs: r } = extractDom();
      refs = r;
      sendResponse({ type: "EXTRACT_DOM_RESULT", elements, viewport, url, dpr: window.devicePixelRatio || 1 });
      return true;
    }
    case "SELF_HIGHLIGHT": {
      selfHighlight();
      return false;
    }
    case "EXECUTE_ACTION": {
      lastTask = lastTask || "task"; // enable the continuous gate after first run
      const a = msg.action;
      const label = a.type === "done" ? "task complete" : a.reason || `${a.type} action`;
      showActingPill(label);
      const res = execute(a, msg.mapping, msg.allowedOrigins ?? [location.origin]);
      sendResponse({ type: "EXECUTE_RESULT", ...res });
      return true;
    }
    default:
      return false;
  }
});
