"""offline multi-step planner for the anomaly queue.

it reads the sanitized page itself to decide the next action, so it needs no
memory between steps: every call re-reads which rows still need work. tasks can
chain several clauses, for example
"acknowledge low and medium anomalies, escalate every critical one, assign owners".
"""

import re
from dataclasses import dataclass, field
from typing import Optional

from .schemas import AgentAction, SanitizedContext

SEVERITIES = ("critical", "high", "medium", "low")
# subsystem name on a row -> keyword found in the engineer's role text
SUBSYSTEM_ROLE = {"attitude control": "gnc", "propulsion": "propulsion", "comms": "comms"}
_QUESTION = re.compile(r"how many|\bcount\b|\blist\b|\bwhich\b|\bwho\b|\?")
_CLAUSE_SPLIT = re.compile(r",|;|\bthen\b|\band then\b|\band (?=(?:acknowledge|ack|escalate|assign|tell|how))")


@dataclass
class Op:
    """one clause of the task: a verb applied to rows of some severities."""

    verb: str  # ack | escalate | assign | answer
    severities: list[str] = field(default_factory=list)  # empty means every severity
    status: Optional[str] = None  # answer only: open | acknowledged | escalated | unassigned


def _severities_in(text: str) -> list[str]:
    """severity words in a clause. 'non-critical' means everything but critical."""
    if "non-critical" in text or "not critical" in text:
        return [s for s in SEVERITIES if s != "critical"]
    return [s for s in SEVERITIES if s in text]


def parse_ops(task: str) -> list[Op]:
    """split a task into ordered operations. clauses without a known verb are ignored."""
    ops: list[Op] = []
    for clause in _CLAUSE_SPLIT.split(task.lower()):
        sev = _severities_in(clause)
        if _QUESTION.search(clause):
            status = next((s for s in ("acknowledged", "escalated", "unassigned") if s in clause), "open")
            ops.append(Op("answer", sev, status))
        elif re.search(r"\b(ack|acknowledge)\b", clause):
            ops.append(Op("ack", sev))
        elif "escalate" in clause:
            ops.append(Op("escalate", sev))
        elif "assign" in clause:
            ops.append(Op("assign", sev))
    return ops


def is_queue_task(task: str) -> bool:
    """true when the task needs the multi-row queue rather than the single-anomaly card."""
    t = task.lower()
    bulk = any(w in t for w in ("all ", "every", "each", "queue", "non-critical", "how many", "assign"))
    return bulk or (bool(_severities_in(t)) and bool(parse_ops(t)))


def describe(task: str) -> list[str]:
    """short human-readable plan lines for the side panel."""
    names = {"ack": "Acknowledge", "escalate": "Escalate", "assign": "Assign owners for", "answer": "Report count of"}
    lines = []
    for op in parse_ops(task):
        scope = " / ".join(op.severities) if op.severities else "all"
        lines.append(f"{names[op.verb]} {scope} anomalies" + (f" ({op.status})" if op.status else ""))
    return lines


def _read_rows(ctx: SanitizedContext) -> tuple[dict[str, dict], list[tuple[str, str]]]:
    """rows keyed by id (r1...) with severity/status/subsystem/owner text, plus the
    engineer roster as (name, role) pairs."""
    cells: dict[str, dict] = {}
    names: dict[str, str] = {}
    roles: dict[str, str] = {}
    for e in ctx.elements:
        sel = e.selector or ""
        m = re.search(r"#(sev|st|sub|owner|ack|esc)-(r\d+)\b", sel)
        if m:
            cells.setdefault(m.group(2), {})[m.group(1)] = (e.text or "").strip()
        m = re.search(r"#eng-(\d+)-(name|role)\b", sel)
        if m:
            (names if m.group(2) == "name" else roles)[m.group(1)] = (e.text or "").strip()
    roster = [(names[k], roles.get(k, "")) for k in sorted(names)]
    return cells, roster


def _row_ids(cells: dict[str, dict]) -> list[str]:
    """row ids in numeric order that have a severity cell."""
    return sorted((r for r, c in cells.items() if "sev" in c), key=lambda r: int(r[1:]))


def _matches(op: Op, row: dict) -> bool:
    """true when the row falls in the op's severity filter."""
    return not op.severities or row.get("sev", "").lower() in op.severities


def _answer(op: Op, cells: dict[str, dict]) -> str:
    """count rows for a question, e.g. how many critical anomalies are open."""
    n = 0
    for rid in _row_ids(cells):
        row = cells[rid]
        if not _matches(op, row):
            continue
        status = row.get("st", "Open").lower()
        if op.status == "open" and status != "escalated":
            n += 1
        elif op.status in ("acknowledged", "escalated") and status == op.status:
            n += 1
        elif op.status == "unassigned" and not row.get("owner"):
            n += 1
    scope = " / ".join(op.severities) if op.severities else "all"
    return f"{n} {scope} anomalies are {op.status}."


def next_step(ctx: SanitizedContext) -> Optional[tuple[AgentAction, str, bool, str]]:
    """return (action, reply, done, summary) for the queue page, or None when the
    current page has no queue rows (caller then navigates)."""
    cells, roster = _read_rows(ctx)
    rows = _row_ids(cells)
    if not rows:
        return None

    answers: list[str] = []
    for op in parse_ops(ctx.task):
        if op.verb == "answer":
            answers.append(_answer(op, cells))
            continue
        for rid in rows:
            row = cells[rid]
            if not _matches(op, row):
                continue
            status = row.get("st", "Open")
            if op.verb == "ack" and status == "Open" and row.get("ack"):
                return AgentAction(type="click", selector=f"#ack-{rid}", reason=f"ack {rid}"), "Acknowledging an anomaly.", False, ""
            if op.verb == "escalate" and status != "Escalated" and row.get("esc"):
                return AgentAction(type="click", selector=f"#esc-{rid}", reason=f"escalate {rid}"), "Escalating a critical anomaly.", False, ""
            if op.verb == "assign" and not row.get("owner"):
                key = SUBSYSTEM_ROLE.get(row.get("sub", "").lower())
                eng = next((n for n, r in roster if key and key in r.lower()), None)
                if eng:
                    return AgentAction(type="select", selector=f"#owner-{rid}", value=eng, reason=f"assign {rid}"), "Assigning the on-shift engineer.", False, ""

    summary = " ".join(answers) if answers else f"Finished '{ctx.task}' on the anomaly queue."
    return AgentAction(type="done", reason="task complete"), "All done.", True, summary
