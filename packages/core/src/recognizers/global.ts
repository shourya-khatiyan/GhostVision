/** identifiers that are not country-specific: ssn, ip/mac, coordinates, dates of birth. */

import { patterns } from "./base";
import { ipv4 } from "../validators";

const DATE = String.raw`(?:\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)?\d{2}|(?:19|20)\d{2}[\/.-]\d{1,2}[\/.-]\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*,?\s+(?:19|20)\d{2})`;

export const global = patterns("global", "core", [
  { type: "SSN", re: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g, score: 0.7, context: ["ssn", "social security"], boost: 0.25, reason: "SSN format" },
  { type: "IP_ADDRESS", re: /\b\d{1,3}(?:\.\d{1,3}){3}\b/g, score: 0.75, validate: ipv4, exclude: ["version", "firmware", "build", "release", "v", "ver"], reason: "IPv4 address" },
  { type: "IP_ADDRESS", re: /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi, score: 0.75, reason: "IPv6 address" },
  { type: "IP_ADDRESS", re: /(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4}(?![\w:])/gi, score: 0.72, reason: "compressed IPv6 address" },
  { type: "MAC_ADDRESS", re: /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, score: 0.78, reason: "MAC address" },
  { type: "COORD", re: /\b\d{1,3}\.\d+\s?[NS],?\s*\d{1,3}\.\d+\s?[EW]\b/gi, score: 0.9, reason: "latitude/longitude" },
  { type: "COORD", re: /(?<![\d.])-?\d{1,2}\.\d{4,},\s*-?\d{1,3}\.\d{4,}(?![\d.])/g, score: 0.7, context: ["lat", "location", "gps", "coordinates", "position"], reason: "decimal lat,long pair" },
  { type: "DOB", re: new RegExp(DATE, "gi"), validate: (v) => { const y = v.match(/(?:19|20)\d{2}/); return !y || Number(y[0]) < new Date().getFullYear(); }, score: 0.25, context: ["dob", "d.o.b", "date of birth", "birth", "born", "birthday"], boost: 0.5, requireContext: true, reason: "date labelled as a birth date" },
]);
