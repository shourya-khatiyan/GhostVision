# 90-second demo script

Setup (once): `npm install`, `npm run build:extension`, start the server
(`cd server && python -m app.main`), start the sandbox (`npm run dev:sandbox`),
load `extension/dist` at `chrome://extensions`. Click the GhostVision toolbar
icon to open the **side panel** beside the page.

The demo is an A/B: the same **multi-step** task, first with the firewall **OFF**
(data leaks), then **ON** (only placeholders leave the device). The task spans
three real pages, so judges see the agent genuinely driving the browser.

The sandbox is a 3-page console: **Overview** (`/index.html`, telemetry +
anomaly actions), **Personnel** (`/personnel.html`, roster PII + scanned badge),
and **Reports** (`/reports.html`, the anomaly report form with a password + OTP).

## Script

1. **Open the sandbox** at `http://localhost:5180`. Click through Overview →
   Personnel → Reports to show the confidential content: personnel
   names/emails/phones, mission IDs, coordinates, a password field, an OTP, and a
   **scanned badge image** whose text the DOM cannot read.
   Frame it: _"this is the Samsung-into-ChatGPT leak, but for an ISRO console."_

2. **Round 1 - firewall OFF.** In the side panel header, click the **Firewall**
   button to turn it off. Pick the **Escalate + file report** preset and send.
   - A **red "Firewall is OFF - data exposure risk"** card appears first, warning
     that real PII will be sent on every step. Click **Send anyway**.
   - A **working** bubble shows the steps ticking off: Escalate → navigate to
     Reports → fill the description → submit. The page actually **navigates** and
     an on-page **"GhostVision is acting"** pill appears on each action.
   - Sensitive values get an **amber "leaked"** outline. In **What the cloud
     saw**, the payloads list real values (email, phone, OTP `482913`, key
     `GS-9f3a...`, badge ID). The verdict shows **N transmitted** in red.
   - The agent posts one **completion summary** at the end.
   - Line: _"with no firewall, every real value is now in the provider's logs."_

3. **Round 2 - firewall ON.** Click the **Firewall** button back on. Send the
   same task.
   - The firewall redacts page 1 locally and shows a **"Redacted N values -
     Proceed to send"** card. Click **Proceed**.
   - The same multi-step loop runs, but every page is re-redacted before it is
     sent. Elements flash a **red "redacted"** outline; the badge image is caught
     too - that PII only exists in pixels.
   - In **What the cloud saw**, every payload contains only `<PERSON_1>`,
     `<SECRET_1>`, ... - **no real PII**. The summary reports **0 leaked**.

4. **In the metrics panel**, show PII found / redacted / allowed, vision backend
   (`webgpu`/`wasm`) + OCR hits + vision boxes, end-to-end latency, and the
   **sanitized payload** JSON updating per step.

5. **Result**: same multi-page task completed both times; only the ON run kept
   the data on device. The cloud reasoned and drove the browser without seeing a
   single real value.

6. **Optional**: run `npm run eval` to show PII precision/recall + redaction
   precision numbers from the offline harness.

## Talking points

- The leak panel is honest: it shows what **our reasoning server actually
  received**, a stand-in for what a cloud provider would retain - not a claim to
  read a vendor's database.
- Largest scoring bucket (visual accuracy, 25%) is a real on-device model
  (WebRedact/ONNX via WebGPU), not heuristics.
- Task-aware disclosure = _minimum necessary_, not blunt redaction.
- Swap cloud NIM for a local NIM container -> fully offline (see
  [offline-nim.md](offline-nim.md)).
