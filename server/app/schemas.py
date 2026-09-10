"""pydantic models for the sanitized context in and the agent action out."""

from typing import Literal, Optional

from pydantic import BaseModel, Field


class Rect(BaseModel):
    """a viewport rectangle in css pixels."""

    x: float
    y: float
    width: float
    height: float


class SanitizedElement(BaseModel):
    """one masked element of the page. carries no real PII."""

    id: str
    text: str  # placeholders like <PERSON_1> where redacted
    rect: Rect
    tag: Optional[str] = None
    selector: Optional[str] = None
    role: Optional[str] = None


class SanitizedContext(BaseModel):
    """the full sanitized page context received from the client."""

    task: str
    url: str
    viewport: dict
    elements: list[SanitizedElement]
    redactedScreenshot: Optional[str] = None


class AgentAction(BaseModel):
    """an action for the local executor to run."""

    type: Literal["click", "type", "scroll", "select", "done"]
    selector: Optional[str] = None
    value: Optional[str] = None  # may contain a placeholder, re-substituted on device
    reason: Optional[str] = None


class ActResponse(BaseModel):
    """response wrapping the chosen action plus which engine produced it."""

    action: AgentAction
    engine: str = Field(description="nim or heuristic")
