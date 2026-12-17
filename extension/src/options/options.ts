// settings page for the chat shield, with a live preview that runs the engine locally.

import { redactText, Vault } from "@redact/core";
import { originOf } from "../privacy/shield";
import { engineOptions, loadSettings, saveSettings, SUPPORTED_SITES, type ShieldSettings } from "../chatshield/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

let settings: ShieldSettings;

function fill() {
  for (const k of ["enabled", "confirmBeforeSend", "partialNumbers", "blockUnsupported"] as const) $<HTMLInputElement>(k).checked = settings[k];
  $<HTMLSelectElement>("profile").value = settings.profile;
  $<HTMLTextAreaElement>("denyList").value = settings.denyList.join("\n");
  $<HTMLTextAreaElement>("allowList").value = settings.allowList.join("\n");
}

async function save() {
  settings = {
    ...settings,
    enabled: $<HTMLInputElement>("enabled").checked,
    confirmBeforeSend: $<HTMLInputElement>("confirmBeforeSend").checked,
    partialNumbers: $<HTMLInputElement>("partialNumbers").checked,
    blockUnsupported: $<HTMLInputElement>("blockUnsupported").checked,
    profile: $<HTMLSelectElement>("profile").value as ShieldSettings["profile"],
    denyList: lines($<HTMLTextAreaElement>("denyList").value),
    allowList: lines($<HTMLTextAreaElement>("allowList").value),
  };
  await saveSettings(settings);
  $("saved").textContent = "Saved.";
  setTimeout(() => ($("saved").textContent = ""), 1500);
  preview();
}

function preview() {
  const res = redactText($<HTMLTextAreaElement>("try").value, { ...engineOptions(settings), vault: new Vault("square") });
  $("tryOut").innerHTML = esc(res.text).replace(/\[[A-Z_]+_\d+\]/g, (t) => `<span class="tok">${t}</span>`);
  $("tryTable").innerHTML = res.replacements.length
    ? `<tr><th>Found</th><th>Type</th><th>Sent as</th><th>Why</th></tr>` +
      res.replacements.map((r) => `<tr><td>${esc(r.original)}</td><td>${r.type}</td><td>${esc(r.replacement)}</td><td>${esc(r.reason)}</td></tr>`).join("")
    : "";
}

(async () => {
  settings = await loadSettings();
  $("sites").innerHTML = SUPPORTED_SITES.map((s) => `<span>${esc(s.name)}</span>`).join("");
  fill();
  preview();
  for (const id of ["enabled", "confirmBeforeSend", "partialNumbers", "blockUnsupported", "profile"]) $(id).addEventListener("change", save);
  for (const id of ["denyList", "allowList"]) $(id).addEventListener("change", save);
  $("try").addEventListener("input", preview);

  // browser agent outbound allowlist (stored as origins; invalid lines are dropped)
  const { agentAllowedOrigins } = await chrome.storage.local.get("agentAllowedOrigins");
  $<HTMLTextAreaElement>("agentOrigins").value = (agentAllowedOrigins || []).join("\n");
  $("agentOrigins").addEventListener("change", async () => {
    const list = [...new Set(lines($<HTMLTextAreaElement>("agentOrigins").value).map((l) => originOf(l)).filter(Boolean))];
    $<HTMLTextAreaElement>("agentOrigins").value = list.join("\n");
    await chrome.storage.local.set({ agentAllowedOrigins: list });
  });
})();
