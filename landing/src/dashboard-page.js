import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-mono/400.css";
import { apiBase } from "./data.js";
import { mountDashboard } from "./dashboard.js";
import { smoothScroll } from "./lib/motion.js";
import { soundToggle } from "./lib/sound.js";

document.getElementById("sound-slot").replaceWith(soundToggle());
smoothScroll();

mountDashboard(document.getElementById("dash"));

document.getElementById("clear").addEventListener("click", async () => {
  if (!confirm("Delete all recorded runs from the server?")) return;
  await fetch(`${apiBase()}/analytics/clear`, { method: "POST" }).catch(() => {});
  location.reload();
});
