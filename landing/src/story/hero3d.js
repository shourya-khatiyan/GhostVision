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
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize();
  const state = { boost: 0, turn: 0, mx: 0, my: 0 };

  function draw(dt) {
    const v = 1 + state.boost * 3;
    for (let i = 0; i < N; i++) {
      let x = pos[i * 3] + speed[i] * v * dt;
      if (x > SPAN) { reset(i, -SPAN); x = -SPAN; }
      pos[i * 3] = x;
      const passed = x > 0;
      const tok = sensitive[i] && passed;
      const size = tok ? 1.55 : sensitive[i] ? 1.25 : 0.85;
      p.set(x, pos[i * 3 + 1], pos[i * 3 + 2]);
      s.setScalar(size);
      q.setFromAxisAngle(AXIS, tok ? 0 : x * 0.6);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tok ? SAFE : sensitive[i] ? RISK : INK);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    scan.position.y = Math.sin(performance.now() / 900) * 3;
    camera.position.x = Math.sin(state.turn) * 15 + state.mx * 0.6;
    camera.position.z = Math.cos(state.turn) * 15;
    camera.position.y = 0.6 + state.my * 0.4;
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
