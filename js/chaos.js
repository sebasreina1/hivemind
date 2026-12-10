// Chaos layer: live cursors, emoji storms, the meld effect, QR join.
// Also: WebAudio sound effects and the synced 30s round countdown (adds body.countdown-hot in the last 5s).
// Owned by UX. main.js only calls initChaos(), attachChaos(), burst() and meld().
export const EMOJI = ["🔥", "😂", "🤯", "👽", "🐝", "💀"];

let getChannel = () => null;
let me = null;

/** Wire the chaos layer. `channelGetter` returns the current Realtime channel (or null). */
export function initChaos({ channelGetter, player }) {
  getChannel = channelGetter;
  me = player;
  renderReactions();
  renderQR();

  let last = 0;
  addEventListener("pointermove", (e) => {
    const ch = getChannel();
    const now = performance.now();
    if (now - last < 45 || !ch) return;
    last = now;
    ch.send({ type: "broadcast", event: "cursor",
      payload: { id: me.id, name: me.name, color: me.color, x: e.clientX / innerWidth, y: e.clientY / innerHeight } });
  });
  addEventListener("keydown", (e) => {
    if (document.activeElement?.tagName === "INPUT") return;
    const i = Number(e.key) - 1;
    if (EMOJI[i]) react(EMOJI[i]);
  });
}

/** Register chaos listeners on a channel before .subscribe(). */
export function attachChaos(channel) {
  return channel
    .on("broadcast", { event: "cursor" }, ({ payload }) => drawCursor(payload))
    .on("broadcast", { event: "react" }, ({ payload }) => burst(payload.emoji))
    .on("broadcast", { event: "countdown" }, ({ payload }) => runCountdown(payload))
    .on("presence", { event: "leave" }, ({ key }) => removeCursor(key));
}

export function removeCursor(id) {
  document.getElementById("cur-" + id)?.remove();
}

function drawCursor({ id, name, color, x, y }) {
  let el = document.getElementById("cur-" + id);
  if (!el) {
    el = document.createElement("div");
    el.id = "cur-" + id; el.className = "cursor";
    el.style.setProperty("--c", color);
    const s = document.createElement("span"); s.textContent = name;
    el.append(s); document.body.append(el);
  }
  el.style.left = x * innerWidth + "px"; el.style.top = y * innerHeight + "px";
}

function renderReactions() {
  const box = document.querySelector("#reactions");
  EMOJI.forEach((e) => { const b = document.createElement("button"); b.textContent = e; b.onclick = () => react(e); box.append(b); });
}

function react(emoji) {
  burst(emoji);
  getChannel()?.send({ type: "broadcast", event: "react", payload: { emoji } });
}

export function burst(emoji, n = 14) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span");
    s.className = "fly"; s.textContent = emoji;
    s.style.left = Math.random() * innerWidth + "px";
    s.style.top = innerHeight - 40 + "px";
    s.style.setProperty("--dx", (Math.random() - 0.5) * 300 + "px");
    s.style.setProperty("--dy", -(innerHeight * (0.5 + Math.random() * 0.5)) + "px");
    s.style.setProperty("--rot", (Math.random() - 0.5) * 720 + "deg");
    s.style.setProperty("--d", 1.2 + Math.random() * 1.2 + "s");
    document.body.append(s);
    setTimeout(() => s.remove(), 2600);
  }
}

/** The room crossed 80% sync. */
export function meld(statusFn) {
  document.body.classList.add("meld");
  burst("🐝", 40);
  sfx.fanfare();
  statusFn?.("🐝 HIVEMIND ACHIEVED 🐝");
  setTimeout(() => document.body.classList.remove("meld"), 2200);
}

function joinUrl() {
  const u = new URL(location.href);
  u.searchParams.delete("present"); u.hash = "";
  return u.toString();
}

function renderQR() {
  if (/localhost|127\.0\.0\.1/.test(location.hostname)) return;
  const img = new Image();
  img.alt = "Scan to join";
  img.src = "https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=" + encodeURIComponent(joinUrl());
  document.querySelector("#qr").append(Object.assign(document.createElement("h3"), { textContent: "Scan to join" }), img);
}

// ---------- sound (WebAudio, silent until the first gesture, mute toggle) ----------
let ac = null;
let muted = localStorage.getItem("hm_muted") === "1";
const muteBtn = document.getElementById("mute");
const paintMute = () => { if (muteBtn) muteBtn.textContent = !ac || muted ? "🔇" : "🔊"; };

function unlockAudio() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  paintMute();
}
addEventListener("pointerdown", unlockAudio, { once: true, capture: true });
addEventListener("keydown", unlockAudio, { once: true, capture: true });
muteBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!ac) { unlockAudio(); muted = false; } else muted = !muted;
  localStorage.setItem("hm_muted", muted ? "1" : "0");
  paintMute(); if (!muted) sfx.pop();
});
addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "m" && document.activeElement?.tagName !== "INPUT") muteBtn?.click();
});
paintMute();

/** One oscillator note. f0→f1 glide, optional vibrato. */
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
  buzz: () => { tone({ f0: 140, f1: 120, type: "sawtooth", dur: 0.45, vol: 0.12, vib: 38 }); tone({ f0: 280, f1: 240, type: "square", dur: 0.4, vol: 0.04, vib: 41 }); },
  pop: () => tone({ f0: 900, f1: 220, dur: 0.09, vol: 0.18 }),
  tick: () => tone({ f0: 1400, type: "square", dur: 0.04, vol: 0.06 }),
  horn: () => { tone({ f0: 220, f1: 110, type: "sawtooth", dur: 0.7, vol: 0.12 }); tone({ f0: 277, f1: 138, type: "sawtooth", dur: 0.7, vol: 0.08 }); },
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
    tone({ f0: f, type: "triangle", dur: i === 5 ? 0.6 : 0.16, at: i * 0.13, vol: 0.18 })),
  crown: () => [784, 988, 1175].forEach((f, i) => tone({ f0: f, type: "triangle", dur: 0.2, at: i * 0.09, vol: 0.16 })),
  alien: () => tone({ f0: 300, f1: 1200, dur: 0.9, vol: 0.12, vib: 9 }),
};

// hook sounds to things that already happen in the DOM
document.getElementById("composer")?.addEventListener("submit", () => {
  if (document.getElementById("answer").value.trim()) sfx.buzz();
});
const arenaEl = document.getElementById("arena");
if (arenaEl) new MutationObserver((muts) => {
  if (muts.some((m) => [...m.addedNodes].some((n) => n.classList?.contains("bubble")))) sfx.pop();
}).observe(arenaEl, { childList: true });
addEventListener("ux:verdict", ({ detail }) => (detail.kind === "king" ? sfx.crown() : detail.kind === "weird" ? sfx.alien() : null));

// ---------- 30-second round countdown, synced over Realtime Broadcast ----------
const ROUND_MS = 30_000;
const cdEl = document.getElementById("countdown");
let cd = null;            // { label, end, timer }
let startedAt = 0;        // I just clicked "new round"

["new-round", "custom-round"].forEach((id) =>
  document.getElementById(id)?.addEventListener("click", () => { startedAt = Date.now(); }));

// main.js re-renders the prompt on a new round; ux.js turns that into ux:round
addEventListener("ux:round", ({ detail: { label } }) => {
  if (startedAt && Date.now() - startedAt < 20_000) {
    startedAt = 0;
    getChannel()?.send({ type: "broadcast", event: "countdown", payload: { label, ms: ROUND_MS } });
    runCountdown({ label, ms: ROUND_MS });
  } else if (cd && cd.label !== label) stopCountdown();
});

/** Remaining ms is sent (not an absolute time) so clock skew between phones does not matter. */
function runCountdown({ label, ms }) {
  stopCountdown();
  cd = { label, end: performance.now() + Math.min(ms, ROUND_MS), last: null };
  const step = () => {
    const left = Math.max(0, Math.ceil((cd.end - performance.now()) / 1000));
    if (left !== cd.last) {
      cd.last = left;
      cdEl.textContent = left ? left + "s" : "⏰";
      const hot = left > 0 && left <= 5;
      document.body.classList.toggle("countdown-hot", hot);
      if (hot) sfx.tick();
      if (!left) {
        document.body.classList.add("times-up");
        sfx.horn();
        dispatchEvent(new CustomEvent("ux:timesup", { detail: { label } }));
        clearInterval(cd.timer);
        return;
      }
    }
  };
  cd.timer = setInterval(step, 200);
  step();
}

function stopCountdown() {
  if (cd) clearInterval(cd.timer);
  cd = null;
  if (cdEl) cdEl.textContent = "";
  document.body.classList.remove("countdown-hot", "times-up");
}
