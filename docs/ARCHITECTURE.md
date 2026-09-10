# Architecture

GhostVision splits work between the **device** (perception + privacy decision +
execution) and the **server** (reasoning only). The server never receives raw
screenshots or real PII.

## Contexts

| Context | File | Role |
|---------|------|------|
| Content script | `extension/src/content.ts` | DOM extraction, highlighting, executor, continuous gate |
| Offscreen doc | `extension/src/offscreen.ts` | WebGPU vision (`perception/vision.ts`) + OCR (`perception/ocr.ts`) |
| Service worker | `extension/src/background.ts` | orchestration, screenshot capture, privacy engine, server call |
| Popup | `extension/src/popup/` | task input + live metrics dashboard |
| Server | `server/app/` | NIM reasoning + heuristic fallback |

Why an offscreen document: MV3 service workers cannot access WebGPU, so all heavy
inference runs in an offscreen document that can.

## Run pipeline

```mermaid
sequenceDiagram
    participant P as Popup
    participant B as Background
    participant C as Content
    participant O as Offscreen
    participant S as Server
    P->>B: RUN_TASK(task)
    B->>C: EXTRACT_DOM
    C-->>B: elements + rects + dpr
    B->>B: captureVisibleTab (stays local)
    B->>O: OFFSCREEN_ANALYZE(screenshot, opaque regions)
    O-->>B: vision boxes + OCR text (backend)
    B->>B: privacy engine -> mask + mapping (local)
    B->>S: POST /agent/act (sanitized only)
    S-->>B: action JSON
    B->>C: HIGHLIGHT + EXECUTE_ACTION(mapping)
    C->>C: re-substitute real values, execute
    B-->>P: RUN_RESULT(metrics)
```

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
