"""offline checks for the queue planner and analytics. run: .venv/Scripts/python.exe test_planner.py
simulates the sandbox queue page: build a sanitized context from row state, apply
the planned action to the state, repeat until the planner says done."""

import os
import tempfile

os.environ["GV_ANALYTICS_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")

from app import analytics  # noqa: E402
from app.planner import describe, next_step, parse_ops  # noqa: E402
from app.schemas import SanitizedContext  # noqa: E402

ROWS = {
    "r1": ("Attitude Control", "Medium"), "r2": ("Propulsion", "High"), "r3": ("Comms", "Low"),
    "r4": ("Power", "Critical"), "r5": ("Attitude Control", "Critical"),
}
ROSTER = [("<PERSON_1>", "GNC Engineer"), ("<PERSON_2>", "Propulsion Engineer"), ("<PERSON_3>", "Comms Engineer")]
RECT = {"x": 0, "y": 0, "width": 10, "height": 10}


def ctx_for(task, state):
    els = []

    def add(sel, text, role="text"):
        els.append({"id": f"e{len(els)}", "text": text, "rect": RECT, "selector": sel, "role": role})

    for rid, (sub, sev) in ROWS.items():
        s = state[rid]
        add(f"#sub-{rid}", sub)
        add(f"#sev-{rid}", sev)
        add(f"#st-{rid}", s["status"])
        add(f"#owner-{rid}", s["owner"], "input")
        add(f"#ack-{rid}", "Acknowledge", "button")
        add(f"#esc-{rid}", "Escalate", "button")
    for i, (n, r) in enumerate(ROSTER, 1):
        add(f"#eng-{i}-name", n)
        add(f"#eng-{i}-role", r)
    return SanitizedContext(task=task, url="http://x/queue.html", viewport={}, elements=els)


def run(task):
    state = {r: {"status": "Open", "owner": ""} for r in ROWS}
    for _ in range(30):
        action, _reply, done, summary = next_step(ctx_for(task, state))
        if done:
            return state, summary
        rid = action.selector.split("-")[-1]
        if action.selector.startswith("#ack-"):
            state[rid]["status"] = "Acknowledged"
        elif action.selector.startswith("#esc-"):
            state[rid]["status"] = "Escalated"
        else:
            state[rid]["owner"] = action.value
    raise AssertionError("planner did not finish")


def main():
    st, _ = run("acknowledge all low and medium anomalies")
    assert [st[r]["status"] for r in ROWS] == ["Acknowledged", "Open", "Acknowledged", "Open", "Open"], st

    st, _ = run("escalate every critical anomaly")
    assert [st[r]["status"] for r in ROWS] == ["Open", "Open", "Open", "Escalated", "Escalated"], st

    st, _ = run("assign each open anomaly to the engineer for its subsystem")
    owners = [st[r]["owner"] for r in ROWS]
    assert owners == ["<PERSON_1>", "<PERSON_2>", "<PERSON_3>", "", "<PERSON_1>"], owners  # Power has no engineer

    st, summary = run("escalate critical anomalies, then how many critical anomalies are escalated?")
    assert summary == "2 critical anomalies are escalated.", summary

    st, summary = run("how many critical anomalies are open?")
    assert summary == "2 critical anomalies are open.", summary

    assert [o.verb for o in parse_ops("acknowledge low, escalate critical and assign owners")] == ["ack", "escalate", "assign"]
    assert describe("escalate critical")[0].startswith("Escalate critical")

    analytics.record_call(mode="on", step=1, engine="heuristic", latency_ms=12, elements=5, leaked=0,
                          placeholders=analytics.placeholder_counts([{"text": "<PERSON_1> <EMAIL_2> <PERSON_1>"}]), action="click")
    analytics.record_run({"task": "t", "mode": "on", "steps": 3, "done": True, "e2e_ms": 900, "pii_detected": 4, "redacted": 4, "leaked": 0})
    s = analytics.summary()
    assert s["totals"]["runs"] == 1 and s["totals"]["redacted"] == 4, s["totals"]
    assert {"type": "PERSON", "count": 2} in s["pii_types"], s["pii_types"]
    print("PASS: planner + analytics")


if __name__ == "__main__":
    main()
