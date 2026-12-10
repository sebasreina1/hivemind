// Chaos layer: live cursors, emoji storms, the meld effect, QR join.
// Owned by the "Chaos" session. main.js only calls initChaos(), burst() and meld().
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
