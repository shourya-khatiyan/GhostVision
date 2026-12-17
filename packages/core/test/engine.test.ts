import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, redactText, redactFields, Vault, verhoeff, decide } from "../src/index";

/** build a checksum-valid aadhaar from 11 digits */
function aadhaar(prefix11: string): string {
  for (let d = 0; d <= 9; d++) if (verhoeff(prefix11 + d)) return `${prefix11.slice(0, 4)} ${prefix11.slice(4, 8)} ${prefix11.slice(8)}${d}`;
  throw new Error("no check digit");
}

const types = (text: string) => analyze(text).map((f) => `${f.type}:${f.text}`);

test("finds common personal data in a chat message", () => {
  const a = aadhaar("23456789012");
  const msg = `Hi, I'm Dr. Ananya Krishnan. My Aadhaar is ${a}, PAN ABCPK1234F, phone +91 98450 11234,
email ananya.k@isro.gov.in. Card 4111 1111 1111 1111. Address: 12, MG Road, Bengaluru 560001`;
  const t = types(msg);
  for (const want of ["PERSON:Dr. Ananya Krishnan", `AADHAAR:${a}`, "PAN:ABCPK1234F", "PHONE:+91 98450 11234", "EMAIL:ananya.k@isro.gov.in", "CARD:4111 1111 1111 1111"]) {
    assert.ok(t.includes(want), `missing ${want} in ${t.join(" | ")}`);
  }
  assert.ok(t.some((x) => x.startsWith("ADDRESS:12, MG Road, Bengaluru 560001")), t.join(" | "));
});

test("finds credentials", () => {
  const t = types("db: postgres://admin:S3cr3tPass@db.internal:5432/app\napi_key = sk-proj-abcdefghijklmnopqrstuvwx1234\nmy password is hunter22\nAWS AKIAABCDEFGHIJKLMNOP and OTP is 482913");
  assert.ok(t.includes("PASSWORD:S3cr3tPass"), t.join(" | "));
  assert.ok(t.some((x) => x.startsWith("API_KEY:sk-proj-")), t.join(" | "));
  assert.ok(t.includes("PASSWORD:hunter22"), t.join(" | "));
  assert.ok(t.includes("API_KEY:AKIAABCDEFGHIJKLMNOP"), t.join(" | "));
  assert.ok(t.includes("OTP:482913"), t.join(" | "));
});

test("labels drive names, dob, pin codes and accounts", () => {
  const t = types("Name: MEGHNA PILLAI\nDOB: 14/08/1991\nAccount No: 50100234567890\nPIN code 560001\nDear Rahul,\nRegards,\nSneha Iyer");
  for (const want of ["PERSON:MEGHNA PILLAI", "DOB:14/08/1991", "BANK_ACCOUNT:50100234567890", "PIN_CODE:560001", "PERSON:Rahul", "PERSON:Sneha Iyer"]) {
    assert.ok(t.includes(want), `missing ${want} in ${t.join(" | ")}`);
  }
});

test("does not flag ordinary interface text", () => {
  for (const s of ["Submit Report", "Attitude Control", "Flight Director · Console A", "Order 12345 shipped in 2024", "Meeting on 12/03/2024 at 5pm", "Version 2 of the Overview page"]) {
    assert.deepEqual(types(s), [], s);
  }
});

test("invented aadhaar numbers are only caught with a label", () => {
  assert.equal(redactText("ref 2345 6789 0123 in the ledger").stats.AADHAAR, undefined);
  assert.equal(redactText("Aadhaar: 2345 6789 0123").stats.AADHAAR, 1);
});

test("redactText masks only the spans and keeps the rest", () => {
  const r = redactText("Please email rahul.menon@isro.gov.in about the drift.", { tokenStyle: "square" });
  assert.equal(r.text, "Please email [EMAIL_1] about the drift.");
  assert.equal(r.stats.EMAIL, 1);
});

test("the vault keeps placeholders stable and rehydrates replies", () => {
  const vault = new Vault("square");
  const a = redactText("Dr. Ananya Krishnan approved it.", { vault });
  const b = redactText("Ask Ananya Krishnan, or mail ananya.k@isro.gov.in", { vault });
  assert.equal(a.text, "[PERSON_1] approved it.");
  assert.ok(b.text.startsWith("Ask [PERSON_1]"), b.text);
  const reply = "Sure. I will cc [PERSON_1] at [EMAIL_1]; PERSON_1 is the approver.";
  assert.equal(vault.rehydrate(reply), "Sure. I will cc Dr. Ananya Krishnan at ananya.k@isro.gov.in; Dr. Ananya Krishnan is the approver.");
  const restored = Vault.from(JSON.parse(JSON.stringify(vault.toJSON())));
  assert.equal(restored.lookup("[EMAIL_1]"), "ananya.k@isro.gov.in");
});

test("task profile releases only what the task needs", () => {
  const f = analyze("Ticket ANOM-4471 is open")[0];
  assert.equal(decide(f, { profile: "task", task: "escalate the anomaly" })?.action, "allow");
  assert.equal(decide(f, { profile: "task", task: "notify the engineer" })?.action, "redact");
  assert.equal(decide(f, { profile: "balanced" })?.action, "redact");
});

test("partial and generalize actions", () => {
  const r = redactText("Card 4111 1111 1111 1111, DOB: 14/08/1991", { overrides: { CARD: "partial", DOB: "generalize" } });
  assert.equal(r.text, "Card XXXX XXXX XXXX 1111, DOB: born 1991");
});

test("custom deny-list and allow-list", () => {
  const r = redactText("Project Gaganyaan review with Rahul Menon", { denyList: ["Gaganyaan"], allowList: ["Rahul Menon"], tokenStyle: "square" });
  assert.equal(r.text, "Project [CUSTOM_1] review with Rahul Menon");
});

test("fields use html hints and share one vault", () => {
  const { fields, vault } = redactFields([
    { id: "a", text: "GS-9f3a-KEY-77c1", hint: { type: "SECRET", score: 0.99 } },
    { id: "b", text: "", hint: { type: "IMAGE_PII", score: 0.95 } },
    { id: "c", text: "Owner: Dr. Ananya Krishnan" },
    { id: "d", text: "Submit Report" },
  ]);
  assert.equal(fields[0].text, "<SECRET_1>");
  assert.equal(fields[1].text, "<IMAGE_PII_1>");
  assert.equal(fields[2].text, "Owner: <PERSON_1>");
  assert.equal(fields[3].primary, null);
  assert.equal(vault.lookup("<SECRET_1>"), "GS-9f3a-KEY-77c1");
});

test("addresses: label mid-sentence, wrapped lines, and nothing after the postcode", () => {
  const r = redactText("My address is Address: 45, 3rd Cross,\nIndiranagar, Bengaluru 560038.\nThanking you,\nYours faithfully,", { tokenStyle: "square" });
  assert.equal(r.text, "My address is Address: [ADDRESS_1]\nThanking you,\nYours faithfully,");
});

test("blind-set regressions: intros, accents, fields, keys", () => {
  const t = types("Hi, I'm Nguyen Thi Thu Ha. {\"name\":\"Lucía Fernández Ortega\"} last_name=Kulkarni PAYMENT_API_KEY=f3a9c1e7b2d84a6f9e0c5b7a1d3e8f20");
  for (const want of ["PERSON:Nguyen Thi Thu Ha", "PERSON:Lucía Fernández Ortega", "PERSON:Kulkarni", "SECRET:f3a9c1e7b2d84a6f9e0c5b7a1d3e8f20"]) {
    assert.ok(t.includes(want), `missing ${want} in ${t.join(" | ")}`);
  }
  assert.deepEqual(types("Router firmware 4.2.10.118 and request_id=7c9e6679-7425-40de-944b-e07fc1f90ae7"), []);
});

test("strict rehydration: brackets only, credentials never re-shown", () => {
  const vault = new Vault("square");
  redactText("Priya Sharma, password: hunter22", { vault });
  assert.equal(vault.rehydrate("PERSON_1 and [PERSON_1]", { bare: false }), "PERSON_1 and Priya Sharma");
  assert.equal(vault.rehydrate("[PASSWORD_1]", { skipTypes: new Set(["PASSWORD"]) }), "[PASSWORD_1]");
});

const deva = (s: string) => s.replace(/\d/g, (d) => String.fromCharCode(0x966 + +d));

test("hindi: aadhaar written in devanagari digits passes verhoeff and keeps the original text", () => {
  const a = deva(aadhaar("23456789012"));
  assert.ok(types(`मेरा आधार नंबर ${a} है।`).includes(`AADHAAR:${a}`));
  // a non-checksum number without a label stays low score and is not masked
  assert.equal(redactText(`संदर्भ ${deva("2345 6789 0123")} देखें`).stats.AADHAAR, undefined);
});

test("hindi: names after cue words, phone and PIN with hindi labels", () => {
  const t = types("नाम: रमेश कुमार वर्मा\nपिता का नाम: सुरेश वर्मा\nमोबाइल: ९८७६५ ४३२१०\nपता: ग्राम रामपुर, तहसील सदर, ज़िला सीतापुर, पिन २६१००१");
  for (const want of ["PERSON:रमेश कुमार वर्मा", "PERSON:सुरेश वर्मा", "PHONE:९८७६५ ४३२१०"]) assert.ok(t.includes(want), `missing ${want} in ${t.join(" | ")}`);
  assert.ok(t.some((x) => x.startsWith("ADDRESS:ग्राम रामपुर")), t.join(" | "));
  assert.ok(types("श्रीमती सुनीता देवी पत्नी श्री राजेश यादव ने शिकायत की").includes("PERSON:सुनीता देवी"));
});

test("hindi: mixed hinglish sentence", () => {
  const a = aadhaar("34567890123");
  const t = types(`Mera naam Rahul Sharma hai, mera आधार ${a} aur PAN ABCPS1234K hai, खाता संख्या 123456789012`);
  for (const want of ["PERSON:Rahul Sharma", `AADHAAR:${a}`, "PAN:ABCPS1234K", "BANK_ACCOUNT:123456789012"]) assert.ok(t.includes(want), `missing ${want} in ${t.join(" | ")}`);
});

test("hindi: ordinary hindi text is left alone", () => {
  for (const s of ["आज मौसम बहुत अच्छा है और हम बाज़ार जा रहे हैं।", "नाम में क्या रखा है?", "ग्रामीण क्षेत्रों में ५०० किसानों को लाभ मिला।", "बैठक २०२४ में हुई थी, कुल १२ सदस्य थे।"]) {
    assert.deepEqual(types(s), [], s);
  }
});

test("hindi: vault tokens are stable for unicode values and rehydrate", () => {
  const vault = new Vault("square");
  const a = redactText("नाम: रमेश वर्मा, मोबाइल ९८७६५४३२१०", { vault });
  const b = redactText("रमेश वर्मा का नंबर 9876543210 है", { vault });
  assert.ok(!a.text.includes("रमेश") && !a.text.includes("९८७६५"), a.text);
  assert.ok(b.text.includes("[PHONE_1]"), b.text);
  assert.equal(vault.rehydrate(a.text), "नाम: रमेश वर्मा, मोबाइल ९८७६५४३२१०");
});

test("a broken %-escape in a form field does not stop detection", () => {
  const r = analyze("name=Priya%zzSharma&phone=9876543210");
  assert.ok(r.some((e) => e.type === "PHONE"));
});
