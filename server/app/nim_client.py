"""server-side reasoning: NVIDIA NIM (OpenAI-compatible) with a local heuristic
planner as the offline path.

NIM hosts open-weights models behind an OpenAI-compatible API, which satisfies
the SIH26171 clause "any offline deployable (open-source/open-weights) model on
server side ... during SIH they can use cloud hosted version of these".
"""

import json
import os
import re
import time

from openai import OpenAI

from . import planner
from .prompts import SYSTEM_PROMPT, build_user_prompt
from .schemas import AgentAction, SanitizedContext

_API_KEY = os.getenv("NIM_API_KEY", "")
_BASE_URL = os.getenv("NIM_BASE_URL", "https://integrate.api.nvidia.com/v1")
_MODEL = os.getenv("NIM_MODEL", "openai/gpt-oss-20b")

_client: OpenAI | None = None

# after a hard failure (retired model, bad key) skip NIM for a while instead of
# paying a failed round-trip on every step. the message is shown by /health.
_COOLDOWN_S = 300
_down_until = 0.0
last_error = ""


def _nim_available() -> bool:
    """true only when a real key is configured and NIM is not in cooldown."""
    return bool(_API_KEY) and _API_KEY != "nvapi-REPLACE_ME" and time.time() >= _down_until


def _get_client() -> OpenAI:
    global _client
    if _client is None:
        _client = OpenAI(api_key=_API_KEY, base_url=_BASE_URL)
    return _client


def _extract_json(text: str) -> dict:
    """pull the first json object out of a model response."""
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        raise ValueError(f"no json in model output: {text[:200]}")
    return json.loads(match.group(0))


# ---------------------------------------------------------------------------
# offline heuristic: a small deterministic state machine so the multi-step demo
# works without NIM. it navigates pages and finishes with a summary.
# ---------------------------------------------------------------------------


def _find(elements, role: str, *keywords: str):
    """first element of a role whose text contains any keyword (and has a selector)."""
    for e in elements:
        text = (e.text or "").lower()
        if e.role == role and e.selector and any(k in text for k in keywords):
            return e
    return None


def _find_selector(elements, role: str, needle: str):
    """first element of a role whose selector contains a substring."""
    for e in elements:
        if e.role == role and e.selector and needle in e.selector:
            return e
    return None


def _heuristic(ctx: SanitizedContext) -> tuple[AgentAction, str, bool, str]:
    """return (action, reply, done, summary). deterministic multi-step planner."""
    task = ctx.task.lower()
    url = ctx.url.lower()
    reasons = " ".join((h.reason or "") for h in ctx.history).lower()
    steps = len(ctx.history) + 1

    on_reports = "reports" in url
    on_personnel = "personnel" in url
    on_queue = "queue" in url
    on_overview = not on_reports and not on_personnel and not on_queue

    def summary() -> str:
        return f"Completed '{ctx.task}' in {steps} steps across the console."

    # 0. multi-row tasks run on the anomaly queue; the planner reads row state
    if planner.is_queue_task(ctx.task):
        step = planner.next_step(ctx)
        if step and not (step[2] and any(k in task for k in ("report", "file", "submit"))):
            return step
        if step is None:
            link = _find(ctx.elements, "link", "anomalies")
            if link:
                return AgentAction(type="click", selector=link.selector, reason="open queue"), "Opening the Anomaly Queue.", False, ""

    # 1. primary action on the overview page
    if on_overview:
        if "escalate" in task and "escalate" not in reasons:
            b = _find(ctx.elements, "button", "escalate")
            if b:
                return AgentAction(type="click", selector=b.selector, reason="escalate anomaly"), "Escalating the anomaly.", False, ""
        if ("acknowledge" in task or "ack" in task) and "acknowledge" not in reasons:
            b = _find(ctx.elements, "button", "acknowledge")
            if b:
                return AgentAction(type="click", selector=b.selector, reason="acknowledge anomaly"), "Acknowledging the anomaly.", False, ""

    # 2. visit personnel if the task needs it and we have not been there
    needs_personnel = any(k in task for k in ["personnel", "engineer", "badge", "roster", "clearance", "on-call", "gnc", "holder"])
    visited_personnel = any("personnel" in h.url for h in ctx.history) or on_personnel
    if needs_personnel and not visited_personnel and not on_reports:
        link = _find(ctx.elements, "link", "personnel")
        if link:
            return AgentAction(type="click", selector=link.selector, reason="open personnel"), "Opening the Personnel roster.", False, ""

    # 3. go to reports if the task needs a report and we are not there yet
    needs_report = any(k in task for k in ["report", "file", "submit", "notify", "draft"])
    if needs_report and not on_reports:
        link = _find(ctx.elements, "link", "report")
        if link:
            return AgentAction(type="click", selector=link.selector, reason="open reports"), "Opening the Reports page.", False, ""

    # 4. on the reports page: fill the description, then submit, then done
    if on_reports:
        desc = _find_selector(ctx.elements, "input", "description")
        if desc and "typed:desc" not in reasons:
            note = "Torque drift on reaction wheel #3 — see anomaly ANOM-4471. Attitude control review requested."
            return AgentAction(type="type", selector=desc.selector, value=note, reason="typed:desc"), "Filling in the report description.", False, ""
        submit = _find(ctx.elements, "button", "submit")
        if submit and "submit" not in reasons:
            return AgentAction(type="click", selector=submit.selector, reason="submit report"), "Submitting the report.", False, ""
        return AgentAction(type="done", reason="task complete"), "All done — the report is filed.", True, summary()

    # 5. nothing left to do on this page
    if needs_report or needs_personnel:
        # keep moving toward reports as the terminal page
        link = _find(ctx.elements, "link", "report")
        if link:
            return AgentAction(type="click", selector=link.selector, reason="open reports"), "Heading to the Reports page.", False, ""
    return AgentAction(type="done", reason="task complete"), "Task complete.", True, summary()


# keywords that the deterministic planner already handles well. for these we skip
# the (slow) model round-trip entirely and only fall back to NIM for open-ended
# requests the heuristic can't map.
_KNOWN_INTENTS = (
    "escalate", "acknowledge", "ack", "report", "file", "submit", "notify",
    "badge", "clearance", "personnel", "roster", "anomaly", "engineer", "gnc", "drift",
    "assign", "how many", "every", "queue", "critical",
)


def _intent_known(task: str) -> bool:
    """true when the deterministic planner can handle this task without the model."""
    t = task.lower()
    return any(k in t for k in _KNOWN_INTENTS)


def plan_action(ctx: SanitizedContext) -> tuple[AgentAction, str, str, bool, str]:
    """return (action, engine, reply, done, summary).

    fast path: recognized operations run on the deterministic state machine (no
    network). slow path: only genuinely open-ended tasks call NIM.
    """
    if _intent_known(ctx.task) or not _nim_available():
        action, reply, done, summary = _heuristic(ctx)
        return action, "heuristic", reply, done, summary

    try:
        resp = _get_client().chat.completions.create(
            model=_MODEL,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": build_user_prompt(ctx)},
            ],
            temperature=0.1,
            max_tokens=400,
        )
        raw = resp.choices[0].message.content or ""
        data = _extract_json(raw)
        action_data = data.get("action", data)
        action = AgentAction(**action_data)
        reply = data.get("reply", "") or "Working on it."
        done = bool(data.get("done")) or action.type == "done"
        summary = data.get("summary", "") or ("Task complete." if done else "")
        return action, "nim", reply, done, summary
    except Exception as exc:  # noqa: BLE001 - surface reason, fall back for demo continuity
        global _down_until, last_error
        last_error = str(exc)[:200]
        if getattr(exc, "status_code", 0) in (401, 403, 404, 410):
            _down_until = time.time() + _COOLDOWN_S
        action, reply, done, summary = _heuristic(ctx)
        action.reason = f"nim error ({exc}); used heuristic"
        print(f"[nim] error, fell back to heuristic: {exc}")
        return action, "heuristic-fallback", reply, done, summary
