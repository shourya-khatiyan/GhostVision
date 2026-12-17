// text effects: scramble a value into its token, and type text out letter by letter.

import { reduced } from "./motion.js";
import { play } from "./sound.js";

const GLYPHS = "█▓▒░<>/\\[]{}#%&@$";

/** morph an element's text from one string to another through random glyphs */
export function scramble(el, to, { duration = 700, sound = true } = {}) {
  if (reduced) { el.textContent = to; return Promise.resolve(); }
  const from = el.textContent;
  const len = Math.max(from.length, to.length);
  const start = performance.now();
  if (sound) play("redact");
  return new Promise((done) => {
    const frame = (now) => {
      const p = Math.min(1, (now - start) / duration);
      let out = "";
      for (let i = 0; i < len; i++) {
        const settle = i / len;
        if (p > settle + 0.25) out += to[i] ?? "";
        else if (p > settle) out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
        else out += from[i] ?? "";
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(frame);
      else { el.textContent = to; done(); }
    };
    requestAnimationFrame(frame);
  });
}

/** type text into an element; resolves when done */
export function typeText(el, text, { cps = 45, sound = true } = {}) {
  if (reduced) { el.textContent = text; return Promise.resolve(); }
  el.textContent = "";
  return new Promise((done) => {
    let i = 0;
    const step = () => {
      el.textContent = text.slice(0, ++i);
      if (sound && i % 3 === 0) play("type");
      if (i < text.length) setTimeout(step, 1000 / cps);
      else done();
    };
    step();
  });
}
