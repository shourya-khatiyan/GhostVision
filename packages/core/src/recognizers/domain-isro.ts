/**
 * a domain pack for the space-agency demo console. shows how an organisation adds
 * its own identifiers (badge ids, ticket ids, mission names) without touching the engine.
 */

import { patterns } from "./base";

export const isro = patterns("isro", "domain-isro", [
  { type: "BADGE_ID", re: /\bISRO-[A-Z]{2,4}-\d{3,6}\b/g, score: 0.93, reason: "staff badge id format" },
  { type: "TICKET_ID", re: /\b(?:ANOM|TCK|INC|BUG)-\d{3,6}\b/g, score: 0.85, reason: "ticket number format" },
  { type: "MISSION_ID", re: /\b(?:GSLV|PSLV|LVM3|SSLV|NVS|IRNSS|GSAT|RISAT|CARTOSAT|OCEANSAT|CHANDRAYAAN|ADITYA)-?[A-Z]?\d{1,3}[A-Z]?(?:\/[A-Z]{2,6}-\d{2,3}[A-Z]?)?(?:-\d{4}[A-Z])?\b/g, score: 0.8, reason: "mission or spacecraft identifier" },
  { type: "LAUNCH_DATE", re: /\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}\s?IST\b/g, score: 0.6, context: ["launch", "window", "t-0", "liftoff"], boost: 0.2, reason: "date-time in IST (schedule)" },
  { type: "LAUNCH_DATE", re: /\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}\b/g, score: 0.6, context: ["launch", "window", "t-0", "liftoff"], requireContext: true, reason: "date-time near a launch word" },
]);
