"""REDACT server. receives sanitized page context, returns one browser
action. it never receives raw screenshots or real PII by design."""

import os
import re
import time

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# load .env from the repo root before importing modules that read env vars.
# override=True so edits to .env are picked up on the dev-server reload.
load_dotenv()
load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), "..", "..", ".env"), override=True)

from . import analytics  # noqa: E402
from .chatbot import router as chatbot_router  # noqa: E402
from . import nim_client
from .nim_client import plan_action
from .planner import describe  # noqa: E402
from .schemas import ActResponse, ReceivedEntry, SanitizedContext  # noqa: E402

app = FastAPI(title="REDACT Server", version="0.1.0")

app.include_router(chatbot_router)

_origins = os.getenv("CORS_ALLOW_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# in-memory log of payloads the server received. stands in for what a cloud
# provider would retain. capped so the demo cannot grow unbounded.
_RECEIVED: list[ReceivedEntry] = []
_RECEIVED_MAX = 50

# rough patterns for spotting real PII that leaked into a received payload.
_LEAK_PATTERNS = [
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),  # email
    re.compile(r"\+?\d[\d ]{8,}\d"),  # phone
    re.compile(r"\bGS-[A-Za-z0-9-]+\b"),  # access key
    re.compile(r"\b\d{6}\b"),  # otp
    re.compile(r"\bISRO-[A-Z]{2,}-\d+\b"),  # badge id
]


def _scan_leaks(body: dict) -> list[str]:
    """find real PII substrings in a received payload. placeholders like
    <PERSON_1> are ignored, so an on-firewall payload scans clean."""
    text = " ".join(e.get("text", "") for e in body.get("elements", []))
    found: list[str] = []
    for pat in _LEAK_PATTERNS:
        for m in pat.findall(text):
            snippet = m.strip()
            if snippet and snippet not in found:
                found.append(snippet)
    return found


@app.get("/health")
def health() -> dict:
    """simple liveness + config check."""
    return {
        "status": "ok",
        "model": os.getenv("NIM_MODEL", "openai/gpt-oss-20b"),
        "nim_configured": bool(os.getenv("NIM_API_KEY")) and os.getenv("NIM_API_KEY") != "nvapi-REPLACE_ME",
        "nim_last_error": nim_client.last_error,
    }


@app.post("/agent/act", response_model=ActResponse)
def act(ctx: SanitizedContext) -> ActResponse:
    """reason over the received context and return the next action + reply.
    also records exactly what was received so the demo can show retention."""
    body = ctx.model_dump()
    entry = ReceivedEntry(
        ts=time.time(),
        mode=ctx.mode,
        task=ctx.task,
        url=ctx.url,
        body=body,
        leaked=_scan_leaks(body),
    )
    _RECEIVED.append(entry)
    del _RECEIVED[:-_RECEIVED_MAX]

    t0 = time.perf_counter()
    action, engine, reply, done, summary = plan_action(ctx)
    analytics.record_call(
        mode=ctx.mode,
        step=ctx.step,
        engine=engine,
        latency_ms=(time.perf_counter() - t0) * 1000,
        elements=len(ctx.elements),
        leaked=len(entry.leaked),
        placeholders=analytics.placeholder_counts(body["elements"]),
        action=action.type,
    )
    return ActResponse(action=action, engine=engine, reply=reply, done=done, summary=summary, plan=describe(ctx.task))


@app.get("/cloud/received")
def cloud_received() -> dict:
    """what the server has received so far (newest first). the leak panel reads
    this to show real PII (firewall off) vs only placeholders (firewall on)."""
    return {"entries": [e.model_dump() for e in reversed(_RECEIVED)]}


@app.post("/cloud/clear")
def cloud_clear() -> dict:
    """reset the received log between demo runs."""
    _RECEIVED.clear()
    return {"status": "cleared"}


@app.post("/analytics/run")
def analytics_run(run: dict) -> dict:
    """the side panel reports one finished task run (counts and timings only)."""
    analytics.record_run(run)
    return {"status": "recorded"}


@app.get("/analytics/summary")
def analytics_summary() -> dict:
    """aggregated numbers for the dashboard charts."""
    return analytics.summary()


@app.post("/analytics/clear")
def analytics_clear() -> dict:
    """wipe the analytics history."""
    analytics.clear()
    return {"status": "cleared"}


def main() -> None:
    """run the dev server."""
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host=os.getenv("SERVER_HOST", "127.0.0.1"),
        port=int(os.getenv("SERVER_PORT", "8000")),
        reload=True,
    )


if __name__ == "__main__":
    main()
