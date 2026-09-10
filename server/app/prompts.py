"""prompt construction for the server-side reasoning model.

the model is told about the redaction scheme (placeholders) so it can reason
over relationships without ever seeing real values, exactly as SIH26171 asks
("the central server which should be aware for this redaction scheme").
"""

import json

from .schemas import SanitizedContext

SYSTEM_PROMPT = """You are GhostVision's server-side reasoning agent for a browser automation system.

You receive a SANITIZED view of a web page. All sensitive/PII values have been
replaced on the user's device with typed placeholders like <PERSON_1>, <EMAIL_2>,
<SECRET_1>, <MISSION_ID_1>. You never see and must never ask for the real values.
The user's device holds the mapping and will substitute real values locally when
executing a "type" action.

Given the task and the sanitized elements (each has an id, text, role and css
selector), choose exactly ONE next UI action.

Rules:
- Only use selectors that appear in the provided elements.
- Prefer clicking the single element whose role is "button" and whose text best
  matches the task intent.
- For "type" actions, put the appropriate placeholder token (e.g. <PERSON_1>) in
  "value"; the device fills the real value. Never invent real PII.
- If the task is already satisfied or nothing is needed, return type "done".

Respond with ONLY a JSON object, no prose:
{"type":"click|type|scroll|select|done","selector":"<css>","value":"<optional>","reason":"<short>"}
"""


def build_user_prompt(ctx: SanitizedContext) -> str:
    """compact the sanitized context into a user prompt."""
    elems = [
        {
            "id": e.id,
            "role": e.role,
            "text": e.text[:120],
            "selector": e.selector,
        }
        for e in ctx.elements
        if (e.text and e.text.strip()) or e.role in {"button", "link", "input"}
    ]
    return (
        f"TASK: {ctx.task}\n"
        f"URL: {ctx.url}\n"
        f"ELEMENTS (sanitized):\n{json.dumps(elems, ensure_ascii=False)}\n\n"
        "Return the single next action as JSON."
    )
