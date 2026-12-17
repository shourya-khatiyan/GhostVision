import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createGateway } from "../src/gateway";

/** start a server on a free port */
function listen(handler: Parameters<typeof createServer>[1]): Promise<{ server: Server; url: string }> {
  return new Promise((ok) => {
    const server = createServer(handler).listen(0, "127.0.0.1", () => ok({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
  });
}

test("chat completions: upstream sees placeholders, client sees real values", async () => {
  let seen: any = null;
  // fake llm: echoes who to contact, using the placeholder it was given
  const upstream = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    seen = JSON.parse(Buffer.concat(chunks).toString());
    const user = seen.messages.find((m: any) => m.role === "user").content as string;
    const email = user.match(/\[EMAIL_\d+\]/)?.[0] ?? "nobody";
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "x", created: 1, model: "fake", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: `Draft sent to ${email}.` } }] }));
  });
  const gw = await listen(createGateway({ upstreamBaseUrl: upstream.url, upstreamApiKey: "k", profile: "balanced", denyList: [], maxBody: 1e6 }));
  try {
    const r = await fetch(`${gw.url}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "Email rahul.menon@isro.gov.in, phone +91 98450 11234, about the drift." }] }),
    });
    const body = await r.json();
    const raw = JSON.stringify(seen);
    assert.ok(!raw.includes("rahul.menon@isro.gov.in") && !raw.includes("98450"), raw);
    assert.equal(seen.messages[0].role, "system");
    assert.equal(body.choices[0].message.content, "Draft sent to rahul.menon@isro.gov.in.");
    assert.equal(r.headers.get("x-redact-hidden"), "2");

    const audit = await (await fetch(`${gw.url}/v1/audit`)).json();
    assert.deepEqual(audit.entries[0].hidden, { EMAIL: 1, PHONE: 1 });
    assert.ok(!JSON.stringify(audit).includes("rahul"));
  } finally {
    gw.server.close();
    upstream.server.close();
  }
});

test("redact endpoint and input validation", async () => {
  const gw = await listen(createGateway({ upstreamBaseUrl: "http://127.0.0.1:9", upstreamApiKey: "", profile: "balanced", denyList: ["Gaganyaan"], maxBody: 200 }));
  try {
    const ok = await (await fetch(`${gw.url}/v1/redact`, { method: "POST", body: JSON.stringify({ text: "Gaganyaan key sk-proj-abcdefghijklmnopqrstuvwx1234" }) })).json();
    assert.equal(ok.text, "[CUSTOM_1] key [API_KEY_1]");
    assert.equal(ok.replacements[0].original, undefined);
    const bad = await fetch(`${gw.url}/v1/redact`, { method: "POST", body: "{not json" });
    assert.equal(bad.status, 400);
    const big = await fetch(`${gw.url}/v1/redact`, { method: "POST", body: JSON.stringify({ text: "x".repeat(500) }) });
    assert.equal(big.status, 413);
  } finally {
    gw.server.close();
  }
});

test("local ai mode: routes to the local server, keeps masking, never falls back to cloud", async () => {
  let cloudHits = 0;
  let localAuth: string | undefined = "unset";
  let localSeen = "";
  const cloud = await listen((_req, res) => { cloudHits++; res.end("{}"); });
  const local = await listen(async (req, res) => {
    localAuth = req.headers.authorization;
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    localSeen = Buffer.concat(chunks).toString();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: "ok" } }] }));
  });
  const body = JSON.stringify({ model: "m", messages: [{ role: "user", content: "mail rahul.menon@isro.gov.in" }] });
  const post = (url: string, headers: Record<string, string> = {}) => fetch(`${url}/v1/chat/completions`, { method: "POST", headers, body });
  const onlyLocal = await listen(createGateway({ upstreamBaseUrl: cloud.url, upstreamApiKey: "secret", profile: "balanced", denyList: [], maxBody: 1e6, localBaseUrl: local.url, localOnly: true }));
  const deadLocal = await listen(createGateway({ upstreamBaseUrl: cloud.url, upstreamApiKey: "secret", profile: "balanced", denyList: [], maxBody: 1e6, localBaseUrl: "http://127.0.0.1:9", localOnly: true }));
  const noLocal = await listen(createGateway({ upstreamBaseUrl: cloud.url, upstreamApiKey: "secret", profile: "balanced", denyList: [], maxBody: 1e6 }));
  try {
    const r = await post(onlyLocal.url, { "x-redact-route": "cloud" });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-redact-route"), "local");
    assert.ok(!localSeen.includes("rahul.menon") && localSeen.includes("[EMAIL_1]"), localSeen);
    assert.equal(localAuth, undefined);
    assert.equal((await (await fetch(`${onlyLocal.url}/v1/audit`)).json()).entries[0].target, "local");

    const down = await post(deadLocal.url);
    assert.equal(down.status, 503);
    assert.match((await down.json()).error.message, /refusing to fall back/);

    const missing = await post(noLocal.url, { "x-redact-route": "local" });
    assert.equal(missing.status, 503);
    assert.equal(cloudHits, 0);
  } finally {
    for (const s of [onlyLocal, deadLocal, noLocal, cloud, local]) s.server.close();
  }
});
