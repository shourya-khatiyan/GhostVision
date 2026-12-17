// chat shield settings, stored in chrome.storage.sync so they follow the user.

import type { Action, Profile } from "@redact/core";

export interface ShieldSettings {
  enabled: boolean;
  profile: Profile;
  /** mask, then wait for the user to press send again (safer, lets them review) */
  confirmBeforeSend: boolean;
  /** keep the last 4 digits of cards and accounts instead of a placeholder */
  partialNumbers: boolean;
  denyList: string[];
  allowList: string[];
  /** refuse to upload files that cannot be checked (e.g. zip, video) */
  blockUnsupported: boolean;
}

export const DEFAULTS: ShieldSettings = {
  enabled: true,
  profile: "balanced",
  confirmBeforeSend: true,
  partialNumbers: false,
  denyList: [],
  allowList: [],
  blockUnsupported: false,
};

export const SUPPORTED_SITES = [
  { name: "ChatGPT", match: "chatgpt.com" },
  { name: "ChatGPT (legacy)", match: "chat.openai.com" },
  { name: "Claude", match: "claude.ai" },
  { name: "Gemini", match: "gemini.google.com" },
  { name: "Microsoft Copilot", match: "copilot.microsoft.com" },
  { name: "Perplexity", match: "www.perplexity.ai" },
  { name: "DeepSeek", match: "chat.deepseek.com" },
  { name: "Mistral Le Chat", match: "chat.mistral.ai" },
  { name: "REDACT demo chatbot", match: "localhost:5180/chat.html" },
];

export async function loadSettings(): Promise<ShieldSettings> {
  const { chatShield } = await chrome.storage.sync.get("chatShield");
  return { ...DEFAULTS, ...(chatShield || {}) };
}

export async function saveSettings(s: ShieldSettings): Promise<void> {
  await chrome.storage.sync.set({ chatShield: s });
}

/** engine options derived from the settings */
export function engineOptions(s: ShieldSettings) {
  const overrides: Record<string, Action> = s.partialNumbers ? { CARD: "partial", BANK_ACCOUNT: "partial" } : {};
  return { profile: s.profile, denyList: s.denyList, allowList: s.allowList, overrides };
}
