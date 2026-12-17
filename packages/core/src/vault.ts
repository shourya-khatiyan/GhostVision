/**
 * the vault turns real values into placeholders and back. the same real value
 * always gets the same placeholder (so "the same person" stays recognisable),
 * and only the vault, on the user's device, can turn a placeholder back.
 */

import type { EntityType, TokenStyle } from "./types";

const TITLES = /^(?:dr|mr|mrs|ms|miss|prof|shri|smt|sri|kumari)\.?\s+/i;

/** a comparison key so formatting variants of one value share a placeholder */
export function normalize(type: EntityType, value: string): string {
  // devanagari digits count as the same number as ascii ones
  const v = value.trim().replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x966));
  switch (type) {
    case "PHONE":
      return v.replace(/\D/g, "").slice(-10);
    case "CARD":
    case "AADHAAR":
    case "BANK_ACCOUNT":
    case "OTP":
      return v.replace(/\D/g, "");
    case "EMAIL":
    case "UPI_ID":
      return v.toLowerCase();
    case "PERSON":
      return v.replace(TITLES, "").replace(/\./g, "").replace(/\s+/g, " ").toLowerCase();
    default:
      return v.replace(/\s+/g, " ").toLowerCase();
  }
}

export function formatToken(type: EntityType, n: number, style: TokenStyle): string {
  return style === "square" ? `[${type}_${n}]` : `<${type}_${n}>`;
}

/** matches <TYPE_N>, [TYPE_N] and markdown-escaped \[TYPE_N\] */
export const TOKEN_RE = /\\?[<[]([A-Z][A-Z_]*_\d+)\\?[>\]]/g;

export interface VaultEntry {
  token: string;
  type: EntityType;
  original: string;
}

export class Vault {
  private byKey = new Map<string, string>();
  private byToken = new Map<string, VaultEntry>();
  private counters = new Map<string, number>();

  constructor(public style: TokenStyle = "angle") {}

  /** placeholder for a real value, creating one the first time it is seen */
  token(type: EntityType, original: string): string {
    const key = `${type}::${normalize(type, original)}`;
    const hit = this.byKey.get(key);
    if (hit) return hit;
    const n = (this.counters.get(type) ?? 0) + 1;
    this.counters.set(type, n);
    const token = formatToken(type, n, this.style);
    this.byKey.set(key, token);
    this.byToken.set(this.bare(token), { token, type, original: original.trim() });
    return token;
  }

  private bare(token: string): string {
    return token.replace(/^\\?[<[]|\\?[>\]]$/g, "");
  }

  /** the real value behind a placeholder, if this vault made it */
  lookup(token: string): string | undefined {
    return this.byToken.get(this.bare(token))?.original;
  }

  /**
   * put real values back into a text (e.g. the AI's reply). works for either token
   * style and, unless `bare: false`, for bare TYPE_N when the model dropped the brackets.
   * `skipTypes` keeps some placeholders as they are (e.g. never re-show passwords).
   */
  rehydrate(text: string, opts: { bare?: boolean; skipTypes?: ReadonlySet<EntityType> } = {}): string {
    const real = (bare: string) => {
      const e = this.byToken.get(bare);
      return e && !opts.skipTypes?.has(e.type) ? e.original : undefined;
    };
    const withBrackets = text.replace(TOKEN_RE, (m, bare) => real(bare) ?? m);
    if (!this.byToken.size || opts.bare === false) return withBrackets;
    const bareRe = new RegExp(`\\b(${[...this.byToken.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "g");
    return withBrackets.replace(bareRe, (m) => real(m) ?? m);
  }

  /** placeholder -> real value, for the executor and for display on the device */
  mapping(): Record<string, string> {
    return Object.fromEntries([...this.byToken.values()].map((e) => [e.token, e.original]));
  }

  entries(): VaultEntry[] {
    return [...this.byToken.values()];
  }

  get size(): number {
    return this.byToken.size;
  }

  /** plain data for storage (e.g. chrome.storage.session); keep it on the device */
  toJSON() {
    return { style: this.style, entries: this.entries(), counters: Object.fromEntries(this.counters) };
  }

  static from(data: ReturnType<Vault["toJSON"]> | null | undefined, style: TokenStyle = "angle"): Vault {
    const v = new Vault(data?.style ?? style);
    for (const e of data?.entries ?? []) {
      v.byKey.set(`${e.type}::${normalize(e.type, e.original)}`, e.token);
      v.byToken.set(v.bare(e.token), e);
    }
    for (const [k, n] of Object.entries(data?.counters ?? {})) v.counters.set(k, n as number);
    return v;
  }
}
