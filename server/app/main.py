"""GhostVision server. receives sanitized page context, returns one browser
action. it never receives raw screenshots or real PII by design."""

import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# load .env from the repo root before importing modules that read env vars
load_dotenv()
load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), "..", "..", ".env"))

from .nim_client import plan_action  # noqa: E402
from .schemas import ActResponse, SanitizedContext  # noqa: E402

app = FastAPI(title="GhostVision Server", version="0.1.0")

_origins = os.getenv("CORS_ALLOW_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    """simple liveness + config check."""
    return {
        "status": "ok",
        "model": os.getenv("NIM_MODEL", "meta/llama-3.1-70b-instruct"),
        "nim_configured": bool(os.getenv("NIM_API_KEY")) and os.getenv("NIM_API_KEY") != "nvapi-REPLACE_ME",
    }


@app.post("/agent/act", response_model=ActResponse)
def act(ctx: SanitizedContext) -> ActResponse:
    """reason over the sanitized context and return the next action."""
    action, engine = plan_action(ctx)
    return ActResponse(action=action, engine=engine)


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
