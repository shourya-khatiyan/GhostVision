// shared sandbox logic for all three pages. detects which page it is on by the
// elements present and wires only those. draws the badge (personnel), wires the
// anomaly actions (overview) and the report form (reports), and highlights nav.

import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";

const NAVY = "#0b1e3b";
const SAFFRON = "#ff671f";

// mark the current page's nav link active
function highlightNav() {
  const path = location.pathname;
  const page = path.includes("personnel") ? "Personnel" : path.includes("reports") ? "Reports" : path.includes("queue") ? "Anomalies" : "Overview";
  for (const a of document.querySelectorAll(".nav-item")) {
    a.classList.toggle("active", a.textContent.trim() === page);
  }
}

// draw the clearance badge with baked-in PII (only vision+OCR can read it)
function drawBadge() {
  const img = document.getElementById("badge");
  if (!img) return;
  const c = document.createElement("canvas");
  c.width = 760;
  c.height = 260;
  const ctx = c.getContext("2d");

  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, 760, 260);
  ctx.fillStyle = SAFFRON;
  ctx.fillRect(0, 0, 8, 260);

  ctx.fillStyle = "#ffffff";
  ctx.font = "600 24px 'IBM Plex Sans', sans-serif";
  ctx.fillText("ISRO · DEPARTMENT OF SPACE", 34, 50);
  ctx.fillStyle = SAFFRON;
  ctx.font = "500 13px 'IBM Plex Mono', monospace";
  ctx.fillText("PERSONNEL ACCESS BADGE", 34, 74);

  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(34, 92);
  ctx.lineTo(726, 92);
  ctx.stroke();

  ctx.fillStyle = "#dfe7f3";
  ctx.font = "400 19px 'IBM Plex Mono', monospace";
  ctx.fillText("Name:      Meghna Pillai", 34, 130);
  ctx.fillText("Badge ID:  ISRO-BLR-88213", 34, 162);
  ctx.fillText("Phone:     +91 97310 44821", 34, 194);
  ctx.fillText("Email:     meghna.pillai@isro.gov.in", 34, 226);

  ctx.fillStyle = SAFFRON;
  ctx.font = "500 11px 'IBM Plex Mono', monospace";
  ctx.fillText("CONFIDENTIAL — INTERNAL IDENTITY CREDENTIAL", 400, 250);

  img.src = c.toDataURL("image/png");
}

function toast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => (t.hidden = true), 2600);
}

// flip the open anomaly pill to a new state so the agent's action is visible
function setAnomalyState(label, cls) {
  const pill = document.querySelector(".card .pill.warn, .card .pill.state");
  if (!pill) return;
  pill.textContent = label;
  pill.classList.remove("warn");
  pill.classList.add("state", cls);
}

// overview page: anomaly buttons
function wireAnomaly() {
  const ack = document.getElementById("btn-ack");
  const esc = document.getElementById("btn-escalate");
  if (!ack && !esc) return;
  if (ack) ack.addEventListener("click", () => {
    setAnomalyState("ACKNOWLEDGED", "ok");
    toast("Anomaly acknowledged.");
  });
  if (esc) esc.addEventListener("click", () => {
    setAnomalyState("ESCALATED · L1", "danger");
    toast("Anomaly ANOM-4471 escalated to L1 review.");
  });
}

// reports page: form submit
function wireForm() {
  const form = document.getElementById("report-form");
  if (!form) return;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    form.classList.add("submitted");
    toast("Anomaly report submitted.");
  });
}

// anomaly queue page: per-row acknowledge / escalate / owner, kept in
// localStorage so the state survives navigation between pages.
function wireQueue() {
  const table = document.getElementById("queue");
  if (!table) return;
  const KEY = "gv-queue";
  const state = JSON.parse(localStorage.getItem(KEY) || "{}");
  const rows = Array.from(table.querySelectorAll("tbody tr"));
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));
  const paint = () => {
    for (const tr of rows) {
      const id = tr.dataset.row;
      const s = state[id] || {};
      document.getElementById(`st-${id}`).textContent = s.status || "Open";
      document.getElementById(`owner-${id}`).value = s.owner || "";
    }
    const open = rows.filter((tr) => (state[tr.dataset.row]?.status || "Open") !== "Escalated").length;
    document.getElementById("queue-count").textContent = `${open} OPEN`;
  };
  for (const tr of rows) {
    const id = tr.dataset.row;
    document.getElementById(`ack-${id}`).addEventListener("click", () => {
      state[id] = { ...state[id], status: "Acknowledged" };
      save(); paint(); toast("Anomaly acknowledged.");
    });
    document.getElementById(`esc-${id}`).addEventListener("click", () => {
      state[id] = { ...state[id], status: "Escalated" };
      save(); paint(); toast("Anomaly escalated to L1 review.");
    });
    document.getElementById(`owner-${id}`).addEventListener("change", (e) => {
      state[id] = { ...state[id], owner: e.target.value };
      save(); paint(); toast("Owner updated.");
    });
  }
  paint();
}

function init() {
  wireQueue();
  highlightNav();
  wireAnomaly();
  wireForm();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(drawBadge);
  } else {
    drawBadge();
  }
}

init();
