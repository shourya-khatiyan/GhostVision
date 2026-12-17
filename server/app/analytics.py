"""run analytics: a small sqlite store plus the summary the dashboard reads.

two kinds of rows:
- calls: one per /agent/act request (what the server saw and how long it took)
- runs: one per finished task, reported by the side panel (what the device did)
only counts, timings and placeholder TYPES are stored. no page text is kept here.
"""

import json
import os
import re
import sqlite3
import threading
import time
from collections import Counter
from pathlib import Path

_DB_PATH = Path(os.getenv("GV_ANALYTICS_DB", Path(__file__).resolve().parent.parent / "data" / "analytics.db"))
_LOCK = threading.Lock()
_PLACEHOLDER = re.compile(r"<([A-Z_]+?)_\d+>")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS calls (
  ts REAL, mode TEXT, step INTEGER, engine TEXT, latency_ms REAL,
  elements INTEGER, leaked INTEGER, placeholders TEXT, action TEXT
);
CREATE TABLE IF NOT EXISTS runs (
  ts REAL, task TEXT, mode TEXT, steps INTEGER, done INTEGER, e2e_ms REAL,
  pii_detected INTEGER, redacted INTEGER, allowed INTEGER, leaked INTEGER, backend TEXT
);
"""


def _conn() -> sqlite3.Connection:
    """open the database, creating the folder and tables on first use."""
    _DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(_DB_PATH)
    con.row_factory = sqlite3.Row
    con.executescript(_SCHEMA)
    return con


def placeholder_counts(elements: list[dict]) -> dict[str, int]:
    """count placeholder types (PERSON, EMAIL, ...) across element texts."""
    counts: Counter = Counter()
    for e in elements:
        counts.update(_PLACEHOLDER.findall(e.get("text", "")))
    return dict(counts)


def record_call(*, mode: str, step: int, engine: str, latency_ms: float, elements: int,
                leaked: int, placeholders: dict[str, int], action: str) -> None:
    """store one server call."""
    with _LOCK, _conn() as con:
        con.execute(
            "INSERT INTO calls VALUES (?,?,?,?,?,?,?,?,?)",
            (time.time(), mode, step, engine, latency_ms, elements, leaked, json.dumps(placeholders), action),
        )


def record_run(run: dict) -> None:
    """store one finished task run reported by the device."""
    with _LOCK, _conn() as con:
        con.execute(
            "INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (
                time.time(),
                str(run.get("task", ""))[:200],
                "off" if run.get("mode") == "off" else "on",
                int(run.get("steps", 0)),
                int(bool(run.get("done"))),
                float(run.get("e2e_ms", 0)),
                int(run.get("pii_detected", 0)),
                int(run.get("redacted", 0)),
                int(run.get("allowed", 0)),
                int(run.get("leaked", 0)),
                str(run.get("backend", "none"))[:32],
            ),
        )


def clear() -> None:
    """delete all analytics rows."""
    with _LOCK, _conn() as con:
        con.executescript("DELETE FROM calls; DELETE FROM runs;")


def _percentile(values: list[float], p: float) -> float:
    """nearest-rank percentile; 0 for an empty list."""
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(p * (len(ordered) - 1))))]


def summary() -> dict:
    """everything the dashboard needs in one object."""
    with _LOCK, _conn() as con:
        calls = [dict(r) for r in con.execute("SELECT * FROM calls ORDER BY ts")]
        runs = [dict(r) for r in con.execute("SELECT * FROM runs ORDER BY ts")]

    types: Counter = Counter()
    for c in calls:
        types.update(json.loads(c["placeholders"] or "{}"))

    on_runs = [r for r in runs if r["mode"] == "on"]
    off_runs = [r for r in runs if r["mode"] == "off"]
    lat = [r["e2e_ms"] for r in runs if r["e2e_ms"] > 0]

    by_day: dict[str, dict] = {}
    for r in runs:
        day = time.strftime("%Y-%m-%d", time.localtime(r["ts"]))
        d = by_day.setdefault(day, {"day": day, "runs": 0, "redacted": 0, "leaked": 0})
        d["runs"] += 1
        d["redacted"] += r["redacted"]
        d["leaked"] += r["leaked"]

    return {
        "totals": {
            "runs": len(runs),
            "calls": len(calls),
            "pii_detected": sum(r["pii_detected"] for r in runs),
            "redacted": sum(r["redacted"] for r in runs),
            "leaked_firewall_on": sum(r["leaked"] for r in on_runs),
            "leaked_firewall_off": sum(r["leaked"] for r in off_runs),
            "completed": sum(r["done"] for r in runs),
        },
        "latency_ms": {"p50": _percentile(lat, 0.5), "p95": _percentile(lat, 0.95)},
        "by_day": sorted(by_day.values(), key=lambda d: d["day"]),
        "pii_types": [{"type": k, "count": v} for k, v in types.most_common()],
        "engines": [{"engine": k, "count": v} for k, v in Counter(c["engine"] for c in calls).most_common()],
        "actions": [{"action": k, "count": v} for k, v in Counter(c["action"] for c in calls).most_common()],
        "recent_runs": [
            {k: r[k] for k in ("ts", "task", "mode", "steps", "done", "e2e_ms", "redacted", "leaked")}
            for r in reversed(runs[-12:])
        ],
        "sample": False,
    }
