# GhostVision

**A local privacy firewall for AI browser agents.** _See enough. Reveal nothing._

Built for **SIH 2026 - PS ID: SIH26171** (ISRO: _On-device Visual Perception for
Light-weight Browser Agents_).

GhostVision runs on-device perception (DOM + a WebGPU vision model + OCR) and a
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

- `extension/` - Chrome MV3 extension (side-panel chatbot + perception + privacy engine + executor + live metrics)
- `server/` - FastAPI reasoning server (NVIDIA NIM, OpenAI-compatible; heuristic offline fallback; received-payload log)
- `sandbox/` - ISRO-style confidential dashboard used for the demo
- `models/` - WebRedact -> ONNX conversion for the on-device vision model
- `eval/` - offline metrics harness (PII precision/recall, redaction precision)
- `docs/` - architecture, demo script, offline/Firefox notes

## Quick start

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

Open the sandbox and click the GhostVision toolbar icon to open the **side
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
