// the landing hero: real-looking pieces of a message travel in calm lanes through a glass shield.
// personal values (a name, a phone, a PAN) turn into tokens like [NAME_1] as they cross, and the
// shield sends out a ripple each time it catches one. plain words pass through unchanged.
// scroll speeds the stream up and swings the camera.

import * as THREE from "three";
import { gsap, reduced } from "../lib/motion.js";

const INK = "#15181d";
const RISK = "#c2381b";
const SAFE = "#0e6b5b";
const SPAN = 8;
const LANES = 7;
const PER_LANE = 3;

// what a user might paste: [real value, token] for secrets, plain words for harmless text
const SECRETS = [
  ["Priya Sharma", "[NAME_1]"],
  ["98765 43210", "[PHONE_1]"],
  ["AKPPS7621Q", "[PAN_1]"],
  ["4821 7730 1192", "[AADHAAR_1]"],
  ["priya@gmail.com", "[EMAIL_1]"],
  ["sk-proj-9fKx…", "[SECRET_1]"],
  ["Flat 302, Baner", "[ADDRESS_1]"],
  ["5500 •••• 0004", "[CARD_1]"],
];
const PLAIN = ["refund request", "charged twice", "draft a reply", "summarise this", "fix my config", "meeting notes"];

/** draw a rounded label onto a canvas texture; returns the texture and its width/height ratio */
function label(text, bg, fg, outline) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  const font = "600 44px 'Geist Mono', ui-monospace, monospace";
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 56;
  c.width = w;
  c.height = 84;
  ctx.font = font;
  ctx.fillStyle = bg;
  ctx.strokeStyle = outline || bg;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, 80, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 28, 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: w / 84 };
}

export function mountHero(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);

  // the stream sits right of centre so the headline stays clear, turned so the shield shows its face
  const world = new THREE.Group();
  world.position.x = 3.4;
  world.rotation.y = 0.32;
  scene.add(world);

  // labels: built once, shared by every packet that carries the same text
  let tex = {};
  const buildLabels = () => {
    Object.values(tex).forEach((l) => l.tex.dispose());
    tex = {};
    for (const [raw, tok] of SECRETS) {
      tex[raw] = label(raw, "#fbe9e4", RISK, RISK);
      tex[tok] = label(tok, SAFE, "#ffffff");
    }
    for (const t of PLAIN) tex[t] = label(t, "#ffffff", INK, "#d6d2c8");
  };
  buildLabels();

  // packets travel in fixed lanes, evenly spaced, so the stream reads calm and orderly
  const packets = [];
  const pick = (pk) => {
    if (Math.random() < 0.6) [pk.raw, pk.tok] = SECRETS[(Math.random() * SECRETS.length) | 0];
    else [pk.raw, pk.tok] = [PLAIN[(Math.random() * PLAIN.length) | 0], null];
    pk.shown = null;
  };
  for (let lane = 0; lane < LANES; lane++) {
    const y = (lane - (LANES - 1) / 2) * 0.78;
    const speed = 0.75 + ((lane * 37) % 5) * 0.08;
    for (let k = 0; k < PER_LANE; k++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      world.add(sprite);
      const x = -SPAN + ((k + lane * 0.37) % PER_LANE) * ((2 * SPAN) / PER_LANE);
      const pk = { sprite, y, z: ((lane % 3) - 1) * 0.5, speed, x, raw: "", tok: null, shown: null };
      pick(pk);
      packets.push(pk);
    }
  }

  // faint dust in the background for depth
  const dust = new Float32Array(160 * 3);
  for (let i = 0; i < dust.length; i += 3) {
    dust[i] = (Math.random() * 2 - 1) * SPAN;
    dust[i + 1] = (Math.random() - 0.5) * 7;
    dust[i + 2] = -1.5 - Math.random() * 3;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dust, 3));
  world.add(new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: INK, size: 0.035, transparent: true, opacity: 0.25 })));

  // the shield: a hexagon outline and a faint glass face, standing across the stream
  const shield = new THREE.Group();
  shield.rotation.y = Math.PI / 2;
  const hexGeo = new THREE.CircleGeometry(3, 6);
  const glass = new THREE.Mesh(hexGeo, new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
  const hex = new THREE.LineSegments(new THREE.EdgesGeometry(hexGeo), new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.8 }));
  const inner = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CircleGeometry(2.72, 6)), new THREE.LineBasicMaterial({ color: SAFE, transparent: true, opacity: 0.35 }));
  shield.add(glass, hex, inner);
  world.add(shield);

  // ripples: a small pool of rings that spread over the glass where a secret hits it
  const ringGeo = new THREE.RingGeometry(0.86, 1, 64);
  const ripples = Array.from({ length: 24 }, () => {
    const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    mesh.visible = false;
    shield.add(mesh);
    return { mesh, age: 0 };
  });
  let nextRipple = 0;
  // each hit sends two rings: a strong one, then a softer echo
  const ripple = (y, z) => {
    for (const delay of [0, 0.22]) {
      const r = ripples[nextRipple++ % ripples.length];
      // the shield is turned 90 degrees, so its local x runs along world -z
      r.mesh.position.set(-z, y, 0.01);
      r.age = -delay;
      r.mesh.visible = true;
    }
  };

  const state = { dist: 15, boost: 0, turn: 0, mx: 0, my: 0, cx: 0, cy: 0, glow: 0 };
  const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const H = 0.36; // label height in world units

  function draw(dt) {
    const v = 1 + state.boost * 2.5;
    for (const pk of packets) {
      const old = pk.x;
      pk.x += pk.speed * v * dt;
      if (pk.x > SPAN) { pk.x -= 2 * SPAN; pick(pk); }
      if (pk.tok && old <= 0 && pk.x > 0) { ripple(pk.y, pk.z); state.glow = Math.min(0.2, state.glow + 0.06); }
      const text = pk.tok && pk.x > 0 ? pk.tok : pk.raw;
      const l = tex[text];
      if (pk.shown !== text) { pk.sprite.material.map = l.tex; pk.sprite.material.needsUpdate = true; pk.shown = text; }
      // a token swells for a moment as it is born, then settles
      const pop = pk.tok && pk.x > 0 && pk.x < 0.8 ? 1 + 0.35 * Math.sin((pk.x / 0.8) * Math.PI) : 1;
      pk.sprite.scale.set(H * l.aspect * pop, H * pop, 1);
      pk.sprite.position.set(pk.x, pk.y, pk.z);
      pk.sprite.material.opacity = ease(-SPAN, -SPAN + 1.5, pk.x) * (1 - ease(SPAN - 1.5, SPAN, pk.x));
    }
    for (const r of ripples) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const t = Math.max(0, r.age) / 1.3;
      if (t >= 1) { r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(0.12 + (1 - (1 - t) ** 3) * 1.9);
      r.mesh.material.opacity = r.age < 0 ? 0 : 0.95 * (1 - t) ** 2;
    }
    state.glow *= Math.exp(-dt * 2.5);
    glass.material.opacity = 0.07 + state.glow;
    inner.material.opacity = 0.3 + state.glow * 2;
    // ease the camera toward the pointer instead of jumping
    const f = Math.min(1, dt * 3);
    state.cx += (state.mx - state.cx) * f;
    state.cy += (state.my - state.cy) * f;
    camera.position.set(Math.sin(state.turn) * state.dist + state.cx * 0.7, 0.4 - state.cy * 0.5, Math.cos(state.turn) * state.dist);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // phones: centre the shield above the headline and step back so it fits the narrow screen
    const narrow = camera.aspect < 0.9;
    world.position.set(narrow ? 0 : 3.4, narrow ? 2.6 : 0, 0);
    world.rotation.y = narrow ? 0.45 : 0.32;
    state.dist = narrow ? 26 : 15;
    if (reduced) draw(0);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  // labels drawn before the web font loaded use a fallback font; redraw them once it is ready
  document.fonts?.ready.then(() => { buildLabels(); packets.forEach((pk) => (pk.shown = null)); if (reduced) draw(0); });

  addEventListener("pointermove", (e) => {
    state.mx = e.clientX / innerWidth - 0.5;
    state.my = e.clientY / innerHeight - 0.5;
  });

  // only animate while visible
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  if (reduced) draw(0);
  else gsap.ticker.add((_t, dms) => visible && !document.hidden && draw(Math.min(dms, 50) / 1000));

  return {
    /** 0..1 progress of the hero scroll: speeds the stream and swings the camera */
    progress(t) {
      state.boost = t;
      state.turn = t * 0.7;
    },
  };
}
