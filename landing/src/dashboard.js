// renders the analytics dashboard into an element. compact = landing page
// version (KPIs + two charts); full = dashboard page (adds latency, engines,
// actions and the recent-runs table).

import { apiBase, loadSummary } from "./data.js";
import { groupedBars, hBars, line } from "./charts.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (Number(n) || 0).toLocaleString("en-IN");

/** one big number with a caption; tone colors the figure */
function kpi(value, caption, tone = "") {
  return `<div class="kpi"><div class="kpi-n ${tone}">${value}</div><div class="kpi-c">${caption}</div></div>`;
}

function render(el, s, compact) {
  const t = s.totals;
  const source = s.sample
    ? `<span class="src sample">Sample data</span> ${esc(s.sample_reason)}. Run a task in the extension to see your own numbers.`
    : `<span class="src live">Live</span> from ${esc(apiBase())}`;

  const kpis =
    kpi(fmt(t.runs), `runs · ${fmt(t.completed)} completed`) +
    kpi(fmt(t.redacted), "sensitive values redacted on device") +
    kpi(fmt(t.leaked_firewall_on), "leaked with the firewall on", t.leaked_firewall_on ? "risk" : "safe") +
    kpi(fmt(t.leaked_firewall_off), "exposed with it off (demo contrast)", t.leaked_firewall_off ? "risk" : "") +
    kpi(`${Math.round(s.latency_ms.p50)}<small> ms</small>`, `median run · p95 ${Math.round(s.latency_ms.p95)} ms`);

  const daily = groupedBars(
    s.by_day,
    [{ key: "redacted", label: "Redacted", cls: "bar-safe" }, { key: "leaked", label: "Leaked", cls: "bar-risk" }],
    { label: "Redacted and leaked values per day" }
  );
  const types = hBars(s.pii_types.slice(0, 7).map((p) => ({ label: p.type, value: Number(p.count) || 0 })), { label: "Redactions by data type" });

  let html = `<p class="src-line">${source}</p><div class="kpis">${kpis}</div>
    <div class="charts ${compact ? "two" : ""}">
      <figure><figcaption>Redacted vs leaked, per day<span class="key"><i class="bar-safe"></i>redacted <i class="bar-risk"></i>leaked</span></figcaption>${daily}</figure>
      <figure><figcaption>What gets redacted</figcaption>${types}</figure>`;

  if (!compact) {
    const runs = [...s.recent_runs].reverse();
    html += `<figure><figcaption>End-to-end time per run (ms, oldest to newest)</figcaption>${line(
      runs.map((r) => ({ x: r.task, y: Number(r.e2e_ms) || 0 })), { label: "Run latency" })}</figure>
      <figure><figcaption>Who planned each step</figcaption>${hBars(s.engines.map((e) => ({ label: e.engine, value: Number(e.count) || 0 })), { label: "Server calls by planner", cls: "bar-ink" })}
      <figcaption class="sub">Action types</figcaption>${hBars(s.actions.map((a) => ({ label: a.action, value: Number(a.count) || 0 })), { label: "Actions by type", cls: "bar-ink" })}</figure>`;
  }
  html += "</div>";

  if (!compact) {
    html += `<h3 class="tbl-h">Recent runs</h3><div class="tbl-wrap"><table><thead><tr><th>When</th><th>Task</th><th>Firewall</th><th>Steps</th><th>Time</th><th>Redacted</th><th>Leaked</th></tr></thead><tbody>${s.recent_runs
      .map(
        (r) => `<tr><td>${new Date(r.ts * 1000).toLocaleString()}</td><td>${esc(r.task)}</td><td><span class="fw ${r.mode === "off" ? "off" : "on"}">${r.mode === "off" ? "off" : "on"}</span></td><td>${fmt(r.steps)}</td><td>${fmt(Math.round(r.e2e_ms))} ms</td><td>${fmt(r.redacted)}</td><td class="${r.leaked ? "risk" : ""}">${fmt(r.leaked)}</td></tr>`
      )
      .join("")}</tbody></table></div>`;
  }
  el.innerHTML = html;
}

/** load + draw, then refresh every 5 s while the tab is visible */
export async function mountDashboard(el, { compact = false } = {}) {
  // redraw only when the numbers change, so the entrance animation does not replay every 5 s
  let last = "";
  const draw = async () => {
    const s = await loadSummary();
    const key = JSON.stringify(s);
    if (key !== last) { last = key; render(el, s, compact); }
  };
  await draw();
  setInterval(() => !document.hidden && draw(), 5000);
}
