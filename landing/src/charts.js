// hand-rolled svg charts. each returns an svg string sized by its viewBox, so
// css makes it responsive. colors come from css variables.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** round a max value up to a tidy axis ceiling */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

/** grouped bars per label. series: [{key,label,cls}] */
export function groupedBars(rows, series, { label }) {
  const W = 640, H = 240, L = 36, B = 28, T = 10;
  rows = rows.map((r) => ({ ...r, ...Object.fromEntries(series.map((s) => [s.key, Number(r[s.key]) || 0])) }));
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key]))));
  const gw = (W - L) / rows.length;
  const bw = Math.min(14, (gw - 6) / series.length);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    g += `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`;
  }
  rows.forEach((r, i) => {
    const cx = L + gw * i + gw / 2;
    series.forEach((s, j) => {
      const x = cx - (bw * series.length) / 2 + bw * j;
      const h = (H - T - B) * (r[s.key] / max);
      g += `<rect class="${s.cls}" x="${x}" y="${y(r[s.key])}" width="${bw - 1}" height="${Math.max(h, r[s.key] ? 2 : 0)}"><title>${esc(r.day)} · ${s.label}: ${r[s.key]}</title></rect>`;
    });
    if (i % Math.ceil(rows.length / 7) === 0) g += `<text class="tick" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(r.day.slice(5))}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}

/** horizontal bars with the label on the left and the value on the right */
export function hBars(items, { label, cls = "bar-ink" }) {
  const rowH = 30, W = 480, L = 112, R = 44;
  const max = Math.max(1, ...items.map((i) => i.value));
  const H = items.length * rowH + 4;
  let g = "";
  items.forEach((it, i) => {
    const y = i * rowH + 4;
    const w = ((W - L - R) * it.value) / max;
    g += `<text class="lab" x="${L - 10}" y="${y + 16}" text-anchor="end">${esc(it.label)}</text>
      <rect class="${cls}" x="${L}" y="${y + 4}" width="${Math.max(w, 2)}" height="16"><title>${esc(it.label)}: ${it.value}</title></rect>
      <text class="val" x="${L + w + 8}" y="${y + 16}">${it.value}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}

/** single line with dots; points: [{x label, y number}] */
export function line(points, { label, unit = "" }) {
  const W = 640, H = 220, L = 44, B = 26, T = 12, R = 10;
  if (!points.length) return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"></svg>`;
  const max = niceMax(Math.max(...points.map((p) => p.y)));
  const x = (i) => L + ((W - L - R) * i) / Math.max(1, points.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}${unit}</text>`;
  }
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.y)}`).join("");
  g += `<path class="ln" d="${d}"/>`;
  points.forEach((p, i) => (g += `<circle class="dot" cx="${x(i)}" cy="${y(p.y)}" r="3.5"><title>${esc(p.x)}: ${Math.round(p.y)}${unit}</title></circle>`));
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}
