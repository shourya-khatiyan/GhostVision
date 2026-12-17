/**
 * the privacy gateway as a plain request handler (no framework), so it can be
 * mounted in any node http server and tested without a network.
 *
 * POST /v1/chat/completions  openai-compatible. masks every message, forwards to the
 *                            upstream llm, puts real values back into the reply.
 * POST /v1/redact            mask one text and return what was hidden.
 * GET  /v1/audit             recent requests: counts per type only, never values.
 * GET  /health
 *
 * local ai mode: when localBaseUrl is set and either localOnly is on or the request has
 * header `x-redact-route: local`, the chat goes to the local model server instead of the
 * cloud. masking still applies (defence in depth). if the local server is down the
 * request fails with 503; it never falls back to the cloud.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { redactText, Vault, type Profile } from "@redact/core";

export interface GatewayConfig {
  upstreamBaseUrl: string;
  upstreamApiKey: string;
  profile: Profile;
  denyList: string[];
  /** max request body in bytes */
  maxBody: number;
  /** openai-compatible local model server, e.g. http://127.0.0.1:11434/v1 (ollama) */
  localBaseUrl?: string;
  /** send every chat to the local server; the cloud is never used */
  localOnly?: boolean;
}

interface AuditEntry {
  ts: number;
  route: string;
  model?: string;
  /** which model server the chat went to */
  target?: "local" | "cloud";
  hidden: Record<string, number>;
  messages: number;
}

const PLACEHOLDER_NOTE =
  "Some values in this conversation were replaced on the user's device with placeholders such as [PERSON_1] or [EMAIL_2]. " +
  "Treat each placeholder as the real value it stands for. Repeat placeholders exactly when you need to refer to them. " +
  "Never guess, invent or ask for the real values.";

type Part = { type: string; text?: string; [k: string]: unknown };
type Message = { role: string; content: string | Part[] | null; [k: string]: unknown };

export function createGateway(cfg: GatewayConfig) {
  const audit: AuditEntry[] = [];
  const record = (e: AuditEntry) => {
    audit.push(e);
    if (audit.length > 200) audit.shift();
  };

  async function readJson(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > cfg.maxBody) throw Object.assign(new Error("request body too large"), { status: 413 });
      chunks.push(c as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      throw Object.assign(new Error("body is not valid JSON"), { status: 400 });
    }
  }

  function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  }

  /** mask every text in the conversation with one vault so placeholders stay consistent */
  function maskMessages(messages: Message[], vault: Vault, hidden: Record<string, number>): Message[] {
    const mask = (text: string) => {
      const r = redactText(text, { vault, profile: cfg.profile, denyList: cfg.denyList });
      for (const [k, v] of Object.entries(r.stats)) hidden[k] = (hidden[k] ?? 0) + v;
      return r.text;
    };
    return messages.map((m) => {
      if (typeof m.content === "string") return { ...m, content: mask(m.content) };
      if (Array.isArray(m.content)) {
        return { ...m, content: m.content.map((p) => (p.type === "text" && typeof p.text === "string" ? { ...p, text: mask(p.text) } : p)) };
      }
      return m;
    });
  }

  async function chat(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    if (!Array.isArray(body.messages)) return send(res, 400, { error: { message: "messages must be an array" } });
    const vault = new Vault("square");
    const hidden: Record<string, number> = {};
    const masked = maskMessages(body.messages, vault, hidden);
    const total = Object.values(hidden).reduce((a, b) => a + b, 0);
    const messages = total ? [{ role: "system", content: PLACEHOLDER_NOTE }, ...masked] : masked;

    const target = cfg.localOnly || req.headers["x-redact-route"] === "local" ? "local" : "cloud";
    const entry = { ts: Date.now(), route: "chat", model: body.model, target, hidden, messages: body.messages.length } as const;
    if (target === "local" && !cfg.localBaseUrl) {
      record(entry);
      return send(res, 503, { error: { message: "local route requested but GATEWAY_LOCAL_URL is not set; refusing to use the cloud" } });
    }
    const base = target === "local" ? cfg.localBaseUrl! : cfg.upstreamBaseUrl;
    let upstream: Response;
    try {
      upstream = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        // the cloud key is never sent to the local server
        headers: { "content-type": "application/json", ...(target === "cloud" ? { authorization: `Bearer ${cfg.upstreamApiKey}` } : {}) },
        // streaming is answered as one chunk after rehydration, see below
        body: JSON.stringify({ ...body, messages, stream: false }),
      });
    } catch {
      record(entry);
      if (target === "local") return send(res, 503, { error: { message: "local model server is unreachable; refusing to fall back to the cloud" } });
      throw Object.assign(new Error("cloud model server is unreachable"), { status: 502 });
    }
    const data: any = await upstream.json().catch(() => ({ error: { message: `upstream returned ${upstream.status}` } }));
    record(entry);
    if (!upstream.ok) return send(res, upstream.status, data);

    for (const c of data.choices ?? []) {
      if (typeof c.message?.content === "string") c.message.content = vault.rehydrate(c.message.content);
    }
    const headers = { "x-redact-hidden": String(total), "x-redact-route": target };
    if (!body.stream) return send(res, 200, data, headers);

    // the client asked for a stream: send the finished, rehydrated answer as one sse chunk
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", ...headers });
    const chunk = {
      id: data.id, object: "chat.completion.chunk", created: data.created, model: data.model,
      choices: (data.choices ?? []).map((c: any) => ({ index: c.index, delta: { role: "assistant", content: c.message?.content ?? "" }, finish_reason: c.finish_reason })),
    };
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    res.end("data: [DONE]\n\n");
  }

  async function redact(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    if (typeof body.text !== "string") return send(res, 400, { error: { message: "text must be a string" } });
    const r = redactText(body.text, {
      vault: new Vault(body.tokenStyle === "angle" ? "angle" : "square"),
      profile: (["strict", "balanced", "task"] as const).includes(body.profile) ? body.profile : cfg.profile,
      task: typeof body.task === "string" ? body.task : undefined,
      denyList: [...cfg.denyList, ...(Array.isArray(body.denyList) ? body.denyList.filter((x: unknown) => typeof x === "string") : [])],
    });
    record({ ts: Date.now(), route: "redact", hidden: r.stats, messages: 1 });
    // originals are returned only to the caller that sent them; they are never logged
    send(res, 200, { text: r.text, stats: r.stats, replacements: r.replacements.map(({ type, start, end, replacement, score, reason }) => ({ type, start, end, replacement, score, reason })) });
  }

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? "/", "http://gateway");
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { status: "ok", upstream: cfg.upstreamBaseUrl, local: cfg.localBaseUrl ?? null, localOnly: !!cfg.localOnly, profile: cfg.profile });
      if (req.method === "GET" && url.pathname === "/v1/audit") return send(res, 200, { entries: [...audit].reverse() });
      if (req.method === "POST" && url.pathname === "/v1/redact") return await redact(req, res);
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") return await chat(req, res);
      send(res, 404, { error: { message: "not found" } });
    } catch (e: any) {
      send(res, e.status ?? 502, { error: { message: e.message ?? "gateway error" } });
    }
  };
}
