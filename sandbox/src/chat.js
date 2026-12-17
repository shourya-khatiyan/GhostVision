// the demo chatbot. it knows nothing about REDACT: it sends whatever is in the
// prompt box and whatever files are attached, exactly like a real chatbot would.

const API = "http://127.0.0.1:8000/chatbot";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let pending = [];

function addMsg(role, text, files = []) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  el.innerHTML = `<div class="bubble">${files.map((f) => `<span class="fchip">${esc(f.name)}</span>`).join("")}${files.length && text ? "<br>" : ""}<span class="txt"></span></div>`;
  el.querySelector(".txt").textContent = text;
  $("msgs").appendChild(el);
  $("msgs").scrollTop = $("msgs").scrollHeight;
}

function renderPending() {
  $("pending").innerHTML = pending.map((f, i) => `<span class="fchip">${esc(f.name)} <button type="button" data-i="${i}" aria-label="Remove">×</button></span>`).join("");
}
$("pending").addEventListener("click", (e) => {
  const i = e.target.dataset?.i;
  if (i !== undefined) { pending.splice(Number(i), 1); renderPending(); }
});

const b64 = async (file) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

async function send() {
  const text = $("prompt").innerText.trim();
  if (!text && !pending.length) return;
  const files = pending;
  pending = [];
  renderPending();
  $("prompt").textContent = "";
  addMsg("me", text, files);
  try {
    const body = { text, files: await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, b64: await b64(f) }))) };
    const res = await fetch(`${API}/message`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    addMsg("ai", res.ok ? data.reply : `Error: ${data.detail ?? res.status}`);
  } catch {
    addMsg("ai", "The demo server is not running (start it with npm start).");
  }
  refreshLog();
}

$("composer").addEventListener("submit", (e) => { e.preventDefault(); send(); });
$("prompt").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
});
$("attach").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", () => {
  pending.push(...$("file").files);
  $("file").value = "";
  renderPending();
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer?.files.length) { pending.push(...e.dataTransfer.files); renderPending(); }
});
$("prompt").addEventListener("paste", (e) => {
  if (e.clipboardData?.files.length) { e.preventDefault(); pending.push(...e.clipboardData.files); renderPending(); }
});

// ---------- provider log ----------

function highlight(text, leaked) {
  let html = esc(text);
  for (const l of leaked) html = html.split(esc(l)).join(`<mark class="leak">${esc(l)}</mark>`);
  return html.replace(/\[[A-Z][A-Z_]*_\d+\]/g, (t) => `<span class="tok">${t}</span>`);
}

async function refreshLog() {
  try {
    const { entries } = await (await fetch(`${API}/received`)).json();
    $("log").innerHTML = entries.length
      ? entries.map((e) => `<div class="entry ${e.leaked.length ? "bad" : "good"}">
          <div class="verdict">${e.leaked.length ? `${e.leaked.length} real value(s) received` : "No real personal data received"}</div>
          ${e.text ? `<div class="etext">${highlight(e.text, e.leaked)}</div>` : ""}
          ${e.files.map((f) => `<a class="efile" href="${API}/files/${f.id}" target="_blank" rel="noopener">📄 ${esc(f.name)} · ${Math.max(1, Math.round(f.size / 1024))} KB · open what was stored</a>`).join("")}
        </div>`).join("")
      : '<p class="empty">Nothing received yet.</p>';
  } catch {
    $("log").innerHTML = '<p class="empty">Server not reachable.</p>';
  }
}
$("clear").addEventListener("click", async () => {
  await fetch(`${API}/clear`, { method: "POST" }).catch(() => {});
  refreshLog();
});
refreshLog();
