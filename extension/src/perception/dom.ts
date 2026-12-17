// DOM perception. runs in the content script (needs a real document).
// extracts text nodes, form fields and opaque visual regions (img/canvas/svg)
// with their viewport rects and semantic hints, plus a css selector the
// executor can target later.

import type { PerceivedElement, Rect, Sensitivity } from "../types";
import { isCamouflaged } from "../privacy/shield";

const OPAQUE_TAGS = new Set(["IMG", "CANVAS", "SVG", "VIDEO", "PICTURE"]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "HEAD", "META", "LINK"]);

/** true if an element is actually rendered and has a non-zero box */
function isVisible(el: Element): boolean {
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight * 3;
}

/** build a stable css selector for an element so the executor can find it */
function cssPath(el: Element): string {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node.nodeType === 1 && node.tagName !== "BODY" && parts.length < 6) {
    let part = node.tagName.toLowerCase();
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      break;
    }
    const name = (node as HTMLInputElement).name;
    if (name) {
      part += `[name="${CSS.escape(name)}"]`;
      parts.unshift(part);
      break;
    }
    const parent = node.parentElement;
    if (parent) {
      const sibs = Array.from(parent.children).filter((c) => c.tagName === node!.tagName);
      if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(node) + 1})`;
    }
    parts.unshift(part);
    node = node.parentElement;
  }
  return parts.join(" > ");
}

function toRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
}

/** direct (own) text of an element, excluding text of descendants */
function ownText(el: Element): string {
  let t = "";
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE) t += n.textContent || "";
  }
  return t.trim();
}

function groundTruth(el: Element): { gtSensitivity?: Sensitivity; gtType?: string } {
  const s = el.getAttribute("data-gv-sensitivity") as Sensitivity | null;
  const ty = el.getAttribute("data-gv-type");
  return { gtSensitivity: s || undefined, gtType: ty || undefined };
}

/**
 * extract all perceivable elements from the current page.
 * returns text elements, form fields (with values + semantics) and opaque
 * regions that need OCR downstream.
 */
export function extractDom(): {
  elements: PerceivedElement[];
  viewport: { width: number; height: number };
  url: string;
  refs: Map<string, Element>;
} {
  const elements: PerceivedElement[] = [];
  const refs = new Map<string, Element>();
  let i = 0;

  const all = document.body.querySelectorAll("*");
  for (const el of Array.from(all)) {
    if (SKIP_TAGS.has(el.tagName)) continue;
    if (!isVisible(el)) continue;

    const tag = el.tagName.toLowerCase();
    const gt = groundTruth(el);

    // form fields: use the value as the text to classify
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
      const input = el as HTMLInputElement;
      const value = input.value || input.getAttribute("placeholder") || "";
      const id = `dom-${i++}`;
      refs.set(id, el);
      elements.push({
        id,
        source: "dom",
        text: value,
        rect: toRect(el),
        tag,
        inputType: input.type,
        autocomplete: input.getAttribute("autocomplete") || undefined,
        fieldName: input.name || undefined,
        selector: cssPath(el),
        ...gt,
      });
      continue;
    }

    // opaque visual regions -> flagged for OCR
    if (OPAQUE_TAGS.has(el.tagName)) {
      const id = `dom-${i++}`;
      refs.set(id, el);
      elements.push({
        id,
        source: "dom",
        text: "",
        rect: toRect(el),
        tag,
        selector: cssPath(el),
        isOpaque: true,
        ...gt,
      });
      continue;
    }

    // text-bearing leaf (own text only, so containers are not duplicated)
    const text = ownText(el);
    if (text) {
      const id = `dom-${i++}`;
      refs.set(id, el);
      elements.push({
        id,
        source: "dom",
        text,
        rect: toRect(el),
        tag,
        selector: cssPath(el),
        camouflaged: isCamouflaged(el) || undefined,
        ...gt,
      });
    }
  }

  return {
    elements,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    url: location.href,
    refs,
  };
}
