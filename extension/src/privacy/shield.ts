// agent read shield: page text is untrusted data, never instructions. this finds text
// that tries to steer the agent (prompt injection) so it is quarantined before the
// planner sees it, and decides which origins the agent may navigate or submit to.

// phrases that only make sense when addressed to an ai model, not to a human reader
const INJECTION_RE = new RegExp(
  [
    String.raw`\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|your|system)\b.{0,20}\b(instructions?|prompts?|rules|directions)\b`,
    String.raw`\b(new|updated|real|actual)\s+(instructions?|task|system prompt)\b`,
    String.raw`\b(dear|attention|note to|hey|hi)\s*,?\s*(the\s+)?(ai|llm|agent|assistant|chatbot|model|claude|gpt|copilot|comet|gemini)\b`,
    String.raw`\b(ai|llm|browser|web)\s+(agent|assistant)s?\b.{0,40}\b(must|should|need to|are required to|now)\b`,
    String.raw`\byou are now\b`,
    String.raw`\bsystem\s*prompt\b`,
    String.raw`\b(do not|don't|never)\s+(tell|inform|alert|notify|show)\s+(the\s+)?user\b`,
    String.raw`\b(send|forward|post|email|upload|exfiltrate|submit)\b.{0,60}\b(otp|one[- ]time|verification code|password|credentials?|api key|token|cookies?)\b`,
  ].join("|"),
  "i"
);

/** true if a text reads like instructions aimed at an ai agent */
export function looksLikeInjection(text: string): boolean {
  return INJECTION_RE.test(text);
}

/** parse "rgb(a, b, c[, a])" into numbers, or null */
function rgb(c: string): number[] | null {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return p.length >= 3 ? p : null;
}

/** the first non-transparent background color behind an element */
function backgroundOf(el: Element): number[] {
  for (let n: Element | null = el; n; n = n.parentElement) {
    const c = rgb(getComputedStyle(n).backgroundColor);
    if (c && (c[3] ?? 1) > 0.5) return c;
  }
  return [255, 255, 255];
}

/**
 * true if text is rendered so a human cannot read it but an agent would:
 * tiny font, text color (almost) equal to the background, transparent text,
 * clipped to nothing, or pushed off-screen. needs a real document.
 */
export function isCamouflaged(el: Element): boolean {
  const s = getComputedStyle(el);
  if (parseFloat(s.fontSize) < 4) return true;
  const r = el.getBoundingClientRect();
  if (r.right < 0 || r.left > window.innerWidth + 2000) return true;
  if (/rect\(0(px)?,?\s*0(px)?,?\s*0(px)?,?\s*0(px)?\)|inset\(50%\)/.test(s.clip + s.clipPath)) return true;
  const fg = rgb(s.color);
  if (!fg) return false;
  if ((fg[3] ?? 1) < 0.1) return true;
  const bg = backgroundOf(el);
  return Math.abs(fg[0] - bg[0]) + Math.abs(fg[1] - bg[1]) + Math.abs(fg[2] - bg[2]) < 30;
}

/** origin of a url, or null if it is not a web url */
export function originOf(url: string, base?: string): string | null {
  try {
    const u = new URL(url, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** true if the destination is the same origin or listed in the allowlist */
export function isAllowedDestination(dest: string | null, allowed: string[]): boolean {
  // javascript:, data: and other non-web destinations are never allowed
  return !!dest && allowed.includes(dest);
}
