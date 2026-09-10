// semantic masking with a stable, on-device mapping table.
// instead of blacking out values, we replace them with typed placeholders
// (<PERSON_1>, <EMAIL_2>) so the server can still reason about relationships
// without ever seeing the real value. the mapping never leaves the device.

export class Masker {
  private counters = new Map<string, number>();
  // placeholder -> real value (stays local, used by the executor)
  private mapping = new Map<string, string>();
  // real value -> placeholder (so identical values reuse the same token)
  private reverse = new Map<string, string>();

  /** get (or create) a stable placeholder for a real value of a given type */
  placeholderFor(piiType: string, realValue: string): string {
    const key = `${piiType}::${realValue}`;
    const existing = this.reverse.get(key);
    if (existing) return existing;

    const n = (this.counters.get(piiType) ?? 0) + 1;
    this.counters.set(piiType, n);
    const token = `<${piiType}_${n}>`;
    this.mapping.set(token, realValue);
    this.reverse.set(key, token);
    return token;
  }

  /** replace the matched substring inside a text with its placeholder */
  maskText(fullText: string, matched: string, piiType: string): string {
    const token = this.placeholderFor(piiType, matched.trim());
    if (matched && fullText.includes(matched)) {
      return fullText.split(matched).join(token);
    }
    // whole-field redaction (e.g. opaque image OCR text)
    return token;
  }

  /** the local mapping given to the executor to re-substitute real values */
  getMapping(): Record<string, string> {
    return Object.fromEntries(this.mapping);
  }

  reset(): void {
    this.counters.clear();
    this.mapping.clear();
    this.reverse.clear();
  }
}
