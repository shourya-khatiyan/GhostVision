# Architecture

REDACT splits work between the **device** (perception + privacy decision +
execution) and the **server** (reasoning only). The server never receives raw
screenshots or real PII.

## Contexts

| Context | File | Role |
|---------|------|------|
| Content script | `extension/src/content.ts` | DOM extraction, highlighting, executor, continuous gate |
| Offscreen doc | `extension/src/offscreen.ts` | WebGPU vision (`perception/vision.ts`) + OCR (`perception/ocr.ts`) |
| Service worker | `extension/src/background.ts` | orchestration, capture, privacy engine, server call, navigation detection |
| Side panel | `extension/src/sidepanel/` | chatbot, firewall toggle, agent loop + WIP animation, metrics, "what the cloud saw" |
| Server | `server/app/` | step-aware NIM reasoning + heuristic state machine + received-payload log |

Why an offscreen document: MV3 service workers cannot access WebGPU, so all heavy
inference runs in an offscreen document that can.

## Run pipeline

The agent is a **multi-step loop** over a 3-page sandbox, with a human-in-the-loop
gate before the first transmission. `PREPARE_TASK` perceives and redacts page 1
but does not send; a gate (firewall on) or a risk warning (firewall off) must be
confirmed. Then the panel drives the loop: step 1 sends the already-approved
page-1 payload (`SEND_APPROVED`); steps 2..N re-perceive the **live** page,
re-redact, send, and execute (`AGENT_STEP`). The server returns `done` + a
`summary` when the task is finished (step cap: 6). Every page is redacted before
it is sent, so the privacy guarantee holds on all three pages, not just the first.

Navigation is detected in the background by watching for a URL change after a
click (`chrome.tabs.onUpdated`); the content script is re-injected before the
next step so it can perceive the new page.

```mermaid
sequenceDiagram
    participant P as Side panel
    participant B as Background
    participant C as Content
    participant O as Offscreen
    participant S as Server
    P->>B: PREPARE_TASK(task, firewallEnabled)
    B->>C: EXTRACT_DOM
    C-->>B: elements + rects + dpr
    B->>B: captureVisibleTab (stays local)
    B->>O: OFFSCREEN_ANALYZE(screenshot, opaque regions)
    O-->>B: vision boxes + OCR text (backend)
    B->>B: privacy engine -> mask + mapping (local)
    B->>C: HIGHLIGHT (redacted / allowed / leaked)
    B-->>P: PREPARE_RESULT(metrics, sanitizedPreview, mode)
    Note over P: firewall on -> Proceed gate<br/>firewall off -> risk warning
    loop until done or step cap (6)
        P->>B: SEND_APPROVED (step 1) or AGENT_STEP(history, step)
        Note over B: step 2..N re-perceive + re-redact the live page
        B->>S: POST /agent/act (on: placeholders · off: raw · + history)
        S->>S: log received payload (stand-in for cloud retention)
        S-->>B: action + reply + done + summary
        B->>C: EXECUTE_ACTION(mapping); detect navigation
        C->>C: re-substitute real values, execute, show acting pill
        B-->>P: STEP_RESULT(action, reply, done, navigated, url, metrics, leaked)
    end
    P->>P: post one completion summary bubble
    P->>S: GET /cloud/received (render leak panel)
```

## Firewall on vs off

- **On**: elements are masked to placeholders; `mode: "on"` is sent. The leak
  guard verifies `sensitiveTransmitted === 0`.
- **Off** (demo only): `buildRawContext` sends real values with `mode: "off"`;
  the panel shows a risk-warning card before the first send, the would-be-redacted
  set is highlighted as `gv-leaked`, and the server's received log fills with real
  PII on every step.

## What the cloud saw

The server keeps an in-memory `/cloud/received` log of every payload it got and
runs a small regex to flag real PII in it. This is an honest stand-in for what a
cloud provider would retain: on-firewall payloads scan clean (only placeholders),
off-firewall payloads expose real values. `POST /cloud/clear` resets it.

## Privacy engine

> Since v0.2 the engine is the shared package `packages/core` (see "v0.2: one engine,
> three surfaces" below). `extension/src/privacy/*` are thin adapters over it.

1. **Fast path** - DOM field semantics (`type=password`, `autocomplete=cc-number`)
   become whole-field hints; text goes through the core recognizers (span level).
2. **Slow path** - WebGPU vision detector localizes text/image regions; OCR reads
   text baked into images/canvas the DOM cannot see.
3. **Policy** (`privacy/policy.ts`) - each detected type maps to `never` /
   `conditional` / `allow`; `conditional` fields unlock only when the task needs
   them (minimum necessary disclosure). Fail-safe: uncertain -> redact.
4. **Semantic masking** (core `Vault`) - stable placeholders + on-device
   mapping table. The mapping never leaves the device.

## Fail-safe guarantees

- The cloud can request data but cannot authorize disclosure - the local engine
  decides.
- `type` actions carry placeholders; real values are substituted only in the
  content script (`resolvePlaceholders`).
- Background verifies `sensitiveTransmitted === 0` by scanning the outgoing
  payload for any mapped real value before it is sent.
- Read shield (`privacy/shield.ts`): elements marked `camouflaged` by `extractDom`
  or matching `looksLikeInjection` are dropped in `buildStep` before the privacy
  engine runs, in both firewall modes; the count is `metrics.injections`.
- Outbound allowlist: `prepareTask` stores the task's origin in
  `chrome.storage.session.agentOrigin`; the options page stores
  `chrome.storage.local.agentAllowedOrigins`. `content.ts` refuses a click whose link
  or form destination is outside these origins and returns `blocked: ...`, which the
  step result carries to the side panel and the planner history.
- Gateway local mode (`services/gateway`): `GATEWAY_LOCAL_URL` + `GATEWAY_ROUTE=local`
  or header `x-redact-route: local` -> chat goes to the local server, masked; local
  unreachable or unset -> 503, no cloud fallback; audit entry has `target`.

## Queue planner and analytics

**Planner** (`server/app/planner.py`). The offline planner splits a task into clauses
(`ack`, `escalate`, `assign`, `answer`), each with an optional severity filter. On every step it
reads the sanitized page (row cells are found by selector ids such as `#sev-r1`, `#st-r1`,
`#owner-r1`) and returns the first row that still needs work. It keeps no memory between steps,
so a failed click is simply retried and finished rows are skipped. `assign` picks the engineer
from the on-page roster by subsystem and sends the roster **placeholder** as the value; the
executor resolves it to the real name on device and matches the dropdown option.
`ActResponse.plan` carries the parsed sub-goals so the side panel can show them.

**Analytics** (`server/app/analytics.py`, sqlite at `server/data/analytics.db`, ignored by git).

| Endpoint | Purpose |
|---|---|
| `POST /analytics/run` | side panel reports one finished run: task, mode, steps, time, redacted, leaked |
| `GET /analytics/summary` | totals, per-day series, redaction types, p50/p95 latency, planner and action split, recent runs |
| `POST /analytics/clear` | wipe history |

Server calls are also logged (mode, step, planner, latency, placeholder *types*). No page text is stored.

**NIM health.** On a 401/403/404/410 the server stops calling NIM for 5 minutes and falls back to the
offline planner; the last error is shown in `GET /health` as `nim_last_error`.

## v0.2: one engine, three surfaces

```mermaid
flowchart TB
  core["packages/core<br/>recognizers → resolve → policy → vault"]
  files["packages/files<br/>PDF · Office · images (OCR) · text"]
  core --> files
  core --> agent["extension: Agent Firewall<br/>privacy/engine.ts adapter"]
  core --> shield["extension: Chat Shield<br/>chatshield/*.ts (content script)"]
  files --> off["extension: offscreen.ts<br/>file service + OCR + vision"]
  shield -- "REDACT_FILE via background" --> off
  core --> gw["services/gateway<br/>OpenAI-compatible proxy"]
  core --> web["landing: playground + agent demo"]
  files --> web
```

**Engine API** (`@redact/core`): `analyze(text)` → findings with type, span, score and
reason; `decide(finding, {profile, task, overrides})` → `redact | partial | generalize | allow`;
`redactText(text, opts)` → safe text + replacements; `redactFields(fields)` for page fields with
html hints; `Vault` → stable placeholders, `rehydrate(reply)`, `toJSON()/from()` for session storage.
Recognizers are small `{ id, pack, recognize(text) }` objects; a pack (e.g. `domain-isro`) adds an
organisation's own identifiers without touching the engine.

**Chat Shield flow.** Capture-phase listeners on `keydown`/`pointerdown`/`click` (send), `paste`,
`input`/`change` (file inputs) and `drop` run before the site's handlers. Text is masked in place;
files go content script → background → offscreen document (DOM, canvas, pdf.js, tesseract,
vision) and come back as safe `File` objects re-dispatched to the site. A `MutationObserver`
finds replies that contain this shield's placeholders and shows them, restored, **only inside the
shield's closed shadow root**: real values are never written into the host page (its scripts
could read them, or plant placeholders to probe the vault). Restoration is brackets-only and
skips credentials.
The offscreen document shims `requestAnimationFrame` (it never paints, and pdf.js waits on it) and
every file job has a 60 s timeout that fails closed.

**Gateway flow.** Mask every message with one per-request vault → prepend a system note explaining
placeholders → call the upstream LLM → rehydrate the reply → return; `stream: true` is answered as
one SSE chunk. The audit log keeps counts per type, never values.

Full plain-language guide: [GUIDE.md](GUIDE.md).
