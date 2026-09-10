# 60-second demo script

Setup (once): `npm install`, `npm run build:extension`, start server
(`cd server && python -m app.main`), start sandbox (`npm run dev:sandbox`), load
`extension/dist` at `chrome://extensions`.

## Script

1. **Open the sandbox** at `http://localhost:5180`. Point out the confidential
   content: personnel names/emails/phones, mission IDs, coordinates, a password
   field, an OTP, and a **scanned badge image** whose text the DOM cannot read.
   Frame it: _"this is the Samsung-into-ChatGPT leak, but for an ISRO console."_

2. **Open GhostVision**, type: `escalate the current anomaly`, press **Run**.

3. **On the page**: sensitive elements flash a red outline (redacted); the badge
   image is caught too - that PII only exists in pixels.

4. **In the popup**, show:
   - **`0` sensitive values transmitted** (big green number).
   - PII found / redacted / allowed counts.
   - Vision backend (`webgpu`/`wasm`) + OCR hits + vision boxes.
   - End-to-end latency and per-stage timings.
   - The **sanitized context** JSON: names show as `<PERSON_1>`, secret as
     `<SECRET_1>` - never the real values.
   - The **AI action**: `click` on the Escalate button.

5. **Result**: the anomaly is escalated on the page. The cloud reasoned and acted
   without seeing a single real value.

6. **Optional**: run `npm run eval` to show PII precision/recall + redaction
   precision numbers from the offline harness.

## Talking points

- Largest scoring bucket (visual accuracy, 25%) is a real on-device model
  (WebRedact/ONNX via WebGPU), not heuristics.
- Task-aware disclosure = _minimum necessary_, not blunt redaction.
- Swap cloud NIM for a local NIM container -> fully offline (see
  [offline-nim.md](offline-nim.md)).
