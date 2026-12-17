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


class StepHistory(BaseModel):
    """one past step so the model knows what it already did."""

    url: str
    action: str
    reason: Optional[str] = None


class SanitizedContext(BaseModel):
    """the full sanitized page context received from the client.

    when mode is "off" the firewall was bypassed for the demo, so elements may
    carry real values instead of placeholders.
    """

    task: str
    url: str
    viewport: dict
    elements: list[SanitizedElement]
    redactedScreenshot: Optional[str] = None
    mode: Literal["on", "off"] = "on"
    history: list[StepHistory] = Field(default_factory=list)
    step: int = 1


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
    reply: str = Field(default="", description="short user-facing chat reply")
    done: bool = Field(default=False, description="true when the task is complete")
    summary: str = Field(default="", description="one-line completion summary when done")
    plan: list[str] = Field(default_factory=list, description="ordered sub-goals parsed from the task")


class ReceivedEntry(BaseModel):
    """one payload the server received. stands in for what a cloud provider
    would retain. carries whatever the client actually sent (placeholders when
    the firewall is on, real values when it was off)."""

    ts: float
    mode: str  # on | off
    task: str
    url: str
    body: dict
    leaked: list[str]  # real PII substrings found in the body (empty when on)
