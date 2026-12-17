/** user-defined terms that must always be hidden (project code names, client names). */

import type { Recognizer } from "./base";

export const custom: Recognizer = {
  id: "custom",
  pack: "core",
  recognize(text, opts) {
    const out = [];
    for (const term of opts.denyList ?? []) {
      const t = term.trim();
      if (t.length < 2) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
      for (const m of text.matchAll(re)) {
        out.push({ type: "CUSTOM", start: m.index!, end: m.index! + m[0].length, text: m[0], score: 0.99, recognizer: "custom", reason: "on your custom deny-list" });
      }
    }
    return out;
  },
};
