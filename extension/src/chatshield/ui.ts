// the shield's on-page ui: a small pill, a details panel and toasts, inside a
// shadow root so the chat site's css cannot change it and it cannot change the site.

import type { Vault } from "@redact/core";

const CSS = `
:host { all: initial; }
.wrap { position: fixed; right: 18px; bottom: 18px; z-index: 2147483646; font: 13px/1.45 system-ui, sans-serif; color: #15181d; display: grid; justify-items: end; gap: 8px; }
.pill { display: inline-flex; align-items: center; gap: 8px; background: #15181d; color: #f3efe6; border: 0; border-radius: 99px; padding: 8px 14px 8px 10px; cursor: pointer; font: 600 13px system-ui, sans-serif; box-shadow: 0 6px 20px -8px rgba(0,0,0,.45); }
.pill.off { background: #8a8f98; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: #3fbf9b; }
.pill.off .dot { background: #e0e0e0; }
.panel { width: 340px; max-height: 60vh; overflow: auto; background: #faf8f3; border: 1px solid #d9d3c4; border-radius: 10px; padding: 14px; box-shadow: 0 18px 40px -18px rgba(0,0,0,.4); }
.panel h3 { margin: 0 0 4px; font-size: 15px; }
.muted { color: #4a4f58; font-size: 12px; }
.row { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 10px; }
.types { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.chip { font: 600 11px ui-monospace, monospace; background: rgba(14,107,91,.14); color: #0e6b5b; padding: 2px 7px; border-radius: 4px; }
.map { margin-top: 10px; display: grid; gap: 4px; font: 12px ui-monospace, monospace; }
.map div { display: grid; grid-template-columns: auto 1fr; gap: 8px; }
.tok { background: #15181d; color: #f3efe6; padding: 0 6px; border-radius: 3px; }
.real { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.b { font: 600 12px system-ui, sans-serif; border: 1px solid #15181d; background: transparent; border-radius: 6px; padding: 5px 10px; cursor: pointer; color: #15181d; }
label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.reply { margin-top: 8px; padding: 8px 10px; background: #fff; border: 1px solid #d9d3c4; border-left: 3px solid #0e6b5b; border-radius: 6px; white-space: pre-wrap; max-height: 220px; overflow: auto; }
.toast { max-width: 360px; background: #15181d; color: #f3efe6; border-radius: 10px; padding: 10px 14px; box-shadow: 0 10px 28px -12px rgba(0,0,0,.5); }
.toast.warn { background: #c2381b; }
.toast b { color: #8fe3c9; }
.toast.warn b { color: #fff; }
`;

export interface UiHandlers {
  onToggleEnabled(on: boolean): void;
  onClear(): void;
  onSettings(): void;
}

export function mountUi(h: UiHandlers) {
  const host = document.createElement("gv-chat-shield");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>${CSS}</style><div class="wrap"><div class="toasts"></div><div class="panel" hidden></div><button class="pill" title="REDACT Chat Shield"><span class="dot"></span><span class="t">Chat Shield</span></button></div>`;
  document.documentElement.appendChild(host);
  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  const pill = $<HTMLButtonElement>(".pill");
  const panel = $<HTMLDivElement>(".panel");
  const toasts = $<HTMLDivElement>(".toasts");
  pill.addEventListener("click", () => (panel.hidden = !panel.hidden));

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

  return {
    host,
    /** refresh the pill and the panel */
    render(state: { enabled: boolean; stats: Record<string, number>; vault: Vault; replies: string[] }) {
      const total = Object.values(state.stats).reduce((a, b) => a + b, 0);
      pill.classList.toggle("off", !state.enabled);
      $(".t").textContent = state.enabled ? `Chat Shield · ${total} hidden` : "Chat Shield off";
      const entries = state.vault.entries();
      panel.innerHTML = `
        <h3>REDACT Chat Shield</h3>
        <div class="muted">Sensitive values are replaced before anything is sent. The AI only sees placeholders. This list stays in your browser.</div>
        <div class="types">${Object.entries(state.stats).map(([k, v]) => `<span class="chip">${esc(k)} ${v}</span>`).join("") || '<span class="muted">Nothing hidden yet on this site.</span>'}</div>
        <div class="map">${entries.slice(-12).reverse().map((e) => `<div><span class="tok">${esc(e.token)}</span><span class="real" title="${esc(e.original)}">${esc(e.original)}</span></div>`).join("")}</div>
        ${state.replies.length ? `<h3 style="margin-top:14px">Replies with your real values</h3><div class="muted">Shown only here, inside REDACT. The chat page itself keeps the placeholders, so the site's scripts never see these values. Passwords, keys and codes stay hidden.</div>${state.replies.map((r) => `<div class="reply">${esc(r)}</div>`).join("")}` : ""}
        <div class="row"><label><input type="checkbox" data-k="on" ${state.enabled ? "checked" : ""}/> Shield on</label></div>
        <div class="row"><button class="b" data-k="clear">Forget this session</button><button class="b" data-k="settings">Settings</button></div>`;
      panel.querySelector<HTMLInputElement>('[data-k="on"]')!.onchange = (e) => h.onToggleEnabled((e.target as HTMLInputElement).checked);
      panel.querySelector<HTMLButtonElement>('[data-k="clear"]')!.onclick = h.onClear;
      panel.querySelector<HTMLButtonElement>('[data-k="settings"]')!.onclick = h.onSettings;
    },
    /** open the details panel */
    open() {
      panel.hidden = false;
    },
    /** show a message; returns a function that removes it early */
    toast(html: string, opts: { warn?: boolean; ms?: number } = {}) {
      const t = document.createElement("div");
      t.className = `toast ${opts.warn ? "warn" : ""}`;
      t.innerHTML = html;
      toasts.appendChild(t);
      const remove = () => t.remove();
      if (opts.ms !== 0) setTimeout(remove, opts.ms ?? 5000);
      return remove;
    },
    esc,
  };
}
