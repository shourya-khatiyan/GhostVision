/** starts the privacy gateway. reads settings from the repo .env when present. */

import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createGateway } from "./gateway";

const envFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const handler = createGateway({
  upstreamBaseUrl: env.GATEWAY_UPSTREAM_URL || env.NIM_BASE_URL || "https://integrate.api.nvidia.com/v1",
  upstreamApiKey: env.GATEWAY_UPSTREAM_KEY || env.NIM_API_KEY || "",
  profile: (env.GATEWAY_PROFILE as "strict" | "balanced") || "balanced",
  denyList: (env.GATEWAY_DENYLIST || "").split(",").map((s) => s.trim()).filter(Boolean),
  maxBody: 2 * 1024 * 1024,
  localBaseUrl: env.GATEWAY_LOCAL_URL || undefined,
  localOnly: env.GATEWAY_ROUTE === "local",
});

const host = env.GATEWAY_HOST || "127.0.0.1";
const port = Number(env.GATEWAY_PORT || 8787);
createServer(handler).listen(port, host, () => console.log(`REDACT gateway on http://${host}:${port} (OpenAI-compatible: /v1/chat/completions)`));
