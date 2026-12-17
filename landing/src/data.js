// loads the analytics summary from the REDACT server. when the server is
// down or has no runs yet it returns clearly labelled sample data instead.

const DEFAULT_API = "http://127.0.0.1:8000";

/** server base url, overridable with ?server=... or localStorage.gvServer */
export function apiBase() {
  const q = new URLSearchParams(location.search).get("server");
  const url = (q || localStorage.getItem("gvServer") || DEFAULT_API).replace(/\/$/, "");
  // only loopback servers are allowed, so a crafted link cannot point the page elsewhere
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url) ? url : DEFAULT_API;
}

/** small seeded random so the sample data looks the same on every load */
function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** 14 days of invented runs. only ever shown with a "sample data" label. */
export function sampleSummary(reason) {
  const rnd = seeded(42);
  const now = Date.now();
  const by_day = [];
  for (let i = 13; i >= 0; i--) {
    const day = new Date(now - i * 864e5).toISOString().slice(0, 10);
    const runs = 3 + Math.floor(rnd() * 9);
    by_day.push({ day, runs, redacted: runs * (6 + Math.floor(rnd() * 5)), leaked: rnd() > 0.82 ? 4 + Math.floor(rnd() * 6) : 0 });
  }
  const recent_runs = Array.from({ length: 12 }, (_, i) => ({
    ts: now / 1000 - i * 5400,
    task: ["Triage the whole queue", "Escalate + file report", "How many critical anomalies are open?", "Notify GNC engineer"][i % 4],
    mode: i === 5 ? "off" : "on",
    steps: 3 + (i % 6),
    done: 1,
    e2e_ms: 700 + Math.floor(rnd() * 900),
    redacted: 8 + Math.floor(rnd() * 18),
    leaked: i === 5 ? 9 : 0,
  }));
  const sum = (k) => by_day.reduce((a, d) => a + d[k], 0);
  return {
    sample: true,
    sample_reason: reason,
    totals: {
      runs: sum("runs"),
      calls: sum("runs") * 5,
      pii_detected: sum("redacted") + sum("leaked"),
      redacted: sum("redacted"),
      leaked_firewall_on: 0,
      leaked_firewall_off: sum("leaked"),
      completed: sum("runs"),
    },
    latency_ms: { p50: 1010, p95: 1520 },
    by_day,
    pii_types: [
      { type: "PERSON", count: 214 }, { type: "EMAIL", count: 168 }, { type: "PHONE", count: 131 },
      { type: "TICKET_ID", count: 96 }, { type: "SECRET", count: 54 }, { type: "OTP", count: 54 }, { type: "IMAGE_PII", count: 41 },
    ],
    engines: [{ engine: "heuristic", count: 402 }, { engine: "nim", count: 76 }],
    actions: [{ action: "click", count: 301 }, { action: "type", count: 88 }, { action: "select", count: 61 }, { action: "done", count: 28 }],
    recent_runs,
  };
}

/** live summary, or labelled sample data when the server is unreachable or empty */
export async function loadSummary() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(`${apiBase()}/analytics/summary`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(`server ${res.status}`);
    const data = await res.json();
    if (!data.totals.runs) return sampleSummary("the server has no recorded runs yet");
    return data;
  } catch {
    return sampleSummary("the REDACT server is not reachable");
  }
}
