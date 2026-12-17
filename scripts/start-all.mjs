// Start the whole REDACT stack with one command: build the extension,
// then run the FastAPI server and the sandbox demo site together.
// Ctrl+C stops both. Works on Windows, macOS and Linux.
import { spawn, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";

// use the server venv when it exists, otherwise fall back to system python
const venvPython = join(root, "server", ".venv", isWin ? "Scripts/python.exe" : "bin/python");
const python = existsSync(venvPython) ? venvPython : isWin ? "python" : "python3";

// 1. build the extension so chrome://extensions can load extension/dist
console.log("[build] extension");
execSync("npm run build:extension", { cwd: root, stdio: "inherit", shell: true });

// 2. start every long-running process and prefix its output with its name
const procs = [
  { name: "server", cmd: python, args: ["-m", "app.main"], cwd: join(root, "server") },
  { name: "sandbox", cmd: "npm", args: ["run", "dev:sandbox"], cwd: root },
  { name: "landing", cmd: "npm", args: ["run", "dev:landing"], cwd: root },
  { name: "gateway", cmd: "npm", args: ["run", "dev:gateway"], cwd: root },
];

const children = procs.map(({ name, cmd, args, cwd }) => {
  console.log(`[${name}] starting: ${cmd} ${args.join(" ")}`);
  const child = spawn(cmd, args, { cwd, shell: true, env: process.env });
  const tag = `[${name}] `;
  const pipe = (stream) =>
    stream.on("data", (chunk) =>
      String(chunk)
        .split(/\r?\n/)
        .filter((line) => line.length > 0)
        .forEach((line) => console.log(tag + line)),
    );
  pipe(child.stdout);
  pipe(child.stderr);
  child.on("exit", (code) => console.log(`${tag}exited with code ${code}`));
  return child;
});

console.log("\nREDACT is starting.");
console.log("  server:  http://127.0.0.1:8000");
console.log("  sandbox: http://localhost:5180");
console.log("  landing: http://localhost:5190  (playground, agent demo, dashboard)");
console.log("  chatbot: http://localhost:5180/chat.html  (demo chatbot for Chat Shield)");
console.log("  gateway: http://127.0.0.1:8787/v1/chat/completions  (OpenAI-compatible privacy proxy)");
console.log("  extension: load extension/dist in chrome://extensions (Developer mode)\n");

// 3. stop all children on Ctrl+C or SIGTERM
const stop = () => {
  for (const child of children) {
    if (isWin) spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { shell: true });
    else child.kill("SIGTERM");
  }
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
