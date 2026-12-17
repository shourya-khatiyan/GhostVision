// the landing hero: data blocks stream left to right through a glass shield.
// red (sensitive) blocks become small green token cubes as they pass the shield;
// everything else flows through unchanged. scroll speeds it up and turns the camera.

import * as THREE from "three";
import { gsap, reduced } from "../lib/motion.js";

const INK = new THREE.Color("#15181d");
const RISK = new THREE.Color("#c2381b");
const SAFE = new THREE.Color("#0e6b5b");
const N = 900;
const SPAN = 13;

export function mountHero(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.6, 15);

  // data blocks: one instanced mesh, colour and scale per instance
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), new THREE.MeshBasicMaterial(), N);
  const pos = new Float32Array(N * 3);
  const speed = new Float32Array(N);
  const sensitive = new Uint8Array(N);
  const reset = (i, x) => {
    pos[i * 3] = x;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 6.5;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 4;
    speed[i] = 1.2 + Math.random() * 1.6;
    sensitive[i] = Math.random() < 0.22 ? 1 : 0;
  };
  for (let i = 0; i < N; i++) reset(i, (Math.random() * 2 - 1) * SPAN);
  scene.add(mesh);
  // the stream sits right of centre so the headline on the left stays clear
  const world = new THREE.Group();
  scene.add(world);

  // the shield: a hexagon outline, a faint glass face and a scan line
  const shield = new THREE.Group();
  const hex = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CircleGeometry(3.6, 6)), new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.85 }));
  hex.rotation.y = Math.PI / 2;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(3.6, 6), new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.07, side: THREE.DoubleSide }));
  glass.rotation.y = Math.PI / 2;
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.03), new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.7 }));
  scan.rotation.y = Math.PI / 2;
  shield.add(glass, hex, scan);
  world.add(mesh, shield);
  world.position.x = 3.2;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const FLASH = new THREE.Color("#7fe0c4");
  const AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize();
  const state = { boost: 0, turn: 0, mx: 0, my: 0, cx: 0, cy: 0, glow: 0 };
  const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function draw(dt) {
    const v = 1 + state.boost * 3;
    let crossed = 0;
    for (let i = 0; i < N; i++) {
      const old = pos[i * 3];
      let x = old + speed[i] * v * dt;
      if (x > SPAN) { reset(i, -SPAN); x = -SPAN; }
      pos[i * 3] = x;
      if (sensitive[i] && old <= 0 && x > 0) crossed++;
      // chaos before the shield, tidy rows after it
      const k = ease(0, 3.5, x);
      const y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
      const y = y0 + (Math.round(y0 / 0.5) * 0.5 - y0) * k;
      const z = z0 + (Math.round(z0 / 1) * 1 - z0) * k;
      const edge = ease(-SPAN, -SPAN + 2, x) * (1 - ease(SPAN - 2, SPAN, x));
      let size = sensitive[i] ? (x > 0 ? 1.45 : 1.2) : 0.85;
      if (sensitive[i] && x > 0 && x < 0.7) size *= 1 + 0.9 * (1 - x / 0.7); // pop as it turns into a token
      p.set(x, y, z);
      sc.setScalar(size * edge);
      q.setFromAxisAngle(AXIS, (x * 0.6 + i) * (1 - k));
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      if (!sensitive[i]) col.copy(INK);
      else if (x <= 0) col.copy(RISK);
      else col.copy(FLASH).lerp(SAFE, ease(0, 1.2, x));
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    // the shield glows a little every time it catches a secret
    state.glow = Math.min(0.22, state.glow * Math.exp(-dt * 3) + crossed * 0.025);
    glass.material.opacity = 0.06 + state.glow;
    hex.material.opacity = 0.7 + state.glow;
    const now = performance.now();
    scan.position.y = Math.sin(now / 900) * 3;
    shield.rotation.x = Math.sin(now / 2600) * 0.06;
    // ease the camera toward the pointer instead of jumping
    const f = Math.min(1, dt * 4);
    state.cx += (state.mx - state.cx) * f;
    state.cy += (state.my - state.cy) * f;
    camera.position.x = Math.sin(state.turn) * 15 + state.cx * 0.8;
    camera.position.z = Math.cos(state.turn) * 15;
    camera.position.y = 0.6 - state.cy * 0.6;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (reduced) draw(0);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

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
      state.turn = t * 0.9;
    },
  };
}
