"""a stand-in for a cloud chatbot (like ChatGPT) used by the sandbox chat page.

it stores exactly what it receives, the way a real provider would, so the demo can
show what reached the "cloud" with the chat shield on and off. replies come from a
small offline responder that refers to people and contacts by whatever it was sent:
real values when the shield is off, placeholders like [PERSON_1] when it is on.
"""

import base64
import re
import time
import uuid

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/chatbot")

_MAX_TEXT = 20_000
_MAX_FILES = 5
_MAX_FILE_BYTES = 25 * 1024 * 1024
_MAX_STORE_BYTES = 100 * 1024 * 1024

_LOG: list[dict] = []
_FILES: dict[str, tuple[str, str, bytes]] = {}

_TOKEN = re.compile(r"\[([A-Z][A-Z_]*)_\d+\]")
_LEAKS = [
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("phone", re.compile(r"(?:\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b")),
    ("aadhaar", re.compile(r"\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b")),
    ("pan", re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")),
    ("card", re.compile(r"\b(?:\d[ -]?){13,19}\b")),
    ("key", re.compile(r"\b(?:sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|GS-[A-Za-z0-9-]+)\b")),
]
_TEXTLIKE = re.compile(r"\.(txt|md|csv|json|log|xml|html?|ya?ml|py|js|ts)$", re.I)


class InFile(BaseModel):
    name: str = Field(max_length=300)
    type: str = Field(default="", max_length=200)
    b64: str


class InMessage(BaseModel):
    text: str = Field(default="", max_length=_MAX_TEXT)
    files: list[InFile] = Field(default_factory=list, max_length=_MAX_FILES)


def _scan(text: str) -> list[str]:
    """real values of common types found in a text (placeholders never match)."""
    found: list[str] = []
    for _, pat in _LEAKS:
        for m in pat.findall(text):
            if m.strip() and m.strip() not in found:
                found.append(m.strip())
    return found


def _reply(text: str, files: list[dict]) -> str:
    """offline demo responder: drafts a short note using whatever names it was given."""
    people = [m.group(0) for m in re.finditer(r"\[PERSON_\d+\]", text)]
    emails = [m.group(0) for m in re.finditer(r"\[EMAIL_\d+\]", text)] or re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)
    kinds = sorted({k for k in _TOKEN.findall(text)})
    parts = []
    if files:
        parts.append("I received " + ", ".join(f"{f['name']} ({f['size'] // 1024 or 1} KB)" for f in files) + ".")
    if kinds:
        parts.append("Some details reached me only as placeholders (" + ", ".join(k.lower().replace("_", " ") for k in kinds) + "), so I will refer to them that way.")
    to = people[0] if people else "team"
    draft = f"Here is a draft reply:\n\nDear {to},\n\nThank you for the details. I have noted the request and will follow up"
    if emails:
        draft += f" by email at {emails[0]}"
    draft += ".\n\nRegards"
    parts.append(draft)
    return "\n\n".join(parts) + "\n\n(offline demo assistant)"


@router.post("/message")
def message(msg: InMessage) -> dict:
    """receive one user message with optional files; log it; answer."""
    files_meta = []
    scan_text = msg.text
    for f in msg.files:
        try:
            data = base64.b64decode(f.b64, validate=True)
        except Exception as exc:  # noqa: BLE001 - bad client input
            raise HTTPException(400, f"file {f.name!r} is not valid base64") from exc
        if len(data) > _MAX_FILE_BYTES:
            raise HTTPException(413, f"file {f.name!r} is too large")
        fid = uuid.uuid4().hex[:12]
        _FILES[fid] = (f.name, f.type or "application/octet-stream", data)
        files_meta.append({"id": fid, "name": f.name, "type": f.type, "size": len(data)})
        if _TEXTLIKE.search(f.name):
            scan_text += "\n" + data.decode("utf-8", errors="replace")
    # keep stored files under a cap, oldest first
    while sum(len(v[2]) for v in _FILES.values()) > _MAX_STORE_BYTES and _FILES:
        _FILES.pop(next(iter(_FILES)))

    entry = {
        "ts": time.time(),
        "text": msg.text,
        "files": files_meta,
        "leaked": _scan(scan_text),
        "placeholders": sorted(set(_TOKEN.findall(msg.text))),
    }
    _LOG.append(entry)
    del _LOG[:-50]
    return {"reply": _reply(msg.text, files_meta)}


@router.get("/received")
def received() -> dict:
    """everything the demo chatbot received, newest first."""
    return {"entries": list(reversed(_LOG))}


@router.get("/files/{fid}")
def file(fid: str) -> Response:
    """the exact bytes of an uploaded file, as the provider stored them."""
    if fid not in _FILES:
        raise HTTPException(404, "not found")
    name, mime, data = _FILES[fid]
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", name)
    # uploads are untrusted: never let the browser run them as a page on this origin
    if re.search(r"html|svg|xml|javascript", mime, re.I):
        mime = "application/octet-stream"
    headers = {
        "content-disposition": f'inline; filename="{safe}"',
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    }
    return Response(data, media_type=mime, headers=headers)


@router.post("/clear")
def clear() -> dict:
    """reset the demo chatbot's log and files."""
    _LOG.clear()
    _FILES.clear()
    return {"status": "cleared"}
