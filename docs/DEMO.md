# REDACT demo guide

## What the project is, in plain words

AI browser agents can click, type and file forms for you. To do that they **read the page**.
If the page contains names, emails, passwords and one-time codes, the cloud AI reads those too,
and the provider may log them.

**REDACT is a privacy firewall that sits between the page and the AI.** On your own
computer it finds every sensitive value, swaps each one for a harmless placeholder such as
`<EMAIL_1>`, and sends only that. The cloud AI still understands the page layout, so it can still
decide "click Submit" or "type `<EMAIL_1>` in the email box". Your computer then looks the
placeholder up in a private table and types the real value. The cloud never learns it.

## How information moves

```mermaid
flowchart LR
  subgraph Device["YOUR COMPUTER (nothing here is sent)"]
    P[Web page: real values] --> E[Privacy engine<br/>finds + decides]
    S[Screenshot] --> V[Vision model + OCR<br/>reads text in images]
    V --> E
    E --> M[(Mapping table<br/>EMAIL_1 = real email)]
    X[Executor<br/>puts real values back]
    M --> X
  end
  E -- "placeholders + page structure ONLY" --> C
  subgraph Cloud["CLOUD AI SERVER"]
    C[Reasoning model<br/>+ request log]
  end
  C -- "one action: type EMAIL_1 into #email" --> X
  X --> P
```

Read it left to right: the only arrow that crosses to the cloud carries placeholders and layout.
The screenshot, the real values and the mapping table have no arrow to the cloud at all.

| Item | Firewall OFF | Firewall ON |
|---|---|---|
| Real names, emails, phones | **sent** | replaced by `<PERSON_1>`, `<EMAIL_1>`, `<PHONE_1>` |
| Passwords, access keys, one-time codes | **sent** | replaced by `<SECRET_1>`, `<OTP_1>` |
| Text inside images (badge photo) | **sent** (if read) | the whole image text is replaced |
| Sometimes-sensitive items (ticket, launch date, coordinates) | **sent** | sent **only if the task needs them** |
| Buttons, labels, menus, layout | sent | sent (the agent needs these to work) |
| The screenshot | never sent | never sent |
| The placeholder-to-real-value table | n/a | never leaves the device |

## Four ways to demo (pick by time)

### A. Guided web demo, 3 minutes, no extension needed

Start everything with `npm start`, then open **http://localhost:5190/demo.html**.
It runs the extension's **real** privacy engine on a sample report page, so the numbers are not mocked.

| Section | What to point at | Say |
|---|---|---|
| 0 The big picture | three columns | "Raw data stays on the left. Only the middle column crosses the network." |
| 1 The page | red and green underlines | "Red will be hidden for this task, green is allowed through." |
| 2 Detect and decide | the table, last two columns | "Every row shows what is found, why, and what each mode would send." |
| 3 What leaves | the two panes | "Same page. Left: the real values. Right: placeholders." |
| 4 The cloud | press **Send both to the server** | "The server keeps a log, like any provider. Left log: real emails, phone, key, code. Right log: nothing real." |
| 5 Back on device | click `<EMAIL_1>` | "The cloud only ever said `<EMAIL_1>`. Only the device knows who that is." |

Now **switch the task** at the top to *Notify the GNC engineer*. The ticket number turns from green
to red: it was released for the report task and is hidden here. That is **minimum necessary
disclosure**: the policy depends on the task.

Reference numbers for the default task (*File the anomaly report*): 20 items on the page, 10
sensitive-looking, 10 real values exposed with the firewall off, 0 with it on, 12 items still visible
so the agent keeps working. (The badge photo's OCR text is masked value by value, so its name,
badge ID, phone and email each count.)

### B. Live extension A/B, 5 minutes

Setup once: `npm install`, `npm start`, load `extension/dist` at `chrome://extensions`
(Developer mode, Load unpacked), open `http://localhost:5180`, click the REDACT toolbar icon.
The side panel opens beside the page.

The sandbox is a 4-page space-agency console: **Overview**, **Anomalies** (a queue of five
tickets with owners), **Personnel** (names, emails, phones, a badge photo) and **Reports**
(a form with an access key and one-time code).

1. **Show what is at stake.** Click through the pages. Point out the personnel table, the
   password and OTP fields, and the badge, which is an image whose text the page code cannot read.
2. **Round 1, firewall OFF.** Toggle the firewall off, choose **Escalate + file report**, send.
   A red warning card says real data will be sent. Click **Send anyway**. Watch the agent click
   through to Reports and fill the form. Open **What the cloud saw**: real emails, the phone, the
   key `GS-9f3a…`, OTP `482913`. The verdict reads **Data leaked to cloud**.
3. **Round 2, firewall ON.** Toggle on, send the same task. The panel shows how many values it
   redacted and waits for **Proceed**. After the run, **What the cloud saw** holds only
   `<PERSON_1>`, `<SECRET_1>`, … and the verdict reads **No data leaked**.
4. **A harder task.** Send *Acknowledge all low and medium anomalies, escalate every critical
   one, then assign owners*. The panel lists a three-part plan. The agent opens the queue,
   handles each row, then picks each owner from the roster using placeholders; the real names are
   put back only on your computer.
5. **Ask a question.** *How many critical anomalies are open?* is answered from the page.
6. **Close with the numbers.** Open `http://localhost:5190/dashboard.html`: runs, values
   redacted, leaks with the firewall on (0) and off, and time per run.

### C. Chat Shield and files, 4 minutes

1. Open `http://localhost:5190/playground.html` (sound on). **Chat**: send the "Bank complaint"
   starter, watch values turn into tokens, flip the reply between "What the AI sees" and "What you
   see". **Files**: click each sample, watch the scan beam, drag the before/after slider.
   **Vault**: flip a card. **What the AI got**: the receipt is stamped 0 real values sent.
2. With the extension loaded, open `http://localhost:5180/chat.html` (AskAI, a stand-in for
   ChatGPT). Type your name, email and PAN, press Enter: the text is masked in place; Enter again
   sends it. Attach `samples/employee-record.pdf`. The dark panel is the **provider's own log**:
   only placeholders, and "open what was stored" shows the black-boxed PDF. The page keeps the
   placeholders; click the Chat Shield pill to read the reply with your real name (shown only there).
3. Switch the shield off in the bottom-right pill and send again: the log turns red with real values.
4. Repeat on chatgpt.com to show it works on the real site.

### D. Dashboard only, 60 seconds

`http://localhost:5190/dashboard.html` shows live totals from every run. With no runs recorded it
shows data clearly labelled **Sample data**.

## Frequently asked questions

**Does the cloud really never see the real value?** With the firewall on, the payload contains
only placeholders. The demo proves it two ways: the extension counts any real value present in the
payload it is about to send (the "leaked" number), and the server independently scans what it
received for emails, phones, keys, codes and badge IDs.

**How does the AI act on something it cannot see?** It does not need the value, only the position.
"Type `<EMAIL_1>` into the field with selector `input[name=email]`" is enough. The real text is
substituted on your computer at the last moment.

**What if the engine is unsure?** It hides the value. Anything the detector is less than 50% sure
about, and that could be sensitive, is replaced.

**Why is a ticket number sometimes hidden and sometimes not?** It is only sometimes sensitive.
The task-aware policy releases it when the task says escalate, anomaly, ticket or report, and
hides it otherwise. Names, emails, phones, passwords and codes are always hidden.

**What about information inside images?** The vision model finds the image region and OCR reads its
text on your device. The whole region is then replaced. If vision is not available the image is
still treated as sensitive (fail-safe).

**Is the leak panel real?** It shows what *our own* reasoning server received, a stand-in for
what a cloud provider would retain. It does not read any vendor's database.

**What does the dashboard store?** Counts, timings and placeholder *types*. Never page text.

## Talking points

- The largest scoring bucket (visual accuracy, 25%) is a real on-device model (WebRedact via ONNX on
  WebGPU), not heuristics.
- Task-aware disclosure means minimum necessary, not blunt redaction, so the agent keeps working.
- Swap the cloud NIM for a local NIM container for a fully offline setup (see
  [offline-nim.md](offline-nim.md)).
- `npm run eval` prints PII precision/recall and redaction precision from the offline harness.
