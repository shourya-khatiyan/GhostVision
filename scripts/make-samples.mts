// builds the synthetic sample documents in samples/ used for demos and tests.
// every person, number and key in them is invented. run: npx tsx scripts/make-samples.mts

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { strToU8, zipSync } from "fflate";
import { verhoeff } from "@redact/core";

const dir = join(process.cwd(), "samples");

/** an aadhaar-format number with a valid checksum (still fictional) */
function aadhaar(prefix: string): string {
  for (let d = 0; d <= 9; d++) if (verhoeff(prefix + d)) return `${prefix.slice(0, 4)} ${prefix.slice(4, 8)} ${prefix.slice(8)}${d}`;
  throw new Error("no check digit");
}

const RECORD = [
  "EMPLOYEE RECORD - CONFIDENTIAL",
  "",
  "Name: Sneha Iyer",
  "Date of Birth: 22/11/1989",
  `Aadhaar: ${aadhaar("49875632104")}`,
  "PAN: BQRPI4821L",
  "Mobile: +91 99860 55712",
  "Email: sneha.iyer@isro.gov.in",
  "Address: 7, Lake View Layout, JP Nagar, Bengaluru 560078",
  "Bank Account No: 31450200087654",
  "IFSC: HDFC0001234",
  "Salary card: 4111 1111 1111 1111",
  "",
  "Role: Propulsion Engineer, Liquid Propulsion Systems Centre",
  "Reporting manager: Dr. Ananya Krishnan",
  "Notes: Cleared for L5 access. Emergency contact Vikram Rao, +91 90080 33190.",
];

async function recordPdf() {
  const doc = await PDFDocument.create();
  doc.setAuthor("Sneha Iyer");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  let y = 780;
  for (const [i, line] of RECORD.entries()) {
    page.drawText(line, { x: 56, y, size: i === 0 ? 16 : 12, font: i === 0 ? bold : font, color: rgb(0.08, 0.09, 0.11) });
    y -= i === 0 ? 30 : 22;
  }
  page.drawText("Synthetic sample for REDACT demos. No real person.", { x: 56, y: 60, size: 9, font, color: rgb(0.4, 0.4, 0.4) });
  writeFileSync(join(dir, "employee-record.pdf"), await doc.save());
}

async function scannedPdf() {
  // the page image is rendered once from html (see docs); skip when it is not present
  const scan = join(dir, ".letter-scan.png");
  if (!existsSync(scan)) return console.log("skip scanned-letter.pdf (no .letter-scan.png)");
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(readFileSync(scan));
  doc.addPage([595, 842]).drawImage(png, { x: 0, y: 0, width: 595, height: 842 });
  writeFileSync(join(dir, "scanned-letter.pdf"), await doc.save());
}

function docx() {
  const paras = [
    "Incident report INC-20931",
    "Reported by: Vikram Rao (vikram.rao@isro.gov.in, +91 90080 33190)",
    "On 3 March the ground-station VPN gateway at 10.24.8.17 rejected logins. Root cause: the service account password was rotated without updating the config.",
    "Old config line: password = Gs!2026#Telemetry",
    "Staging API key found in the logs: sk-proj-Q7xv2LmP9rT4yZ8wB1nC6dE3fH5jK0aS",
    "Customer impact: none. Please contact Meghna Pillai on 97310 44821 for the follow-up audit.",
  ];
  const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r></w:p>`;
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.map(p).join("")}</w:body></w:document>`,
    "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Incident report</dc:title><dc:creator>Vikram Rao</dc:creator><cp:lastModifiedBy>Meghna Pillai</cp:lastModifiedBy></cp:coreProperties>`,
  };
  writeFileSync(join(dir, "incident-report.docx"), zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

function chatLog() {
  writeFileSync(join(dir, "support-chat.txt"), [
    "Customer: Hi, this is Priya Sharma. My card 5500 0000 0000 0004 was charged twice.",
    "Agent: Sorry about that. Can you confirm the registered mobile?",
    "Customer: 98765 43210. Also the OTP I got is 739201, is that related?",
    "Agent: Never share OTPs. Please send the refund to your UPI instead.",
    "Customer: Sure, it's priya.sharma@okhdfcbank. Account holder Priya Sharma, A/c no 001234567890, IFSC ICIC0000456.",
    "Customer: My DOB is 05/07/1994 if you need to verify.",
  ].join("\n") + "\n");
}

await recordPdf();
await scannedPdf();
docx();
chatLog();
console.log("samples written to", dir);
