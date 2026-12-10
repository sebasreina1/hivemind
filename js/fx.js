// FAKER effects: QR, confetti, WebAudio sounds, animated podium. Owned by UX.
// Libraries are globals loaded by index.html: qrcode-generator (`qrcode`) and canvas-confetti (`confetti`).

/** Draw a QR code for `url` into `el` (SVG, scales with the element). */
export function qr(el, url) {
  el.replaceChildren();
  if (typeof window.qrcode !== "function") {           // library missing: still show the link
    const a = document.createElement("a"); a.href = url; a.textContent = url; el.append(a); return;
  }
  const q = window.qrcode(0, "M");
  q.addData(url); q.make();
  // createSvgTag builds markup from the QR matrix only (no user text), so innerHTML is safe here
  el.innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  const svg = el.querySelector("svg");
  if (svg) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code to join"); svg.style.width = "100%"; svg.style.height = "auto"; }
}

/** A burst of confetti (no-op without the library or with reduced motion). */
export function confetti(opts = {}) {
  if (typeof window.confetti !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const base = { particleCount: 140, spread: 80, startVelocity: 45, origin: { y: 0.65 },
    colors: ["#ffb800", "#ff4d2e", "#7dff3a", "#4cc3ff", "#f3ecda"] };
  window.confetti({ ...base, ...opts });
  setTimeout(() => window.confetti({ ...base, particleCount: 80, angle: 60, origin: { x: 0, y: 0.7 }, ...opts }), 180);
  setTimeout(() => window.confetti({ ...base, particleCount: 80, angle: 120, origin: { x: 1, y: 0.7 }, ...opts }), 320);
}

// ---------- sound: WebAudio, silent until the first gesture ----------
let ac = null;
let muted = localStorage.getItem("fk_muted") === "1";
function unlock() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) ac = new AC();
}
addEventListener("pointerdown", unlock, { once: true, capture: true });
addEventListener("keydown", unlock, { once: true, capture: true });

export function isMuted() { return muted; }
export function setMuted(v) { muted = !!v; localStorage.setItem("fk_muted", muted ? "1" : "0"); }
export function toggleMute() { unlock(); setMuted(!muted); if (!muted) sfx.pop(); return muted; }

function tone({ f0, f1 = f0, type = "sine", dur = 0.15, at = 0, vol = 0.2, vib = 0 }) {
  if (!ac || muted) return;
  if (ac.state === "suspended") ac.resume();
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  if (vib) {
    const l = ac.createOscillator(), lg = ac.createGain();
    l.frequency.value = vib; lg.gain.value = f0 * 0.08;
    l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur);
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  pop: () => tone({ f0: 900, f1: 220, dur: 0.09, vol: 0.18 }),
  join: () => [660, 990].forEach((f, i) => tone({ f0: f, type: "triangle", dur: 0.12, at: i * 0.08, vol: 0.14 })),
  submit: () => { tone({ f0: 140, f1: 120, type: "sawtooth", dur: 0.35, vol: 0.1, vib: 38 }); tone({ f0: 280, f1: 240, type: "square", dur: 0.3, vol: 0.03, vib: 41 }); },
  tick: () => tone({ f0: 1400, type: "square", dur: 0.04, vol: 0.06 }),
  horn: () => { tone({ f0: 220, f1: 110, type: "sawtooth", dur: 0.7, vol: 0.12 }); tone({ f0: 277, f1: 138, type: "sawtooth", dur: 0.7, vol: 0.08 }); },
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
    tone({ f0: f, type: "triangle", dur: i === 5 ? 0.6 : 0.16, at: i * 0.13, vol: 0.18 })),
  sting: () => [196, 185, 175, 147].forEach((f, i) => tone({ f0: f, type: "sawtooth", dur: i === 3 ? 0.8 : 0.22, at: i * 0.24, vol: 0.1 })),
  faker: () => tone({ f0: 300, f1: 1200, dur: 0.9, vol: 0.12, vib: 9 }),
  drum: () => { for (let i = 0; i < 14; i++) tone({ f0: 90, f1: 60, type: "triangle", dur: 0.06, at: i * 0.07, vol: 0.12 + i * 0.01 }); },
};

/**
 * Animated podium on Design's markup (.podium > .podium-step.p1/.p2/.p3 with .podium-name/.podium-score;
 * the CSS lays out 2 | 1 | 3 and runs the `rise` animation). Reveal order: 3rd, 2nd, drumroll, 1st + fanfare + confetti.
 * scores: [{user_id?, name, color, score}] ordered by score desc (last_result.scores). Resolves when 1st is up.
 * Safe to call on every host redraw: the same scores continue the running reveal instead of restarting it.
 */
const STEP_AT = { 3: 0, 2: 1100, 1: 3200 };   // ms; the drumroll fills 2.2 s → 3.2 s
let podiumKey = "", podiumStart = 0;
export function podium(el, scores = []) {
  const top = scores.slice(0, 3);
  const key = JSON.stringify(top.map((s) => [s.user_id ?? s.name, s.score]));
  const again = key === podiumKey;
  if (!again) { podiumKey = key; podiumStart = performance.now(); }
  const elapsed = performance.now() - podiumStart;

  el.replaceChildren();
  el.classList.add("podium");
  top.forEach((s, i) => {
    const rank = i + 1;
    const step = document.createElement("div");
    step.className = `podium-step p${rank}`;
    step.style.setProperty("--c", s.color || "");
    const name = document.createElement("div"); name.className = "podium-name"; name.textContent = s.name;
    const pts = document.createElement("div"); pts.className = "podium-score"; pts.textContent = String(s.score);
    step.append(name, pts);
    // negative delay = already part-way through; the CSS animation fills `both`, so it waits hidden until its moment
    step.style.animationDelay = `${(STEP_AT[rank] - elapsed) / 1000}s`;
    el.append(step);
  });

  if (again) return new Promise((r) => setTimeout(r, Math.max(0, STEP_AT[1] - elapsed)));
  return new Promise((resolve) => {
    if (!top.length) return resolve();
    if (top[2]) setTimeout(() => sfx.pop(), STEP_AT[3]);
    if (top[1]) setTimeout(() => sfx.pop(), STEP_AT[2]);
    setTimeout(() => sfx.drum(), STEP_AT[1] - 1000);
    setTimeout(() => { sfx.fanfare(); confetti(); resolve(); }, STEP_AT[1]);
  });
}
