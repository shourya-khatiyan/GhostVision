// chat shield: runs on chatbot sites (ChatGPT, Claude, Gemini, Copilot...). it
// masks sensitive data in prompts, pasted text and uploaded files BEFORE the site
// can send them, and restores real values in the replies on this screen only.
//
// how it stays site-independent: it listens in the capture phase at the document,
// which runs before the site's own handlers, and works with whatever editable box
// (textarea or contenteditable) the user is typing in.

import { redactText, TOKEN_RE, Vault, type RedactResult } from "@redact/core";
import { engineOptions, loadSettings, saveSettings, type ShieldSettings } from "./settings";
import { fromB64, toB64 } from "./b64";
import { mountUi } from "./ui";

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const VAULT_KEY = `gvVault:${location.host}`;

let settings: ShieldSettings;
let vault = new Vault("square");
let stats: Record<string, number> = {};
let ui: ReturnType<typeof mountUi>;
let lastComposer: HTMLElement | null = null;

// ---------- state ----------

function render() {
  ui.render({ enabled: settings.enabled, stats, vault, replies: restoredReplies() });
}

async function persist() {
  await chrome.storage.session.set({ [VAULT_KEY]: { vault: vault.toJSON(), stats } }).catch(() => {});
  render();
}

function record(res: { stats: Record<string, number> }) {
  for (const [k, v] of Object.entries(res.stats)) stats[k] = (stats[k] ?? 0) + v;
  void persist();
}

const summary = (s: Record<string, number>) =>
  Object.entries(s).map(([k, v]) => `${v} ${k.toLowerCase().replace(/_/g, " ")}`).join(", ");

function mask(text: string): RedactResult {
  return redactText(text, { ...engineOptions(settings), vault });
}

// ---------- the prompt box ----------

/** the editable prompt box an event happened in, if any */
function editableFrom(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || ui.host.contains(target)) return null;
  if (target instanceof HTMLTextAreaElement) return target;
  if (target instanceof HTMLInputElement && target.type === "text") return target as unknown as HTMLElement;
  return target.closest<HTMLElement>('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
}

function readComposer(el: HTMLElement): string {
  return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : el.innerText;
}

/** replace the prompt text in a way the site's editor (react, prosemirror, quill) notices */
function writeComposer(el: HTMLElement, text: string) {
  el.focus();
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  const sel = window.getSelection()!;
  sel.selectAllChildren(el);
  // execCommand is deprecated but is still the one edit every rich editor listens to
  const ok = document.execCommand("insertText", false, text);
  if (!ok || readComposer(el).trim() !== text.trim()) {
    el.textContent = text;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }
}

/** a button that sends the message */
function looksLikeSend(btn: HTMLElement): boolean {
  const label = `${btn.getAttribute("aria-label") ?? ""} ${btn.getAttribute("data-testid") ?? ""} ${btn.title ?? ""}`.toLowerCase();
  if (/feedback|share|stop|voice|attach|upload|search/.test(label)) return false;
  return /send|submit/.test(label) || (btn instanceof HTMLButtonElement && btn.type === "submit" && !!btn.form);
}

/** mask the prompt before it leaves. returns true when the send was stopped */
function guardSend(e: Event, el: HTMLElement): boolean {
  const text = readComposer(el);
  if (!text.trim()) return false;
  const res = mask(text);
  if (!res.replacements.length) return false; // already clean (also true after we masked it)
  e.preventDefault();
  e.stopImmediatePropagation();
  writeComposer(el, res.text);
  record(res);
  if (settings.confirmBeforeSend) {
    ui.toast(`Masked <b>${summary(res.stats)}</b> in your message. Check it, then send again.`);
  } else {
    ui.toast(`Masked <b>${summary(res.stats)}</b> and sent.`);
    setTimeout(() => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })), 30);
  }
  return true;
}

// ---------- files ----------

interface RedactFileResponse {
  ok: boolean;
  error?: string;
  kind?: string;
  file?: { name: string; type: string; b64: string };
  stats?: Record<string, number>;
  notes?: string[];
  vault?: ReturnType<Vault["toJSON"]>;
}

/** send each file to the extension's offscreen document for redaction */
async function processFiles(files: File[]): Promise<File[]> {
  const out: File[] = [];
  for (const file of files) {
    const name = mask(file.name).text.replace(/[[\]<>]/g, ""); // file names can hold names too
    if (file.size > MAX_FILE_BYTES) {
      ui.toast(`<b>${ui.esc(file.name)}</b> is too large to check (over 25 MB), so it was not uploaded.`, { warn: true, ms: 8000 });
      continue;
    }
    const done = ui.toast(`Checking <b>${ui.esc(file.name)}</b> for sensitive data…`, { ms: 0 });
    try {
      const res: RedactFileResponse = await chrome.runtime.sendMessage({
        type: "REDACT_FILE",
        file: { name: file.name, type: file.type, b64: toB64(new Uint8Array(await file.arrayBuffer())) },
        vault: vault.toJSON(),
        options: engineOptions(settings),
      });
      done();
      if (!res?.ok || !res.file) throw new Error(res?.error || "no response");
      if (res.kind === "unsupported") {
        if (settings.blockUnsupported) {
          ui.toast(`<b>${ui.esc(file.name)}</b> cannot be checked, so it was not uploaded (see settings).`, { warn: true, ms: 8000 });
          continue;
        }
        ui.toast(`<b>${ui.esc(file.name)}</b> cannot be checked and was uploaded unchanged.`, { warn: true, ms: 8000 });
        out.push(file);
        continue;
      }
      vault = Vault.from(res.vault, "square");
      record({ stats: res.stats ?? {} });
      const ext = res.file.name.match(/\.[^.]+$/)?.[0] ?? "";
      out.push(new File([fromB64(res.file.b64) as BlobPart], name.replace(/\.[^.]+$/, "") + ext, { type: res.file.type }));
      const hidden = summary(res.stats ?? {});
      ui.toast(hidden ? `Redacted <b>${hidden}</b> in ${ui.esc(file.name)}. ${ui.esc((res.notes ?? []).join(" "))}` : `${ui.esc(file.name)}: nothing sensitive found.`, { ms: 8000 });
    } catch (err) {
      done();
      console.warn("[REDACT] could not check file", file.name, err);
      // fail closed: a file we could not check is not uploaded
      ui.toast(`Could not check <b>${ui.esc(file.name)}</b> (${ui.esc((err as Error).message)}), so it was not uploaded.`, { warn: true, ms: 9000 });
    }
  }
  return out;
}

const synthetic = new WeakSet<Event>();
const pending = new WeakSet<HTMLInputElement>();

function toDataTransfer(files: File[]): DataTransfer {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  return dt;
}

// ---------- restoring real values in replies ----------
//
// real values are NEVER written into the chat page: the site's own scripts (analytics,
// session replay) could read them and send them to the provider, and a page could plant
// "[PERSON_1]" to read the vault back. replies are restored only inside the shield's
// closed shadow root. only bracketed placeholders count, and credentials stay hidden.

const NEVER_SHOW = new Set(["PASSWORD", "SECRET", "API_KEY", "PRIVATE_KEY", "OTP"]);
const MAX_REPLIES = 6;
let replies: Element[] = [];
let scanQueued = false;
let lastNotice = 0;

/** the message block that holds a text node (paragraph, list item or message div) */
function messageBlock(n: Node): Element | null {
  const el = n.parentElement;
  if (!el || el.closest('[contenteditable="true"], textarea, gv-chat-shield, script, style, [data-gv-no-restore]')) return null;
  return el.closest("[data-message-author-role], .message, .msg, article, li, p, div") ?? el;
}

function collectReplies() {
  if (!vault.size) return;
  const found = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.nodeValue ?? "";
    TOKEN_RE.lastIndex = 0;
    if (!TOKEN_RE.test(v)) continue;
    // only placeholders this shield actually created count
    TOKEN_RE.lastIndex = 0;
    if (![...v.matchAll(TOKEN_RE)].some((m) => vault.lookup(m[1]) !== undefined)) continue;
    const block = messageBlock(n);
    if (block) found.add(block);
  }
  // keep the outermost blocks, newest last
  const blocks = [...found].filter((b) => ![...found].some((o) => o !== b && o.contains(b)));
  const isNew = blocks.some((b) => !replies.includes(b));
  replies = blocks.slice(-MAX_REPLIES);
  render();
  if (isNew && Date.now() - lastNotice > 15000) {
    lastNotice = Date.now();
    ui.toast("The reply uses placeholders. Open <b>Chat Shield</b> to read it with your real values (shown only there).");
  }
}

function scheduleScan() {
  if (scanQueued) return;
  scanQueued = true;
  setTimeout(() => {
    scanQueued = false;
    collectReplies();
  }, 400);
}

/** reply texts with real values, for the shield's own panel */
function restoredReplies(): string[] {
  return replies.filter((r) => r.isConnected).map((r) => vault.rehydrate((r as HTMLElement).innerText ?? r.textContent ?? "", { bare: false, skipTypes: NEVER_SHOW }));
}

// ---------- wiring ----------

function listen() {
  document.addEventListener("focusin", (e) => {
    const el = editableFrom(e.target);
    if (el) lastComposer = el;
  }, true);

  document.addEventListener("keydown", (e) => {
    if (!settings.enabled || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const el = editableFrom(e.target);
    if (el) guardSend(e, el);
  }, true);

  // also catch the send button (pointerdown comes first on some sites). when
  // pointerdown masked the text, the click that follows must not send it unreviewed.
  let swallowClick = false;
  for (const type of ["pointerdown", "click"]) {
    document.addEventListener(type, (e) => {
      if (!settings.enabled) return;
      const btn = (e.target as Element | null)?.closest?.<HTMLElement>("button, [role=button]");
      if (!btn || !looksLikeSend(btn)) return;
      if (type === "click" && swallowClick) {
        swallowClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const el = lastComposer && lastComposer.isConnected ? lastComposer : document.querySelector<HTMLElement>('textarea, [contenteditable="true"]');
      if (el && guardSend(e, el) && type === "pointerdown") swallowClick = settings.confirmBeforeSend;
    }, true);
  }

  document.addEventListener("paste", async (e) => {
    if (!settings.enabled || synthetic.has(e)) return;
    const el = editableFrom(e.target);
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const safe = await processFiles(files);
      if (!safe.length) return;
      const ev = new ClipboardEvent("paste", { clipboardData: toDataTransfer(safe), bubbles: true, cancelable: true });
      synthetic.add(ev);
      (el ?? (e.target as Element)).dispatchEvent(ev);
      return;
    }
    if (!el) return;
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const res = text ? mask(text) : null;
    if (!res?.replacements.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    document.execCommand("insertText", false, res.text);
    record(res);
    ui.toast(`Masked <b>${summary(res.stats)}</b> in the pasted text.`);
  }, true);

  const onFileInput = async (e: Event) => {
    const input = e.target;
    if (!settings.enabled || synthetic.has(e) || !(input instanceof HTMLInputElement) || input.type !== "file" || !input.files?.length) return;
    e.stopImmediatePropagation();
    if (pending.has(input)) return; // "input" and "change" both fire for one selection
    pending.add(input);
    const safe = await processFiles([...input.files]);
    pending.delete(input);
    input.files = toDataTransfer(safe).files;
    if (!safe.length) return;
    for (const type of ["input", "change"]) {
      const ev = new Event(type, { bubbles: true });
      synthetic.add(ev);
      input.dispatchEvent(ev);
    }
  };
  document.addEventListener("input", onFileInput, true);
  document.addEventListener("change", onFileInput, true);

  document.addEventListener("drop", async (e) => {
    if (!settings.enabled || synthetic.has(e) || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.target as Element;
    const safe = await processFiles([...e.dataTransfer.files]);
    if (!safe.length) return;
    const ev = new DragEvent("drop", { dataTransfer: toDataTransfer(safe), bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY });
    synthetic.add(ev);
    target.dispatchEvent(ev);
  }, true);

  new MutationObserver(scheduleScan).observe(document.documentElement, { subtree: true, childList: true, characterData: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.chatShield) {
      settings = { ...settings, ...changes.chatShield.newValue };
      render();
    }
  });
}

async function init() {
  settings = await loadSettings();
  const got: Record<string, any> = await chrome.storage.session.get(VAULT_KEY).catch(() => ({}));
  const stored = got[VAULT_KEY];
  vault = Vault.from(stored?.vault, "square");
  stats = stored?.stats ?? {};

  ui = mountUi({
    onToggleEnabled: (on) => {
      settings.enabled = on;
      void saveSettings(settings);
      render();
    },
    onClear: () => {
      replies = [];
      vault = new Vault("square");
      stats = {};
      void persist();
    },
    onSettings: () => chrome.runtime.sendMessage({ type: "OPEN_OPTIONS" }),
  });
  render();
  listen();
  scheduleScan();
}

void init();
