# Architecture

GhostVision splits work between the **device** (perception + privacy decision +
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

1. **Fast path** - DOM field semantics (`type=password`, `autocomplete=cc-number`)
   + regex/NER (`privacy/patterns.ts`).
2. **Slow path** - WebGPU vision detector localizes text/image regions; OCR reads
   text baked into images/canvas the DOM cannot see.
3. **Policy** (`privacy/policy.ts`) - each detected type maps to `never` /
   `conditional` / `allow`; `conditional` fields unlock only when the task needs
   them (minimum necessary disclosure). Fail-safe: uncertain -> redact.
4. **Semantic masking** (`privacy/mask.ts`) - stable placeholders + on-device
   mapping table. The mapping never leaves the device.

## Fail-safe guarantees

- The cloud can request data but cannot authorize disclosure - the local engine
  decides.
- `type` actions carry placeholders; real values are substituted only in the
  content script (`resolvePlaceholders`).
- Background verifies `sensitiveTransmitted === 0` by scanning the outgoing
  payload for any mapped real value before it is sent.
