/**
 * the entity catalog: every type the engine knows, its category, how sensitive it
 * is by default, and which action to take. one place to read and tune policy.
 *
 * tiers:
 * - never: always hidden (personal identity, contact, money, credentials, gov ids)
 * - conditional: sometimes needed for a task (ticket numbers, dates, coordinates)
 */

import type { Action, EntityType } from "./types";

export type Tier = "never" | "conditional";

export interface EntityInfo {
  label: string;
  category: "identity" | "contact" | "government-id" | "financial" | "credential" | "technical" | "location" | "organisation" | "custom";
  tier: Tier;
  action: Action;
}

export const CATALOG: Record<EntityType, EntityInfo> = {
  PERSON: { label: "Person name", category: "identity", tier: "never", action: "redact" },
  DOB: { label: "Date of birth", category: "identity", tier: "never", action: "redact" },
  EMAIL: { label: "Email address", category: "contact", tier: "never", action: "redact" },
  PHONE: { label: "Phone number", category: "contact", tier: "never", action: "redact" },
  ADDRESS: { label: "Postal address", category: "contact", tier: "never", action: "redact" },
  PIN_CODE: { label: "PIN / postal code", category: "location", tier: "conditional", action: "redact" },
  AADHAAR: { label: "Aadhaar number", category: "government-id", tier: "never", action: "redact" },
  PAN: { label: "PAN card number", category: "government-id", tier: "never", action: "redact" },
  PASSPORT: { label: "Passport number", category: "government-id", tier: "never", action: "redact" },
  VOTER_ID: { label: "Voter ID (EPIC)", category: "government-id", tier: "never", action: "redact" },
  DRIVING_LICENSE: { label: "Driving licence", category: "government-id", tier: "never", action: "redact" },
  SSN: { label: "US social security number", category: "government-id", tier: "never", action: "redact" },
  VEHICLE_REG: { label: "Vehicle registration", category: "government-id", tier: "conditional", action: "redact" },
  GSTIN: { label: "GST number", category: "financial", tier: "conditional", action: "redact" },
  CARD: { label: "Payment card", category: "financial", tier: "never", action: "redact" },
  BANK_ACCOUNT: { label: "Bank account", category: "financial", tier: "never", action: "redact" },
  IFSC: { label: "IFSC bank code", category: "financial", tier: "conditional", action: "redact" },
  IBAN: { label: "IBAN", category: "financial", tier: "never", action: "redact" },
  UPI_ID: { label: "UPI ID", category: "financial", tier: "never", action: "redact" },
  AMOUNT: { label: "Money amount", category: "financial", tier: "conditional", action: "allow" },
  PASSWORD: { label: "Password", category: "credential", tier: "never", action: "redact" },
  SECRET: { label: "Secret / access key", category: "credential", tier: "never", action: "redact" },
  API_KEY: { label: "API key / token", category: "credential", tier: "never", action: "redact" },
  PRIVATE_KEY: { label: "Private key", category: "credential", tier: "never", action: "redact" },
  OTP: { label: "One-time code", category: "credential", tier: "never", action: "redact" },
  IP_ADDRESS: { label: "IP address", category: "technical", tier: "conditional", action: "redact" },
  MAC_ADDRESS: { label: "MAC address", category: "technical", tier: "conditional", action: "redact" },
  COORD: { label: "GPS coordinates", category: "location", tier: "conditional", action: "redact" },
  MISSION_ID: { label: "Mission / spacecraft ID", category: "organisation", tier: "conditional", action: "redact" },
  TICKET_ID: { label: "Ticket number", category: "organisation", tier: "conditional", action: "redact" },
  LAUNCH_DATE: { label: "Launch date", category: "organisation", tier: "conditional", action: "redact" },
  BADGE_ID: { label: "Staff badge ID", category: "organisation", tier: "never", action: "redact" },
  CLEARANCE: { label: "Clearance level", category: "organisation", tier: "conditional", action: "redact" },
  IMAGE_PII: { label: "Image with personal data", category: "identity", tier: "never", action: "redact" },
  CUSTOM: { label: "Custom term", category: "custom", tier: "never", action: "redact" },
};

/** catalog entry for a type; unknown types are treated as never-tier (fail-safe) */
export function info(type: EntityType): EntityInfo {
  return CATALOG[type] ?? { label: type, category: "custom", tier: "never", action: "redact" };
}
