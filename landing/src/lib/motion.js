// shared motion setup: lenis smooth scroll driven by gsap's ticker, scrolltrigger
// registered once, and a reduced-motion flag every page respects.

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export { gsap, ScrollTrigger };

/** start smooth scrolling (skipped when the user prefers reduced motion) */
export function smoothScroll() {
  if (reduced) return null;
  const lenis = new Lenis({ lerp: 0.1 });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  // in-page anchor links scroll smoothly too
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a) return;
    const target = document.querySelector(a.getAttribute("href"));
    if (target) { e.preventDefault(); lenis.scrollTo(target, { offset: -20 }); }
  });
  return lenis;
}

/**
 * each [data-theme] section recolors the page as it reaches the middle of the
 * screen, so sections feel like different rooms with a soft cross-fade between them.
 */
export function sectionThemes() {
  const root = document.documentElement;
  for (const s of document.querySelectorAll("[data-theme]")) {
    ScrollTrigger.create({
      trigger: s,
      start: "top 55%",
      end: "bottom 55%",
      onToggle: (self) => self.isActive && (root.dataset.theme = s.dataset.theme),
    });
  }
}

/** reveal [data-reveal] children with a short rise as they enter */
export function reveals() {
  if (reduced) return;
  ScrollTrigger.batch("[data-reveal]", {
    start: "top 85%",
    onEnter: (els) => gsap.fromTo(els, { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: "power3.out", stagger: 0.08, overwrite: true }),
  });
}

/** count a number up when it scrolls into view */
export function countUp(el, to, { decimals = 0, suffix = "" } = {}) {
  const obj = { v: 0 };
  const draw = () => (el.textContent = obj.v.toFixed(decimals) + suffix);
  if (reduced) { obj.v = to; return draw(); }
  ScrollTrigger.create({ trigger: el, start: "top 90%", once: true, onEnter: () => gsap.to(obj, { v: to, duration: 1.6, ease: "power2.out", onUpdate: draw }) });
  draw();
}
