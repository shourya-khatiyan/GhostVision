// synthesized sound effects (web audio, no files, no licenses). off until the user
// turns them on, because browsers block sound before a click anyway.

let ctx = null;
let on = localStorage.getItem("rdSound") !== "off"; // on unless the visitor turned it off

function ac() {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

/** one short shaped tone */
function tone({ freq = 440, to = freq, dur = 0.12, type = "sine", gain = 0.08, delay = 0 }) {
  const a = ac();
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** filtered noise burst (whooshes, clicks) */
function noise({ dur = 0.3, from = 400, to = 4000, gain = 0.06, q = 1.2, delay = 0 }) {
  const a = ac();
  const t = a.currentTime + delay;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const SOUNDS = {
  tick: () => tone({ freq: 1800, to: 1200, dur: 0.03, type: "square", gain: 0.02 }),
  type: () => noise({ dur: 0.04, from: 3000, to: 5000, gain: 0.03, q: 4 }),
  whoosh: () => noise({ dur: 0.45, from: 300, to: 3500, gain: 0.07 }),
  redact: () => { tone({ freq: 140, to: 70, dur: 0.12, type: "triangle", gain: 0.14 }); noise({ dur: 0.06, from: 2000, to: 800, gain: 0.05, q: 2 }); },
  lock: () => { tone({ freq: 900, to: 600, dur: 0.05, type: "square", gain: 0.05 }); tone({ freq: 420, to: 300, dur: 0.12, type: "triangle", gain: 0.1, delay: 0.05 }); },
  restore: () => { tone({ freq: 660, dur: 0.12, gain: 0.07 }); tone({ freq: 990, dur: 0.18, gain: 0.06, delay: 0.08 }); },
  alarm: () => { tone({ freq: 220, to: 180, dur: 0.18, type: "sawtooth", gain: 0.05 }); tone({ freq: 220, to: 180, dur: 0.18, type: "sawtooth", gain: 0.05, delay: 0.22 }); },
  done: () => [523, 659, 784].forEach((f, i) => tone({ freq: f, dur: 0.16, gain: 0.06, delay: i * 0.07 })),
};

/** play a named effect if sound is on */
export function play(name) {
  if (on && SOUNDS[name]) try { SOUNDS[name](); } catch { /* audio unavailable */ }
}

/** a small speaker toggle button; returns the element */
export function soundToggle() {
  const b = document.createElement("button");
  b.className = "sound-toggle";
  const paint = () => {
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? "Turn sound off" : "Turn sound on");
    b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/>${on ? '<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>' : '<path d="m22 9-6 6"/><path d="m16 9 6 6"/>'}</svg><span>${on ? "Sound on" : "Sound off"}</span>`;
  };
  b.addEventListener("click", () => {
    on = !on;
    localStorage.setItem("rdSound", on ? "on" : "off");
    paint();
    play("done");
  });
  paint();
  return b;
}
