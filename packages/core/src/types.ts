/** shared types for the REDACT masking engine. */

/** what kind of sensitive value a span is, e.g. "EMAIL" or "AADHAAR" */
export type EntityType = string;

/** one sensitive span found in a text */
export interface Finding {
  type: EntityType;
  /** start offset in the analyzed text (inclusive) */
  start: number;
  /** end offset in the analyzed text (exclusive) */
  end: number;
  /** the exact text of the span */
  text: string;
  /** 0..1 confidence after validation and context scoring */
  score: number;
  /** id of the recognizer that produced it */
  recognizer: string;
  /** short human explanation of why it was flagged */
  reason: string;
}

/** what to do with a finding */
export type Action = "redact" | "partial" | "generalize" | "allow";

/**
 * how aggressive the policy is.
 * - strict: hide every finding, lower confidence threshold
 * - balanced: hide everything sensitive (default for chat and documents)
 * - task: hide everything, but release "conditional" types a task needs (agents)
 */
export type Profile = "strict" | "balanced" | "task";

/** how placeholders look: angle `<EMAIL_1>` (agents) or square `[EMAIL_1]` (chatbots) */
export type TokenStyle = "angle" | "square";

export interface PolicyOptions {
  profile?: Profile;
  /** the user's task, used by the "task" profile to release conditional types */
  task?: string;
  /** per-type action overrides, e.g. { CARD: "partial", IP_ADDRESS: "allow" } */
  overrides?: Record<EntityType, Action>;
  /** findings below this score are dropped (fail-safe still applies to never-tier) */
  threshold?: number;
}

export interface AnalyzeOptions {
  /** extra exact terms to always hide (project names, customer names...) */
  denyList?: string[];
  /** exact terms that must never be flagged */
  allowList?: string[];
  /** recognizer pack ids to enable; default enables all */
  packs?: string[];
}

export interface RedactOptions extends AnalyzeOptions, PolicyOptions {}

/** one change applied to the text */
export interface Replacement {
  type: EntityType;
  action: Action;
  /** offsets in the ORIGINAL text */
  start: number;
  end: number;
  original: string;
  replacement: string;
  score: number;
  recognizer: string;
  reason: string;
}

export interface RedactResult {
  /** the safe text to send */
  text: string;
  /** every change, in order of position */
  replacements: Replacement[];
  /** findings the policy allowed through (kept in the text) */
  allowed: Finding[];
  /** counts per entity type of values hidden */
  stats: Record<EntityType, number>;
}
