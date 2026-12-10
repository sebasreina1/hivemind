// FAKER host / projector screens. Drives the phases; timers live here.
import { rpc, getGame, loadPlayers, loadClues, watchGame, secondsLeft, h } from "./api.js";

let fx = {};
import("./fx.js").then((m) => (fx = m)).catch(() => {});   // UX module; host works without it

const S = { game: null, players: [], clues: [], voted: new Set(), busy: false, lastPhase: null };
let root;

export async function render(el, { params }) {
  root = el;
  document.body.classList.add("is-host");
  root.replaceChildren(h("section.card.center", {}, "Creating game…"));
  try {
    const saved = Number(params.get("game"));
    S.game = saved ? await getGame(saved) : await rpc.createGame();
  } catch (e) {
    root.replaceChildren(h("section.card.error", {}, "Couldn't create game: " + e.message));
    return;
  }
  const u = new URL(location.href);
  u.searchParams.set("game", S.game.id);
  history.replaceState(null, "", u);

  S.players = await loadPlayers(S.game.id);
  watchGame(S.game.id, {
    onGame: (g) => { S.game = g; if (g.phase !== S.lastPhase) phaseChanged(); draw(); },
    onPlayers: async () => { S.players = await loadPlayers(S.game.id); draw(); },
    onClues: async () => { S.clues = await loadClues(S.game.id, S.game.round); draw(); maybeAdvance(); },
    onVoted: (uid) => { S.voted.add(uid); draw(); maybeAdvance(); },
  });
  phaseChanged();
  draw();
  setInterval(tick, 250);
}

async function phaseChanged() {
  S.lastPhase = S.game.phase;
  if (S.game.phase === "clue") { S.voted.clear(); S.clues = await loadClues(S.game.id, S.game.round); }
  if (S.game.phase === "reveal") { fx.confetti?.(); fx.sfx?.fanfare?.(); }
  if (S.game.phase === "vote") fx.sfx?.horn?.();
  draw();
}

// ---------- phase control ----------
async function act(fn) {
  if (S.busy) return;
  S.busy = true;
  try { S.game = { ...S.game, ...(await fn()) }; }
  catch (e) { flash(e.message); }
  finally { S.busy = false; draw(); }
}
const start = () => act(() => rpc.startRound(S.game.id));
const toVote = () => act(() => rpc.startVote(S.game.id));
const toReveal = () => act(async () => ({ phase: "reveal", last_result: await rpc.reveal(S.game.id) }));

function maybeAdvance() {
  const n = S.players.length;
  if (S.game.phase === "clue" && n && S.clues.length >= n) toVote();
  if (S.game.phase === "vote" && n && S.voted.size >= n) toReveal();
}

let lastShown = null;
function tick() {
  const left = secondsLeft(S.game?.phase_ends_at);
  const t = root.querySelector(".timer");
  if (t && left !== null && String(left) !== t.textContent) {
    t.textContent = left;
    t.classList.toggle("hot", left <= 5);
    if (left <= 5 && left > 0 && lastShown !== left) fx.sfx?.tick?.();
    lastShown = left;
  }
  if (left === 0 && !S.busy) {
    if (S.game.phase === "clue") toVote();
    else if (S.game.phase === "vote") toReveal();
  }
}

// ---------- screens ----------
function draw() {
  if (!S.game) return;
  const view = { lobby, clue, vote, reveal }[S.game.phase] || lobby;
  root.replaceChildren(view());
}

const joinUrl = () => { const u = new URL(location.href); u.search = "?pin=" + S.game.pin; return u.toString(); };
const chip = (p, extra) => h("span.chip", { "--c": p.color }, p.name, extra || null);
const timer = () => h("div.timer", {}, secondsLeft(S.game.phase_ends_at) ?? "");

function lobby() {
  const qrBox = h("div.qr");
  if (fx.qr) fx.qr(qrBox, joinUrl());
  else qrBox.append(h("img", { alt: "QR", src: "https://api.qrserver.com/v1/create-qr-code/?size=360x360&data=" + encodeURIComponent(joinUrl()) }));
  const n = S.players.length;
  return h("section.host.lobby", {},
    h("div.join-panel", {},
      h("p.kicker", {}, "Join on your phone"),
      qrBox,
      h("p.url", {}, new URL(joinUrl()).host + new URL(joinUrl()).pathname),
      h("p.kicker", {}, "Game PIN"),
      h("div.pin", {}, S.game.pin)),
    h("div.lobby-panel", {},
      h("h1.logo", {}, "FAKER"),
      h("p.tagline", {}, "One of you doesn't know the word. The AI is watching."),
      h("div.players", {}, n ? S.players.map((p) => chip(p)) : h("p.muted", {}, "Waiting for players…")),
      h("p.count", {}, `${n} player${n === 1 ? "" : "s"}`),
      h("button.btn.btn-primary.btn-xl", { disabled: n < 3 || S.busy, onclick: start }, n < 3 ? `Need ${3 - n} more` : "Start game ▶")));
}

function clue() {
  const done = new Set(S.clues.map((c) => c.user_id));
  return h("section.host.phase-clue", {},
    h("header.phase-head", {}, h("span.round", {}, `Round ${S.game.round}`), timer()),
    h("h1.headline", {}, "Look at your phone."),
    h("p.sub", {}, "Everyone got the secret word… except the FAKER. Give ONE word that proves you know it."),
    h("div.players", {}, S.players.map((p) => chip(p, done.has(p.user_id) ? h("b.check", {}, " ✓") : h("i.dots", {}, " …")))),
    h("p.count", {}, `${done.size}/${S.players.length} clues in`),
    h("button.btn", { onclick: toVote, disabled: S.busy }, "Skip to vote ⏭"));
}

function vote() {
  const byUser = new Map(S.players.map((p) => [p.user_id, p]));
  return h("section.host.phase-vote", {},
    h("header.phase-head", {}, h("span.round", {}, `Round ${S.game.round}`), timer()),
    h("h1.headline", {}, "Who's the FAKER?"),
    h("p.sub", {}, "Vote on your phone. The AI detective is voting too…"),
    h("div.clue-grid", {}, S.clues.map((c) => {
      const p = byUser.get(c.user_id) || { name: "?", color: "#999" };
      return h("div.card.clue-card", { "--c": p.color }, h("span.clue-word", {}, c.clue), h("span.clue-by", {}, p.name));
    })),
    h("p.count", {}, `${S.voted.size}/${S.players.length} voted`),
    h("button.btn", { onclick: toReveal, disabled: S.busy }, "Reveal now 🔦"));
}

function reveal() {
  const r = S.game.last_result;
  if (!r) return h("section.card.center", {}, "Counting votes…");
  const podium = h("div.podium-box");
  if (fx.podium) fx.podium(podium, r.scores);
  else podium.append(h("ol.scores", {}, r.scores.map((s) => h("li", { "--c": s.color }, `${s.name} — ${s.score}`, s.delta ? h("b.delta", {}, ` +${s.delta}`) : null))));
  return h("section.host.phase-reveal", {},
    h("header.phase-head", {}, h("span.round", {}, `Round ${r.round}`), h("span.word", {}, `The word was: ${r.word}`)),
    h("div.reveal-grid", {},
      h("div.card.unmask", { "--c": r.faker.color },
        h("p.kicker", {}, "The FAKER was"),
        h("div.faker-name", {}, r.faker.name),
        h("div.stamp", {}, r.caught ? "CAUGHT!" : "GOT AWAY!")),
      h("div.card.ai", {},
        h("p.kicker", {}, "🤖 The AI detective accused"),
        h("div.ai-name", {}, r.ai_suspect?.name ?? "nobody"),
        h("p", {}, r.ai_correct ? "…and it was RIGHT." : "…and it was WRONG."),
        h("ul.sim-list", {}, r.clues.map((c) => {
          // gte-small similarities bunch up (0.75–0.85): stretch between the closest and furthest clue
          const sims = r.clues.map((x) => x.similarity ?? 0);
          const lo = Math.min(...sims), hi = Math.max(...sims);
          const pct = hi - lo < 1e-6 ? 100 : Math.round(12 + 88 * (((c.similarity ?? 0) - lo) / (hi - lo)));
          const isSuspect = c.user_id === r.ai_suspect?.user_id;
          return h("li" + (isSuspect ? ".suspect" : ""), { "--c": c.color, "--w": pct + "%" },
            h("span.sim-name", {}, `${c.name}: “${c.clue}”`),
            h("span.sim-track", {}, h("span.sim-bar", { style: { width: pct + "%", background: c.color, display: "block", height: "100%" } })),
            h("span.sim-votes", {}, `${c.votes} 🗳`));
        })))),
    podium,
    h("button.btn.btn-primary.btn-xl", { onclick: start, disabled: S.busy }, "Next round ▶"));
}

function flash(msg) {
  const t = h("div.toast", {}, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
