"""server-side reasoning: NVIDIA NIM (OpenAI-compatible) with a local heuristic
planner as the offline path.

NIM hosts open-weights models behind an OpenAI-compatible API, which satisfies
the SIH26171 clause "any offline deployable (open-source/open-weights) model on
server side ... during SIH they can use cloud hosted version of these".
"""

import json
import os
import re

from openai import OpenAI

from .prompts import SYSTEM_PROMPT, build_user_prompt
from .schemas import AgentAction, SanitizedContext

_API_KEY = os.getenv("NIM_API_KEY", "")
_BASE_URL = os.getenv("NIM_BASE_URL", "https://integrate.api.nvidia.com/v1")
_MODEL = os.getenv("NIM_MODEL", "meta/llama-3.1-70b-instruct")

_client: OpenAI | None = None


def _nim_available() -> bool:
    """true only when a real key is configured."""
    return bool(_API_KEY) and _API_KEY != "nvapi-REPLACE_ME"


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


def _heuristic_action(ctx: SanitizedContext) -> AgentAction:
    """deterministic offline planner: match task intent to a button element."""
    task = ctx.task.lower()
    buttons = [e for e in ctx.elements if e.role == "button" and e.selector]

    # keyword -> preferred button text
    intents = [
        (["escalate"], "escalate"),
        (["acknowledge", "ack"], "acknowledge"),
        (["submit", "file", "send"], "submit"),
        (["report", "generate"], "report"),
    ]
    for keywords, target in intents:
        if any(k in task for k in keywords):
            for b in buttons:
                if target in (b.text or "").lower():
                    return AgentAction(
                        type="click",
                        selector=b.selector,
                        reason=f"matched task intent '{target}' to button",
                    )

    if buttons:
        return AgentAction(
            type="click", selector=buttons[0].selector, reason="default: first actionable button"
        )
    return AgentAction(type="scroll", reason="no actionable element found; scrolling")


def plan_action(ctx: SanitizedContext) -> tuple[AgentAction, str]:
    """return (action, engine). uses NIM when configured, else the heuristic."""
    if not _nim_available():
        return _heuristic_action(ctx), "heuristic"

    try:
        resp = _get_client().chat.completions.create(
            model=_MODEL,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": build_user_prompt(ctx)},
            ],
            temperature=0.1,
            max_tokens=300,
        )
        raw = resp.choices[0].message.content or ""
        data = _extract_json(raw)
        return AgentAction(**data), "nim"
    except Exception as exc:  # noqa: BLE001 - surface reason, fall back for demo continuity
        action = _heuristic_action(ctx)
        action.reason = f"nim error ({exc}); used heuristic"
        print(f"[nim] error, fell back to heuristic: {exc}")
        return action, "heuristic-fallback"
