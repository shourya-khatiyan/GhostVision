// landing page: a ~2 minute scroll story. each scene is pinned while scroll drives
// its timeline; sounds mark the key moments (off until the visitor turns them on).

import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/600.css";
import { gsap, ScrollTrigger, reduced, smoothScroll, sectionThemes, reveals, countUp } from "./lib/motion.js";
import { play, soundToggle } from "./lib/sound.js";
import { scramble } from "./lib/scramble.js";
import { mountHero } from "./story/hero3d.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

$("#sound-slot").replaceWith(soundToggle());
smoothScroll();

/** pin a scene's stage and drive a timeline with scroll */
function scene(id, length, build) {
  const stage = $(`#${id} .stage`);
  const tl = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: reduced ? undefined : { trigger: stage, start: "top top", end: `+=${length}%`, pin: true, scrub: 0.6 },
  });
  // build may return update(progress) for class swaps and counters, so they follow scroll both ways
  const update = build(tl, stage);
  if (update) tl.eventCallback("onUpdate", () => update(tl.progress()));
  if (reduced) tl.progress(1);
  update?.(reduced ? 1 : 0);
  return tl;
}

/** turn a class on for each element in turn between two progress points (off again when scrolling back) */
function lightAt(els, from, to, cls = "on", sound) {
  return (p) =>
    els.forEach((el, i) => {
      const on = p >= from + ((to - from) * i) / Math.max(1, els.length - 1);
      if (on === el.classList.contains(cls)) return;
      el.classList.toggle(cls, on);
      if (on && sound) play(sound);
    });
}

/** count [data-to] numbers from zero between two progress points */
function countAt(els, from, to) {
  return (p) =>
    els.forEach((el) => {
      const k = Math.min(1, Math.max(0, (p - from) / (to - from)));
      const d = el.dataset;
      el.textContent = (d.prefix ?? "") + (d.to * k).toFixed(Number(d.dec ?? 0)) + (d.suffix ?? "");
    });
}

/**
 * swap text at scroll thresholds, both ways: scrolling down scrambles to the new
 * text, scrolling back puts the original back.
 */
function swapAt(els, attr, from, to, cls) {
  els.forEach((el) => (el.dataset.orig = el.textContent));
  return (p) =>
    els.forEach((el, i) => {
      const at = from + ((to - from) * i) / Math.max(1, els.length - 1);
      const on = el.classList.contains(cls);
      if (p >= at && !on) {
        el.classList.add(cls);
        scramble(el, el.getAttribute(attr), { sound: true });
        if (cls === "real") play("restore");
      } else if (p < at && on) {
        el.classList.remove(cls);
        el.textContent = el.dataset.orig;
      }
    });
}

// 0. hero: the 3d stream speeds up and the camera turns as you scroll away
const hero = mountHero($("#hero3d"));
ScrollTrigger.create({ trigger: ".hero", start: "top top", end: "bottom top", scrub: true, onUpdate: (s) => hero.progress(s.progress) });

// 1. you already paste secrets: snippets drop into a chat box while the share counts up
scene("s-paste", 90, (tl, stage) => {
  tl.from($$(".fall", stage), { y: -220, opacity: 0, stagger: 0.25, duration: 0.5, ease: "power2.in" }).to({}, { duration: 0.4 });
  return countAt($$("[data-to]", stage), 0.1, 0.8);
});

// 2. samsung: code flies into the chat, then the ban stamp lands
scene("s-samsung", 80, (tl, stage) => {
  tl.from($$(".code span", stage), { x: -60, opacity: 0, stagger: 0.12, duration: 0.3 })
    .from($(".say", stage), { y: 20, opacity: 0, duration: 0.3 })
    .call(() => play("alarm"))
    .fromTo($(".stamp", stage), { scale: 2.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.25, ease: "power3.in" })
    .to({}, { duration: 0.4 });
});

// 3. after send: one message, five ways out, lit one by one
scene("s-exits", 110, (tl, stage) => {
  tl.from($(".send-pill", stage), { x: -40, opacity: 0, duration: 0.2 }).to({}, { duration: 1 });
  const cards = lightAt($$(".exit", stage), 0.2, 0.85, "on", "tick");
  const lines = lightAt($$(".exit-lines path", stage), 0.2, 0.85);
  return (p) => { cards(p); lines(p); };
});

// 4. agents: a hidden line on a page shows itself, then the otp flies out
scene("s-agent", 90, (tl, stage) => {
  tl.from($(".page-card", stage), { y: 30, opacity: 0, duration: 0.2 })
    .to({}, { duration: 0.3 })
    .from($(".bot", stage), { opacity: 0, duration: 0.15 })
    .fromTo($(".otp-fly", stage), { x: -40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.3 })
    .from($(".thief", stage), { scale: 0.8, opacity: 0, duration: 0.15 })
    .to({}, { duration: 0.3 });
  return lightAt([$(".hidden-cmd", stage)], 0.3, 0.3, "on", "alarm");
});

// 5. bans: tiles turn red one by one
scene("s-bans", 80, (tl, stage) => {
  tl.to({}, { duration: 1 });
  return lightAt($$(".ban", stage), 0.1, 0.8, "on", "tick");
});

// 6. cost: rupee figures count up
scene("s-cost", 80, (tl, stage) => {
  tl.from($$(".stat", stage), { y: 30, opacity: 0, stagger: 0.1, duration: 0.3 }).to({}, { duration: 0.7 });
  return countAt($$("[data-to]", stage), 0.15, 0.8);
});

// 7. the choice: both old roads get crossed out, the third lights up
scene("s-choice", 90, (tl, stage) => {
  tl.from($$(".path", stage), { y: 60, stagger: 0.15, duration: 0.25 })
    .from($(".quote", stage), { opacity: 0, duration: 0.2 })
    .to({}, { duration: 0.6 });
  const bad = lightAt($$(".path.bad", stage), 0.45, 0.55, "x", "redact");
  const good = lightAt([$(".path.good", stage)], 0.75, 0.75, "on", "done");
  return (p) => { bad(p); good(p); };
});

// 2. caught on device: a scan beam turns each value into a token
scene("s-catch", 130, (tl, stage) => {
  const swap = swapAt($$(".pii", stage), "data-token", 0.3, 0.75, "done");
  tl.from($(".chat-card", stage), { scale: 0.94, opacity: 0, duration: 0.3 })
    .to($(".beam", stage), { x: () => $(".chat-card", stage).offsetWidth + 40, duration: 1 })
    .from($$(".chips-row span", stage), { opacity: 0, y: 16, stagger: 0.08, duration: 0.3 });
  return swap;
});

// 3. only tokens travel: packets ride the route, real values bounce off the border
scene("s-travel", 140, (tl, stage) => {
  const route = $("#route", stage);
  const len = route.getTotalLength();
  const packets = $$(".packet", stage);
  const state = { t: 0 };
  const place = () =>
    packets.forEach((g, i) => {
      const local = Math.min(1, Math.max(0, state.t * 1.8 - i * 0.4));
      const pt = route.getPointAtLength(local * len);
      g.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
      g.style.opacity = local > 0 ? 1 : 0;
    });
  place();
  tl.call(() => play("lock"))
    .to(state, { t: 1, duration: 1.2, onUpdate: place })
    .call(() => play("whoosh"), null, 0.2)
    .fromTo($(".blocked", stage), { x: -40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.25 }, 0.3)
    .to($(".blocked", stage), { x: -12, duration: 0.08, yoyo: true, repeat: 3 }, 0.55);
});

// 4. answers return: tokens flip back to real values only on the device side
scene("s-return", 120, (tl, stage) => {
  const swap = swapAt($$(".device-frame .tok", stage), "data-real", 0.45, 0.75, "real");
  tl.from($$(".chat-card", stage)[0], { x: -40, opacity: 0, duration: 0.3 })
    .from($(".arrow-big", stage), { scale: 0, duration: 0.2 })
    .from($(".device-frame", stage), { x: 40, opacity: 0, duration: 0.3 })
    .to({}, { duration: 0.8 });
  return swap;
});

// 5. files: black bars slide over the sensitive lines
ScrollTrigger.create({
  trigger: "#s-files .files-row",
  start: "top 70%",
  onEnter: () => { $("#s-files .files-row").classList.add("go"); [0, 150, 300, 450].forEach((d) => setTimeout(() => play("redact"), d)); },
  onLeaveBack: () => $("#s-files .files-row").classList.remove("go"),
});
if (reduced) $("#s-files .files-row").classList.add("go");

// replay: each case card flips to its honest verdict
scene("s-replay", 100, (tl, stage) => {
  tl.to($$(".flip-in", stage), { rotateY: 180, stagger: 0.15, duration: 0.4 }).to({}, { duration: 0.3 });
});

// 6/7. tiles rise in; numbers count up; bars grow from zero
$$(".tile, .doc, .kpi-big, .bars, .road").forEach((el) => el.setAttribute("data-reveal", ""));
reveals();
$$("[data-count]").forEach((el) => {
  const to = Number(el.dataset.count);
  const prefix = el.dataset.prefix ?? "";
  if (prefix) { el.textContent = `${prefix}${to}${el.dataset.suffix ?? ""}`; return; }
  countUp(el, to, { suffix: el.dataset.suffix ?? "" });
});
if (!reduced) {
  gsap.fromTo(".bar i", { "--grow": 0 }, { "--grow": 1, duration: 1.2, ease: "power2.out", stagger: 0.12, scrollTrigger: { trigger: ".bars", start: "top 80%" } });
}

sectionThemes();
ScrollTrigger.create({ trigger: ".cta", start: "top 60%", onEnter: () => play("done") });
document.fonts?.ready.then(() => ScrollTrigger.refresh());
