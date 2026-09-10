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

/** the sanitized payload actually sent to the server. carries no real PII. */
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
  piiDetected: number;
  redactedCount: number;
  allowedCount: number;
  sensitiveTransmitted: number; // must stay 0
  timings: Record<string, number>; // stage -> ms
  endToEndMs: number;
  visionBackend: string; // webgpu | wasm | none
}

// ---- message contracts ----

export type ExtMessage =
  | { type: "RUN_TASK"; task: string; tabId?: number }
  | { type: "EXTRACT_DOM" }
  | { type: "EXTRACT_DOM_RESULT"; elements: PerceivedElement[]; viewport: { width: number; height: number }; url: string; dpr: number }
  | { type: "OFFSCREEN_ANALYZE"; screenshot: string; ocrRegions: OcrRequestRegion[]; dpr: number }
  | { type: "OFFSCREEN_RESULT"; visionBoxes: VisionBox[]; ocrTexts: Array<{ id: string; text: string }>; backend: string; timings: Record<string, number> }
  | { type: "EXECUTE_ACTION"; action: AgentAction; mapping: Record<string, string> }
  | { type: "EXECUTE_RESULT"; ok: boolean; detail?: string }
  | { type: "HIGHLIGHT"; redactedIds: string[]; allowedIds: string[] }
  | { type: "RUN_RESULT"; metrics: RunMetrics; action: AgentAction; sanitizedPreview: SanitizedContext }
  | { type: "RUN_ERROR"; error: string };
