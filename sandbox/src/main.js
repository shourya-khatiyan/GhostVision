// sandbox demo logic. draws a badge image with baked-in text (invisible to the DOM)
// and wires up the action buttons so the ghostvision executor has real targets to click.

function drawBadge() {
  const img = document.getElementById("badge");
  if (!img) return;
  const c = document.createElement("canvas");
  c.width = 720;
  c.height = 260;
  const ctx = c.getContext("2d");

  // card background
  const grad = ctx.createLinearGradient(0, 0, 720, 260);
  grad.addColorStop(0, "#12224a");
  grad.addColorStop(1, "#0b1020");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 720, 260);
  ctx.strokeStyle = "#2a3c66";
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 708, 248);

  // header
  ctx.fillStyle = "#4da3ff";
  ctx.font = "bold 26px Segoe UI, sans-serif";
  ctx.fillText("ISRO // ACCESS BADGE", 28, 48);

  // baked-in PII (this is the point: only vision+OCR can read it)
  ctx.fillStyle = "#e6ecff";
  ctx.font = "20px Segoe UI, sans-serif";
  ctx.fillText("Name:  Meghna Pillai", 28, 100);
  ctx.fillText("Badge ID:  ISRO-BLR-88213", 28, 134);
  ctx.fillText("Phone:  +91 97310 44821", 28, 168);
  ctx.fillText("Email:  meghna.pillai@isro.gov.in", 28, 202);

  ctx.fillStyle = "#ffca4d";
  ctx.font = "12px Segoe UI, sans-serif";
  ctx.fillText("CONFIDENTIAL - internal identity credential", 28, 236);

  img.src = c.toDataURL("image/png");
}

function toast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => (t.hidden = true), 2600);
}

function wireActions() {
  const map = {
    "btn-ack": "Anomaly acknowledged.",
    "btn-escalate": "Anomaly ANOM-4471 escalated to L1 review.",
    "btn-report": "Draft report generated.",
  };
  for (const [id, msg] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("click", () => toast(msg));
  }
  const form = document.getElementById("report-form");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      toast("Anomaly report submitted.");
    });
  }
}

drawBadge();
wireActions();
