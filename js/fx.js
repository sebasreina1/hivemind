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
 * Animated podium: reveals 3rd, then 2nd, then 1st (drumroll → fanfare + confetti).
 * scores: [{name, color, score, delta?}] ordered by score desc (last_result.scores). Resolves when done.
 */
let podiumKey = "", podiumStart = 0;
export function podium(el, scores = [], { stepMs = 1100 } = {}) {
  // Hosts redraw on every event: same scores again → jump to where the running animation should be, never restart it.
  const key = JSON.stringify(scores.slice(0, 3).map((s) => [s.user_id ?? s.name, s.score]));
  const again = key === podiumKey;
  if (!again) { podiumKey = key; podiumStart = performance.now(); }
  const elapsed = performance.now() - podiumStart;
  el.replaceChildren();
  el.classList.add("podium");
  const top = scores.slice(0, 3);
  const heights = ["100%", "72%", "52%"];             // 1st, 2nd, 3rd
  const order = [1, 0, 2];                             // visual left→right: 2nd, 1st, 3rd
  const cols = [];
  for (const rank of order) {
    const s = top[rank];
    const col = document.createElement("div");
    col.className = `podium-col p${rank + 1}`;
    col.style.cssText = "display:flex;flex-direction:column;justify-content:flex-end;align-items:center;flex:1;min-width:0;height:100%";
    if (s) {
      const who = document.createElement("div"); who.className = "podium-name"; who.textContent = s.name;
      const pts = document.createElement("div"); pts.className = "podium-score"; pts.textContent = `${s.score} pts`;
      const block = document.createElement("div"); block.className = "podium-block";
      block.style.cssText = `width:100%;height:0;transition:height .7s cubic-bezier(.2,1.4,.4,1);background:${s.color};border-radius:12px 12px 0 0;display:grid;place-items:start center;padding-top:8px;font-weight:800;font-size:2em;color:#111`;
      block.textContent = ["🥇", "🥈", "🥉"][rank];
      for (const n of [who, pts]) { n.style.opacity = "0"; n.style.transition = "opacity .4s, transform .4s"; n.style.transform = "translateY(10px)"; }
      col.append(who, pts, block);
      cols[rank] = { block, who, pts, h: heights[rank] };
    }
    el.append(col);
  }
  el.style.display = "flex"; el.style.alignItems = "stretch"; el.style.gap = "12px";
  // bar heights are % of the podium: give it a real height unless the stylesheet already does
  if (el.clientHeight < 160) el.style.height = "min(42vh, 340px)";
  if (el.clientWidth > 760 && !getComputedStyle(el).maxWidth.endsWith("px")) { el.style.maxWidth = "720px"; el.style.marginInline = "auto"; }

  return new Promise((resolve) => {
    const reveal = (rank) => {
      const c = cols[rank]; if (!c) return;
      c.block.style.height = c.h;
      setTimeout(() => { for (const n of [c.who, c.pts]) { n.style.opacity = "1"; n.style.transform = "none"; } }, 350);
    };
    const seq = [2, 1, 0].filter((r) => cols[r]);
    const instant = (rank) => { const c = cols[rank]; c.block.style.transition = "none"; c.block.style.height = c.h;
      for (const n of [c.who, c.pts]) { n.style.transition = "none"; n.style.opacity = "1"; n.style.transform = "none"; } };
    if (again) {
      // ranks whose reveal moment already passed appear at once; the rest keep their original schedule
      const left = [];
      seq.forEach((rank, i) => { const at = i * stepMs + (rank === 0 ? 1000 : 0); (elapsed >= at ? instant(rank) : left.push([rank, at - elapsed])); });
      left.forEach(([rank, wait]) => setTimeout(() => { reveal(rank); if (rank === 0) resolve(); }, wait));
      if (!left.length) resolve();
      return;
    }
    seq.forEach((rank, i) => setTimeout(() => {
      if (rank === 0) { sfx.drum(); setTimeout(() => { reveal(0); sfx.fanfare(); confetti(); resolve(); }, 1000); }
      else { reveal(rank); sfx.pop(); }
    }, i * stepMs));
    if (!seq.length) resolve();
  });
}
