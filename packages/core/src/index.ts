/**
 * @redact/core: the masking engine shared by the browser agent, the chat
 * shield, document redaction and the API gateway.
 *
 *   analyze(text)        -> findings (what is sensitive, where, how sure)
 *   decide(finding)      -> action (hide, partial, generalize, allow) and why
 *   redactText(text)     -> safe text + every replacement made
 *   redactFields(fields) -> the same for page fields with html hints
 *   Vault                -> placeholder <-> real value, and rehydrate(reply)
 */

export * from "./types";
export { CATALOG, info } from "./catalog";
export { analyze, resolve, RECOGNIZERS, PACKS } from "./analyzer";
export { decide, unlockedTypes, TASK_UNLOCKS } from "./policy";
export { Vault, normalize, formatToken, TOKEN_RE } from "./vault";
export { redactText, partialMask, generalize } from "./redact";
export type { TextRedactOptions } from "./redact";
export { redactFields } from "./fields";
export type { FieldInput, FieldResult } from "./fields";
export { luhn, verhoeff, gstin, iban, entropy } from "./validators";
