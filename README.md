# REDACT

**R**eversible **E**ntity **D**e-identification with **A**daptive **C**ontext **T**okenization

**A local privacy firewall between you and any AI.** _See enough. Reveal nothing._

> New here? Read **[docs/GUIDE.md](docs/GUIDE.md)**: the whole project explained simply.

REDACT masks personal and secret data **on your device** before an AI sees it, and puts the
real values back in the reply on your screen only. One engine protects three places:

| | Protects | How |
|---|---|---|
| **Agent Firewall** | AI browser agents | Chrome extension side panel |
| **Chat Shield** | ChatGPT, Claude, Gemini, Copilot and more: typed text, pastes, **PDF, Word, Excel, PowerPoint, images** | same extension, automatic |
| **API Gateway** | any app calling an LLM | OpenAI-compatible proxy on `127.0.0.1:8787/v1` |

Built for **SIH 2026 - PS ID: SIH26171** (ISRO: _On-device Visual Perception for
Light-weight Browser Agents_).

REDACT runs on-device perception (DOM + a WebGPU vision model + OCR) and a
privacy engine that applies **task-aware minimum-necessary-disclosure**: sensitive
values are replaced with semantic placeholders (`<PERSON_1>`, `<SECRET_1>`) locally,
so a cloud LLM can reason about the page structure and act on it **without ever
seeing raw PII or the screenshot**. The device re-substitutes real values when it
executes the action.

```mermaid
flowchart LR
    Page[Web page] --> DOM[DOM + regex/NER]
    Page --> Shot[Screenshot]
    Shot --> Vision[WebGPU vision + OCR]
    DOM --> Engine[Privacy engine + task policy]
    Vision --> Engine
    Engine --> Masked[Sanitized context: placeholders]
    Masked --> Server[FastAPI + NVIDIA NIM]
    Server --> Action[Action JSON]
    Action --> Exec[Local executor: re-maps real values]
    Exec --> Page
```

## Layout

- `packages/core` - **the masking engine** (35 entity types, checksums, context scoring, task-aware policy, placeholder vault, rehydration)
- `packages/files` - on-device redaction of PDF (incl. scanned, via OCR), Word/PowerPoint/Excel, images and text files
- `services/gateway` - OpenAI-compatible privacy gateway (`/v1/chat/completions`, `/v1/redact`, `/v1/audit`)
- `extension/` - Chrome MV3 extension: agent side panel, **Chat Shield** for chatbots, offscreen file/OCR/vision service, settings page
- `server/` - FastAPI reasoning server (NVIDIA NIM, OpenAI-compatible; heuristic offline fallback; received-payload log)
- `sandbox/` - demo sites: ISRO-style confidential console (4 pages) and **AskAI** (`chat.html`), a stand-in chatbot with a provider log
- `landing/` - landing page, **Playground** (try text and files), agent demo, analytics dashboard (port 5190)
- `samples/` - synthetic documents for demos (PDF, scanned PDF, DOCX, ID-card image, chat log)
- `models/` - WebRedact -> ONNX conversion for the on-device vision model
- `eval/` - offline metrics harness (PII precision/recall, redaction precision)
- `docs/` - architecture, demo script, offline/Firefox notes

## Quick start

```bash
# one command: build the extension, then run the server and the sandbox
npm install
npm start                      # needs server/.venv (see step 4) or system python
# server :8000 · sandbox + AskAI chatbot :5180 · landing/playground :5190 · gateway :8787
npm test       # engine, file-layout and gateway tests
npm run eval   # accuracy reports (see docs/GUIDE.md section 12)
```
Manual steps (same result, one piece at a time):
```bash
# 1. install js deps (extension + sandbox + tools)
npm install

# 2. build the extension
npm run build:extension        # outputs extension/dist

# 3. (optional) convert the vision model; without it, DOM+OCR still work
pip install openvino2onnx openvino && python models/convert_ir_to_onnx.py
npm run build:extension        # re-run to bundle the model

# 4. run the server
cd server && python -m venv .venv && .venv/Scripts/activate   # (bash: source .venv/Scripts/activate)
pip install -r requirements.txt
cp ../.env.example ../.env      # add your NVIDIA NIM key (or leave it: heuristic fallback runs)
python -m app.main

# 5. run the sandbox demo site
npm run dev:sandbox            # http://localhost:5180

# 6. load the extension: chrome://extensions -> Developer mode -> Load unpacked -> extension/dist
```

Open the sandbox and click the REDACT toolbar icon to open the **side
panel**. It's a bounded chatbot: type a request (e.g. _"escalate the current
anomaly"_) and send. With the **firewall on**, PII is redacted locally and you
click **Proceed** before anything is sent; the agent replies and acts, and the
payload proves **0 sensitive values transmitted**. Toggle the **firewall off** to
show the contrast: the same request leaks real values, visible in the **What the
cloud saw** panel. See [docs/DEMO.md](docs/DEMO.md) for the A/B script.

## Evaluation (SIH metrics)

| # | Metric | Weight | Where measured |
|---|--------|--------|----------------|
| 1 | Visual context accuracy | 25% | side panel (vision backend + boxes) |
| 2 | PII detection recall/precision | 20% | `npm run eval` + side panel |
| 3 | Redaction precision | 20% | `npm run eval` + side panel |
| 4 | Client resource utilization | 20% | side panel timings / backend |
| 5 | End-to-end latency | 15% | side panel end-to-end + stage timings |

```bash
npm run eval    # prints precision/recall + writes eval/report.json
```

See [docs/DEMO.md](docs/DEMO.md) for the 60-second demo script and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for internals.

## Demo
Open **http://localhost:5190/demo.html** for a guided walkthrough that runs the real privacy engine
on a sample page and shows, side by side, what the cloud receives with the firewall off and on.
The full presenter script and FAQ are in [docs/DEMO.md](docs/DEMO.md).

## Complex tasks and analytics
The agent can chain instructions and work through many rows, for example
_"acknowledge all low and medium anomalies, escalate every critical one, then assign owners"_
or _"how many critical anomalies are open?"_. It reads the page state on every step, so it
never repeats finished work. Each finished run is reported (counts and timings only, no page
text) to `POST /analytics/run`; the dashboard at `http://localhost:5190/dashboard.html` reads
`GET /analytics/summary`. With no recorded runs it shows data labelled **Sample data**.

Tests: `server/.venv/Scripts/python.exe server/test_planner.py` (planner + analytics, offline).
