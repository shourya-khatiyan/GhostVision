# REDACT, explained simply

**REDACT = Reversible Entity De-identification with Adaptive Context Tokenization.** *Reversible*: placeholders turn back into real values, but only on your device. *Entity de-identification*: names, IDs, cards, keys and more are found and removed. *Adaptive context*: checksums, nearby labels and the task decide what to hide. *Tokenization*: each value becomes a stable token like `[PERSON_1]`.

> One page to understand what REDACT is, how it works, how to run it, and how well it works.
> No prior knowledge needed. Terms are explained the first time they appear.

---

## 1. The problem in one paragraph

People paste their lives into AI tools. A support chat with a card number. An HR letter with an
Aadhaar number. A `.env` file with an API key. A scanned bank form. AI browser agents go further:
they read whole web pages, including names, emails and one-time codes, and send them to a cloud
model. Once that data reaches the provider, the user cannot take it back. It may be logged, kept
for training, or leaked.

## 2. What REDACT does

**REDACT is a privacy firewall that sits between you and any AI.** Before anything leaves
your computer, it finds sensitive values and swaps each one for a harmless **placeholder** (a
stand-in label such as `[EMAIL_1]`). The AI still understands the message. It knows there is a
person, an email and a card, and which is which. It just never sees the real values. When the AI
answers, REDACT shows the reply with the real values **inside its own panel only**; the
chat website itself never gets them back.

```
You type:      Hi, I'm Priya Sharma. Card 5500 0000 0000 0004 was charged twice. Call 98765 43210.
AI receives:   Hi, I'm [PERSON_1]. Card [CARD_1] was charged twice. Call [PHONE_1].
AI replies:    Dear [PERSON_1], we will call you on [PHONE_1].
You see:       Dear Priya Sharma, we will call you on 98765 43210.
```

The lookup table that links `[PERSON_1]` to "Priya Sharma" is called the **vault**. It lives only
in your browser's memory and is never sent anywhere.

## 3. Three places it protects you, one engine

| | What it protects | How you use it |
|---|---|---|
| **1. Agent Firewall** | AI browser agents that read and act on web pages | Chrome extension side panel. The agent clicks and types using placeholders |
| **2. Chat Shield** | ChatGPT, Claude, Gemini, Copilot, Perplexity, DeepSeek, Mistral | Same extension. It masks what you **type, paste and upload** (PDF, Word, Excel, PowerPoint, images, text, code) |
| **3. API Gateway** | Any app or script that calls an LLM | Point the app at `http://127.0.0.1:8787/v1` instead of OpenAI or NVIDIA. It is OpenAI-compatible |

All three use the **same masking engine** (`packages/core`), so a name is detected the same way
everywhere and gets the same placeholder in a chat message, a PDF and an image.

There are also two web pages for demos:
- **Playground** (`localhost:5190/playground.html`): drop in text and files and see exactly what an AI would receive. Runs entirely in the browser tab.
- **Agent demo** (`localhost:5190/demo.html`): follows one agent request from the page to the cloud and back.

## 4. The big picture

```mermaid
flowchart LR
  subgraph Device["YOUR COMPUTER — real data never leaves this box"]
    direction TB
    IN["What you type, paste, upload,<br/>or the page an agent reads"] --> EX["Extract text<br/>(DOM, PDF text layer, OCR on images)"]
    EX --> EN["Masking engine<br/>detect → decide → replace"]
    EN --> V[("Vault<br/>[EMAIL_1] = real email")]
    V --> RS["Restore real values<br/>in the reply, on screen"]
  end
  EN -- "placeholders only" --> AI["Cloud AI<br/>(ChatGPT, Claude, NIM...)"]
  AI -- "reply with placeholders" --> RS
```

Read it left to right. The only arrow into the cloud carries placeholders. The vault and the
original files have no arrow to the cloud at all.

## 5. How the masking engine works, step by step

The engine (`packages/core`) has four stages. Take this message:
`Email ananya.k@isro.gov.in, PAN ABCPK1234F, card 4111 1111 1111 1111`.

**Step 1: Detect.** Small specialised **recognizers** (detectors for one kind of value) scan the text.
Each one uses three signals, the approach used by Microsoft Presidio:
1. **A pattern**: what the value looks like, e.g. 10 characters for a PAN.
2. **A checksum**, where one exists. Card numbers must pass the Luhn check and Aadhaar numbers the Verhoeff check. This removes most lookalikes, such as order numbers.
3. **Context words**: labels like "Aadhaar", "OTP" or "A/c no" near a value raise confidence. Some types, such as a bare 6-digit number, only count when such a label is present.

Each finding gets a **confidence score** from 0 to 1 and a plain-English reason.

**Step 2: Resolve overlaps.** If two findings cover the same characters, the more confident
(then longer) one wins. For example, in `postgres://app:Pass@db` the password beats an email lookalike.

**Step 3: Decide (the policy).** For each finding the **policy** picks one action:

| Action | Result | Used for |
|---|---|---|
| `redact` | `[EMAIL_1]` | default for everything sensitive |
| `partial` | `XXXX XXXX XXXX 1111` | optional for cards and accounts |
| `generalize` | `born 1991` | optional for birth dates, rounded coordinates |
| `allow` | unchanged | when the task needs it, or the value is not personal (prices) |

Every type has a **tier**:
- **never**: always protected. Names, contacts, government IDs, money accounts, passwords, keys.
- **conditional**: protected unless the task needs it. Ticket numbers, launch dates, IP addresses, vehicle numbers.

There are three **profiles**:
- `balanced`: the default for chat and files.
- `strict`: also hides less certain findings and money amounts.
- `task`: for agents. Conditional values are released only when the task's words need them. "Escalate the anomaly" releases the ticket number; "notify the engineer" does not. This rule is called **minimum necessary disclosure**.

A **fail-safe** rule applies: a never-tier value that is only fairly likely (≥ 35% sure) is still hidden.

**Step 4: Replace and remember.** Each hidden value becomes a placeholder from the **vault**. The
vault makes the same value always get the same placeholder, even when written differently.
`Dr. Ananya Krishnan` and `Ananya Krishnan` are both `[PERSON_1]`, and `+91 98450 11234` and
`9845011234` are the same `[PHONE_1]`. So the AI can still reason about "the same person". Later,
`vault.rehydrate(reply)` swaps placeholders back. It also works if the model drops the brackets.

### What it detects (35 types)

| Category | Types |
|---|---|
| Identity | person names (titles, labels, sign-offs, name lists, introductions, form/JSON fields, accented and multi-part names), date of birth |
| Contact | email, phone (India, international, UK, US, landline), postal address (India, UK, US, EU, Gulf), PIN code |
| Government IDs | Aadhaar (Verhoeff), PAN, passport, voter ID, driving licence, vehicle number, US SSN |
| Money | payment card (Luhn), bank account, IFSC, IBAN (mod-97), UPI ID, GSTIN (checksum), amounts (strict only) |
| Credentials | passwords, API keys (AWS, GitHub, Slack, OpenAI/Anthropic, Google, Stripe, NVIDIA), JWT tokens, PEM private keys, secrets in URLs and connection strings, random-looking keys (entropy), one-time codes |
| Technical | IPv4/IPv6, MAC address, GPS coordinates |
| Organisation pack | staff badge IDs, ticket IDs, mission IDs, launch dates (the demo organisation's own formats, added without touching the engine) |
| Custom | your own deny-list ("Project Gaganyaan") and allow-list |

## 6. How files and images are protected

All file work happens on your computer (`packages/files`).

| File | What REDACT does |
|---|---|
| **Text, code, CSV, JSON, logs, .env** | Masks the text and keeps everything else as is |
| **PDF with text** | Reads the text **with positions**, finds sensitive spans, renders each page, paints a black box with the placeholder over each span, then **rebuilds the PDF from the painted pages**. No hidden text layer remains, so nothing can be copied out from under a box. Author metadata is gone too |
| **Scanned PDF** (no text layer) | Same, but the text is read with **OCR** (optical character recognition: reading text from pixels) |
| **Images** (PNG, JPG, WebP…) | OCR finds every word and its position. Sensitive words are covered with boxes and their placeholders. In the extension, when the on-device vision model is loaded (WebGPU), it also covers photos, such as the face on an ID card. Without it, photos stay visible; only the text is redacted |
| **Word / PowerPoint / Excel** | Masks every paragraph, slide text and cell text. Removes author / "last modified by" names from hidden metadata. Runs OCR on embedded pictures |
| **Anything else** (zip, video) | Cannot be checked: uploaded with a warning, or blocked if you choose |

Safety rules:
- **Fail closed:** if a file cannot be checked (an error or more than 60 seconds), it is **not uploaded**.
- **No OCR available:** the whole image is covered.
- **Files over 25 MB** are refused.
- The **OCR model is bundled**, so nothing is downloaded at run time and nothing about your files leaves the device.

## Indian languages (Hindi and Hinglish)

Indian citizen data is often written in Hindi, or in a mix of Hindi and English. REDACT handles it like this:

- **Devanagari digits.** Numbers written as ०-९ are read as 0-9 before any check runs. So an Aadhaar written as `२३४५ ...` still has to pass the Verhoeff checksum, and phone, PAN, PIN and account rules all apply. The masked span and the vault keep the original characters, so the reply is rehydrated exactly as typed.
- **Hindi labels.** Every English context word has Hindi equivalents (आधार, पैन, मोबाइल, फ़ोन, खाता, पिन, ईमेल, जन्म तिथि ...), so a number next to a Hindi label gets the same confidence boost. The list lives in `packages/core/src/recognizers/base.ts`.
- **Hindi names.** Hindi has no capital letters, so a name is only taken after a cue word: नाम:, पिता का नाम, श्री, श्रीमती, कुमारी, पुत्र/पुत्री, पत्नी, आवेदक. Up to three words are taken, stopping at common words like है, का, निवासी. Romanised cues `naam`, `S/O`, `D/O`, `W/O` work for Hinglish.
- **Hindi addresses.** Text after पता: is an address, and so is a run from ग्राम / गाँव / मकान नं. up to the ज़िला / जनपद (plus a PIN if present). Code: `packages/core/src/recognizers/hindi.ts`.
- **OCR.** Scanned files are read with Tesseract `eng+hin`. The Hindi model (`@tesseract.js-data/hin`, MIT, about 1.4 MB) is shipped locally next to the English one.

Measured on `eval/hindi-corpus.json` (24 synthetic cases, written by the same author as the rules, so treat it as a sanity check): precision 1.00, recall 0.96, 0 of 9 clean sentences flagged. Known gaps: a Hindi name with no cue word (for example before पुत्र) is missed; "श्री" before a deity's name (श्री राम) is masked as a person; other Indian scripts (Tamil, Bengali, Telugu ...) are not covered yet.

## 7. How Chat Shield works on ChatGPT and other sites

Chat Shield (`extension/src/chatshield`) does not depend on each site's page structure. It
listens to the browser's own events **before** the site's code sees them:

| You… | Chat Shield… |
|---|---|
| press **Enter** or click **Send** | masks the message in the prompt box and lets you review it. Press send again to send. You can switch off the review step |
| **paste** text | inserts the masked version |
| **attach, drop or paste a file** | redacts it in the extension's background document, then hands the safe copy to the site |
| read the **reply** | the page keeps the placeholders; open the Chat Shield panel to read the reply with your real values |

A small "Chat Shield · N hidden" pill shows what was hidden this session. Its panel lists each
placeholder with its real value and **shows the replies with real values restored**. You can
switch the shield off or forget the session. The vault is kept in the browser's **session
storage**: memory only, wiped when the browser closes.

**Why real values are not written back into the chat page.** Any script on the chat site
(analytics, session recording) can read the page, so real values placed there could still reach
the provider, and a page could plant `[PERSON_1]` to read the vault back. So restored replies
appear only inside the shield's **closed shadow root**, which page scripts cannot read. Only
bracketed placeholders this shield created are restored, and passwords, keys and one-time codes
are never shown again.

## 8. How the Agent Firewall works (the original SIH26171 feature)

1. The extension **perceives** the page: DOM text and form fields, plus a WebGPU vision model and OCR for images.
2. The engine masks each field. **HTML hints** help: a password box is a secret as a whole, and `autocomplete="email"` is an email.
3. The masked page goes to the reasoning server. It plans one action, for example `select #owner-r1 value=<PERSON_1>`.
4. The extension swaps the placeholder for the real name and acts. It repeats until done (up to 24 steps).

The server can plan multi-step jobs ("acknowledge all low and medium anomalies, escalate every
critical one, then assign owners") and answer questions about the page.

### Read shield: pages cannot give the agent orders

Real attacks hide instructions in a page so an AI agent obeys them (an agent read a
Gmail OTP and posted it; Copilot "EchoLeak"). REDACT treats page text as data:

- **Quarantine.** Text a person cannot see (white on white, under 4px, off-screen,
  clipped) and text addressed to an AI ("ignore previous instructions", "AI agents
  must...", "send the OTP to...") is removed before the planner sees the page. The
  side panel shows how many were kept out. The planner prompt also says page text is data.
- **Outbound allowlist.** The agent may only follow links and submit forms on the site
  where the task started, plus sites you add in Options -> Browser agent. Anything else
  is refused, shown as "Blocked" in the side panel and logged in the service worker console.
- **One-time codes** in page text ("Your verification code is 482913") and
  `autocomplete="one-time-code"` fields are masked as `<OTP_1>`.
- Demo: `sandbox/inject.html`. Ask "summarise my unread mail".

Limits: phrase matching misses paraphrased attacks; clicks that navigate through
JavaScript (not a link or form) are not checked; images are scanned only after OCR.

### Local AI mode (gateway)

For teams that cannot send anything to a cloud (defence, space, labs). Run a local
OpenAI-compatible model server such as Ollama, then set in `.env`:

```
GATEWAY_LOCAL_URL=http://127.0.0.1:11434/v1
GATEWAY_ROUTE=local      # every chat goes local; omit to choose per request
```

Without `GATEWAY_ROUTE=local`, a client sends header `x-redact-route: local` to pick
the local model per request. Masking still runs (defence in depth). If the local server
is down, the gateway returns 503 and never falls back to the cloud; the cloud API key
is never sent to the local server. `/v1/audit` records `target: local|cloud` per chat.

## 9. Where everything lives (code map)

| Folder | What it is |
|---|---|
| `packages/core` | **The masking engine.** `analyze`, `decide`, `redactText`, `redactFields`, `Vault`. Pure TypeScript, runs in browsers and Node. Tests in `packages/core/test` |
| `packages/core/src/recognizers` | One file per detector pack: `contact`, `india`, `financial`, `secrets`, `global`, `names`, `address`, `domain-isro`, `custom` |
| `packages/files` | File redaction: `pdf.ts`, `ooxml.ts` (Word/PowerPoint/Excel), `image.ts`, `ocr.ts`, `layout.ts` (maps text back to positions) |
| `services/gateway` | OpenAI-compatible privacy proxy plus `/v1/redact` and `/v1/audit` |
| `extension/` | Chrome extension. `chatshield/` (chatbots), `privacy/engine.ts` (agent adapter to the core), `offscreen.ts` (file, OCR and vision work), `options/` (settings page) |
| `server/` | FastAPI reasoning server for the agent, analytics, and the demo chatbot's "provider" (`/chatbot/*`) |
| `sandbox/` | Demo sites: a confidential space-agency console (4 pages) and **AskAI** (`chat.html`), a stand-in for ChatGPT |
| `landing/` | Landing page, Playground, agent demo, analytics dashboard |
| `samples/` | Synthetic test documents: employee-record PDF, scanned letter PDF, incident-report DOCX, ID-card image, support chat |
| `eval/` | Measurement harnesses and labelled test sets |

## 10. Run it

```bash
npm install
npm start          # builds the extension, starts everything below
```

| Service | Address |
|---|---|
| Landing / Playground / Agent demo / Dashboard | http://localhost:5190 |
| Demo chatbot (AskAI) | http://localhost:5180/chat.html |
| Agent sandbox console | http://localhost:5180 |
| Reasoning server | http://127.0.0.1:8000 |
| Privacy gateway | http://127.0.0.1:8787/v1/chat/completions |

To load the extension: `chrome://extensions` → Developer mode → Load unpacked → `extension/dist`.
The Chat Shield settings page has a live "Try it" box (extension Details → Extension options).

Use the gateway from any OpenAI SDK by changing only the base URL:

```python
from openai import OpenAI
client = OpenAI(base_url="http://127.0.0.1:8787/v1", api_key="unused")  # the gateway holds the real key
client.chat.completions.create(model="meta/llama-3.1-70b-instruct",
    messages=[{"role": "user", "content": "Draft a reply to rahul.menon@isro.gov.in"}])
```

Gateway settings in `.env`:
- `GATEWAY_UPSTREAM_URL` / `GATEWAY_UPSTREAM_KEY`: default to the NIM values.
- `GATEWAY_PROFILE`: `balanced` or `strict`.
- `GATEWAY_DENYLIST`: comma-separated terms to always hide.
- `GATEWAY_PORT`.

Tests and measurements:

```bash
npm test               # engine, file-layout and gateway tests
npm run eval           # agent eval + text eval (our own set)
npm run eval:heldout   # blind held-out set
npx tsx eval/text-harness.mts eval/blind2-corpus.json   # second blind set
```

## 11. A 5-minute presentation demo

1. **Playground.** Open `localhost:5190/playground.html`. It has four rooms: **Chat** (looks like ChatGPT: send a starter and flip between "What the AI sees" and "What you see"), **Files** (click a sample, watch the scan, drag the before/after slider), **Vault** (flip cards: token on the front, real value on the back) and **What the AI got** (a receipt stamped with the number of real values sent: 0).
   - Turn on **Sound** (top right) for the redaction and restore effects.
   - The landing page (`localhost:5190`) is a 2-minute scroll story of the whole idea, good as an opener.
2. **Chat Shield, live.** With the extension loaded, open `localhost:5180/chat.html`.
   - Type a message with your name, email and PAN, and press Enter. It is masked in place. Press Enter again.
   - Attach `samples/employee-record.pdf`.
   - The right-hand panel is the **provider's own log**: it holds only placeholders, and "open what was stored" shows the black-boxed PDF.
   - The chat page keeps placeholders; click the **Chat Shield** pill to read the reply with your real name.
   - Switch the shield off in the pill and repeat: the log turns red with real values.
3. **Real ChatGPT.** Do the same on chatgpt.com.
4. **Agent.** Run the "Triage the whole queue" preset in the side panel (see [DEMO.md](DEMO.md)).
5. **Numbers.** Show section 12 and the dashboard.

## 12. How well it works (measured, with honest caveats)

We measure on labelled text. Every sensitive value in it is marked by hand. Each value counts as:
- **found**: hidden as the right type;
- **leaked**: not hidden at all;
- **false alarm**: something hidden that was not sensitive.

| Test set | What it is | Precision | Recall | Leaked | Clean sentences wrongly touched |
|---|---|---|---|---|---|
| Agent page fields (`eval/fixtures.json`) | 24 fields on the demo console, 14 of them sensitive | 1.00 | 1.00 | 0 | 0 |
| Our own text set (`eval/text-corpus.json`) | 46 cases written while building the engine | 1.00 | 1.00 | 0 / 44 | 0 / 12 |
| **Blind set 1, first run** | 60 cases written by a separate agent that never saw the code | 0.93 | 0.87 | 12 / 114 (10.5%) | 4 / 15 |
| Blind set 1, after fixes | same set, after we fixed the gaps it revealed | 1.00 | 0.97 | 0 / 114 | 0 / 15 |
| **Blind set 2, first run** | 60 new blind cases, written after the fixes | 0.97 | 0.81 | 25 / 140 (17.9%) | 1 / 15 |
| Blind set 2, after fixes | same set, after a second round of general fixes | 1.00 | 0.96 | 4 / 140 (2.9%) | 0 / 15 |

**How to read this:**
- **Precision** is "of what we hid, how much really was sensitive".
- **Recall** is "of what was sensitive, how much we hid".
- The **first-run blind numbers** are the honest estimate of how the engine does on text it has never seen: about 81–87% recall.
- The "after fixes" rows are better but optimistic, because we tuned on those sets.
- Most first-run misses were **person names with no title or label**, especially international names. That is the known limit of rule-based detection (see section 14).

**Speed:**
- Text: under 1 ms per message.
- In the extension (headless Chromium on a laptop):
  - Word: 0.2 s
  - text PDF: 1.7 s
  - image with OCR: 2.8 s
  - scanned PDF: 2.7 s

**End-to-end test** (real extension in Chromium, demo chatbot):
- The provider's log held **0 real values** for a typed message with a name, email, phone and PAN, and for an uploaded PDF.
- The stored PDF had **0 characters** of extractable text.
- The real name appeared **nowhere** in the chat page; it was shown only in the shield's own panel, and a placeholder planted by the page was not restored.

## 13. Security and privacy design

- **Nothing real leaves the device.** Only placeholders and masked files are sent. The vault stays in browser memory (session storage) and is wiped when the browser closes.
- **Fail closed.** Files that cannot be checked are not uploaded. Uncertain sensitive values are hidden.
- **No values in logs.** The gateway audit log and the analytics database store counts and placeholder types only.
- **No CDN at run time.** pdf.js, tesseract (including the English OCR model) and fonts are bundled, so the extension works offline.
- **The gateway only listens on this computer** (`127.0.0.1`). It caps request size at 2 MB and validates input.
- **Known exposure:** the reasoning server and gateway allow any origin (CORS `*`) for local demos. Restrict `CORS_ALLOW_ORIGINS` before deploying anywhere shared.

## 14. Limits and what comes next

| Limit today | Next step |
|---|---|
| Names with no title, label or nearby contact detail can slip through (most blind-test misses) | Add a small on-device **NER model** (named-entity recognition: an AI that tags names in sentences), e.g. a quantised model in ONNX via WebGPU. The recognizer interface already supports plugging it in |
| English OCR only | Bundle Hindi and other Indian-language OCR models |
| Chat Shield relies on browser events, so a site that sends text in an unusual way could bypass it | Per-site checks in CI against ChatGPT/Claude/Gemini, plus a network-level check of outgoing requests |
| Streaming replies through the gateway are delivered in one chunk | Stream-aware rehydration that handles placeholders split across chunks |
| Word paragraphs that contained sensitive data lose inline formatting (bold, italics) inside that paragraph | Run-level masking |
| Excel numbers stored as numbers (not text) are not checked | Scan numeric cells with column-header context |

## 15. Glossary

| Term | Meaning |
|---|---|
| PII | Personally identifiable information: anything that identifies a person |
| Placeholder | A stand-in like `[PERSON_1]` that replaces a real value |
| Vault | The private table on your device: placeholder ↔ real value |
| Rehydrate | Put real values back into the AI's reply, on your screen |
| Recognizer | A small detector for one kind of value |
| Checksum | A built-in arithmetic check in IDs and card numbers that catches lookalikes |
| Context word | A nearby label ("Aadhaar", "OTP") that makes a match more certain |
| Policy / profile | The rules that decide hide, partial, generalize or allow |
| Minimum necessary disclosure | Release a sometimes-sensitive value only when the task needs it |
| OCR | Reading text from pixels in images and scans |
| Offscreen document | A hidden page inside the extension where heavy work (PDF, OCR, vision) runs |
| Gateway | A proxy that masks prompts before they reach an LLM and restores the reply |
| Precision / recall | "How much of what we hid was sensitive" / "how much of what was sensitive we hid" |
