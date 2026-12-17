// shared types used across background, content, offscreen and popup.

/** a rectangle in CSS pixels relative to the viewport */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** sensitivity tiers used by the task-aware policy */
export type Sensitivity = "never" | "conditional" | "allow";

/** where a piece of perceived content came from */
export type Source = "dom" | "ocr" | "vision";

/** a single perceived element from the page (text or opaque visual region) */
export interface PerceivedElement {
  id: string;
  source: Source;
  text: string; // empty for opaque visual regions before OCR
  rect: Rect;
  // DOM-only semantic hints
  tag?: string;
  inputType?: string; // e.g. password, email
  autocomplete?: string; // e.g. cc-number, one-time-code
  fieldName?: string;
  selector?: string; // css selector the executor can target
  isOpaque?: boolean; // img/canvas/svg/video -> needs OCR
  camouflaged?: boolean; // text a human cannot see (tiny, same color as background, off-screen)
  // ground truth (only present on the sandbox for eval)
  gtSensitivity?: Sensitivity;
  gtType?: string;
}

/** result of classifying one element */
export interface Classification {
  elementId: string;
  piiType: string | null; // PERSON, EMAIL, ... or null if not PII
  sensitivity: Sensitivity;
  confidence: number;
  decision: "redact" | "allow";
  placeholder?: string; // e.g. <PERSON_1> when redacted
  matchedText: string;
}

/** an image region to OCR, sent to the offscreen doc */
export interface OcrRequestRegion {
  id: string;
  rect: Rect;
}

/** vision detection box from the ONNX model */
export interface VisionBox {
  cls: "text" | "image";
  score: number;
  rect: Rect;
}

/** the payload sent to the server. carries no real PII when mode is "on". */
export interface SanitizedContext {
  task: string;
  url: string;
  viewport: { width: number; height: number };
  elements: Array<{
    id: string;
    text: string; // masked text (placeholders where redacted)
    rect: Rect;
    tag?: string;
    selector?: string;
    role?: string; // button, link, input, text...
  }>;
  redactedScreenshot?: string; // optional dataURL with boxes blacked out
  mode?: "on" | "off"; // "off" = firewall bypassed for the demo (real values)
  history?: StepHistory[]; // what the agent did on earlier steps
  step?: number; // 1-based step index in the current task
}

/** one past step, sent to the server so it knows what it already did */
export interface StepHistory {
  url: string;
  action: string; // action type, e.g. click / type / navigate
  reason?: string;
}

/** action returned by the server for the local executor to run */
export interface AgentAction {
  type: "click" | "type" | "scroll" | "select" | "done";
  selector?: string;
  value?: string; // may contain a placeholder to be re-substituted locally
  reason?: string;
}

/** per-run metrics surfaced to the popup + panel */
export interface RunMetrics {
  domCount: number;
  visionCount: number;
  ocrCount: number;
  opaqueCount: number;
  piiDetected: number;
  redactedCount: number;
  allowedCount: number;
  sensitiveTransmitted: number; // must stay 0
  timings: Record<string, number>; // stage -> ms
  endToEndMs: number;
  visionBackend: string; // webgpu | wasm | none
  visionError?: string; // why vision is none, if so
  ocrError?: string;
  mode?: "on" | "off"; // firewall state for this run
  injections?: number; // page texts quarantined as likely prompt injection
}

// ---- message contracts ----

export type ExtMessage =
  | { type: "PING" }
  | { type: "PONG" }
  // two-phase chatbot flow: perceive+redact, then send after approval
  | { type: "PREPARE_TASK"; task: string; firewallEnabled: boolean; tabId?: number }
  | { type: "PREPARE_RESULT"; runId: string; metrics: RunMetrics; sanitizedPreview: SanitizedContext; mode: "on" | "off" }
  | { type: "SEND_APPROVED"; runId: string }
  // one step of the agent loop (steps 2..N re-perceive the live page)
  | { type: "AGENT_STEP"; task: string; firewallEnabled: boolean; history: StepHistory[]; step: number; tabId?: number }
  // unified result for both SEND_APPROVED (step 1) and AGENT_STEP (steps 2..N)
  | {
      type: "STEP_RESULT";
      action: AgentAction;
      reply: string;
      done: boolean;
      summary?: string;
      plan?: string[];
      navigated: boolean;
      url: string;
      metrics: RunMetrics;
      leaked: number;
      blocked?: string; // why the action was refused by the outbound allowlist
    }
  | { type: "REDACT_FILE"; file: { name: string; type: string; b64: string }; vault: unknown; options: Record<string, unknown> }
  | { type: "OFFSCREEN_REDACT_FILE"; file: { name: string; type: string; b64: string }; vault: unknown; options: Record<string, unknown> }
  | { type: "OPEN_OPTIONS" }
  | { type: "EXTRACT_DOM" }
  | { type: "EXTRACT_DOM_RESULT"; elements: PerceivedElement[]; viewport: { width: number; height: number }; url: string; dpr: number }
  | { type: "OFFSCREEN_ANALYZE"; screenshot: string; ocrRegions: OcrRequestRegion[]; dpr: number }
  | {
      type: "OFFSCREEN_RESULT";
      visionBoxes: VisionBox[];
      ocrTexts: Array<{ id: string; text: string }>;
      backend: string;
      timings: Record<string, number>;
      visionError?: string;
      ocrError?: string;
      opaqueRegionCount?: number;
    }
  | { type: "EXECUTE_ACTION"; action: AgentAction; mapping: Record<string, string>; allowedOrigins: string[] }
  | { type: "EXECUTE_RESULT"; ok: boolean; detail?: string }
  // the metrics panel opened/closed; highlights are only visible while it's open
  | { type: "METRICS_VIEW"; open: boolean }
  // ask the content script to re-highlight the live page using the local engine
  | { type: "SELF_HIGHLIGHT" }
  | { type: "RUN_ERROR"; error: string };
