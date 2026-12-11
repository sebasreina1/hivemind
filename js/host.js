// FAKER party host: the big screen. Drives the phases (timers live here) and the host can PLAY too,
// from this same screen: hold-to-peek role card (the word never stays on the big screen), clue input,
// and tap-to-accuse on the evidence cards.
//
// Layout: #screen > .hs  =  .hs-stage (re-rendered on every realtime event)  +  .hs-dock (the host-player
// panel, rebuilt only when phase/round changes so typing is never interrupted).
import { playReveal } from "./reveal.js";
import { rpc, runBots, runBotGuess, getGame, loadPlayers, loadClues, watchGame, secondsLeft, submitClue, vote, myId, COLORS, h } from "./api.js";

let fx = {};
import("./fx.js").then((m) => (fx = m)).catch(() => {});

const S = { game: null, players: [], clues: [], voted: new Set(), busy: false, lastPhase: null,
            role: null, roleRound: 0, myClue: "", myVote: null, dockKey: "" };
let root, stage, dock;
const me = () => S.players.find((p) => p.user_id === myId());
const humans = () => S.players.filter((p) => !p.is_bot);
const load = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export async function render(el, { params }) {
  root = el;
  document.body.classList.add("is-host");
  root.replaceChildren(h("div.loading", {}, h("div.spinner-cards", {}, h("i"), h("i"), h("i")), h("p", {}, "Setting up the table…")));
  try {
    const saved = Number(params.get("game"));
    S.game = saved ? await getGame(saved) : await rpc.createGame();
  } catch (e) {
    root.replaceChildren(h("section.card.error-card", {}, h("h2", {}, "Couldn't create the game"), h("p", {}, e.message)));
    return;
  }
  const u = new URL(location.href);
  u.searchParams.set("game", S.game.id);
  history.replaceState(null, "", u);

  stage = h("div.hs-stage"); dock = h("div.hs-dock");
  root.replaceChildren(h("section.hs", {}, stage, dock));

  S.players = await loadPlayers(S.game.id);
  watchGame(S.game.id, {
    onGame: (g) => { S.game = g; if (g.phase !== S.lastPhase) phaseChanged(); draw(); },
    onPlayers: async () => { S.players = await loadPlayers(S.game.id); draw(); },
    onClues: async () => { S.clues = await loadClues(S.game.id, S.game.round); draw(); maybeAdvance(); },
    onVoted: (uid) => { S.voted.add(uid); draw(); maybeAdvance(); },
  });
  phaseChanged();
  setInterval(tick, 250);
}

async function phaseChanged() {
  S.lastPhase = S.game.phase;
  if (S.game.phase === "clue") {
    S.voted.clear(); S.myClue = ""; S.myVote = null;
    S.clues = await loadClues(S.game.id, S.game.round);
    if (me()) { try { S.role = await rpc.myRole(S.game.id); S.roleRound = S.game.round; } catch { S.role = null; } }
  }
  if (S.game.phase === "vote") { S.clues = await loadClues(S.game.id, S.game.round); fx.sfx?.horn?.(); }
  if (S.game.phase === "guess") {
    fx.sfx?.horn?.();
    const fk = S.game.last_result?.faker;
    const fakerIsBot = S.players.find((p) => p.user_id === fk?.user_id)?.is_bot;
    if (fakerIsBot) setTimeout(() => runBotGuess(S.game.id).then((r) => r?.error && flash("The AI faker couldn't guess")), 2500);
  }
  draw();
}

// ---------- phase control ----------
async function act(fn) {
  if (S.busy) return;
  S.busy = true;
  try { const patch = await fn(); if (patch) S.game = { ...S.game, ...patch }; }
  catch (e) { flash(e.message); }
  finally { S.busy = false; if (S.game.phase !== S.lastPhase) phaseChanged(); else draw(); }
}
const start = () => act(async () => {
  const g = await rpc.startRound(S.game.id);
  runBots(S.game.id).then((r) => r?.error && flash("The AI players are slow this round"));
  return g;
});
const addBot = () => act(async () => { await rpc.addBot(S.game.id); S.players = await loadPlayers(S.game.id); });
const removeBot = (p) => act(async () => { await rpc.removeBot(S.game.id, p.id); S.players = await loadPlayers(S.game.id); });
const toVote = () => act(() => rpc.startVote(S.game.id));
// reveal may go to 'guess' (caught faker gets a last chance) or straight to 'reveal': trust the server
const toReveal = () => act(async () => { await rpc.reveal(S.game.id); return await getGame(S.game.id); });
const skipGuess = () => act(async () => { await rpc.skipGuess(S.game.id); return await getGame(S.game.id); });
const hostGuess = (word) => act(async () => { await rpc.fakerGuess(S.game.id, word); return await getGame(S.game.id); });

function maybeAdvance() {
  const n = S.players.length, nh = humans().length;
  if (S.game.phase === "clue" && n && S.clues.length >= n) toVote();
  if (S.game.phase === "vote" && nh && S.voted.size >= nh) toReveal();   // bots vote inside reveal()
}

let lastShown = null;
function tick() {
  const left = secondsLeft(S.game?.phase_ends_at);
  root.querySelectorAll(".timer").forEach((t) => {
    if (left !== null && String(left) !== t.textContent) { t.textContent = left; t.classList.toggle("hot", left <= 5); }
  });
  if (left !== null && left <= 5 && left > 0 && lastShown !== left) fx.sfx?.tick?.();
  lastShown = left;
  if (left === 0 && !S.busy) {
    if (S.game.phase === "clue") toVote();
    else if (S.game.phase === "vote") toReveal();
    else if (S.game.phase === "guess") skipGuess();
  }
}

// ---------- render ----------
function draw() {
  if (!S.game || !stage) return;
  const phase = S.game.phase;
  if (phase === "reveal") {
    if (S.game.last_result && S.revealShown !== S.game.round) {
      S.revealShown = S.game.round;
      dock.replaceChildren(); S.dockKey = "reveal";
      stage.classList.remove("settled"); S.viewKey = null;   // the reveal must animate
      const box = h("div.host-reveal");
      stage.replaceChildren(box);
      playReveal(box, S.game.last_result, { me: me() ? myId() : null, fx, onNext: start, nextLabel: "Next round ▶", big: true });
    } else if (!S.game.last_result) stage.replaceChildren(h("div.loading", {}, h("p", {}, "Counting votes…")));
    return;
  }
  // entrance animations play once per phase; later realtime re-renders must not replay them (flicker)
  const viewKey = `${phase}:${S.game.round}`;
  stage.classList.toggle("settled", viewKey === S.viewKey);
  S.viewKey = viewKey;
  stage.replaceChildren(({ lobby, clue, vote: votePhase, guess: guessPhase })[phase]?.() || lobby());
  const key = `${phase}:${S.game.round}:${me() ? 1 : 0}:${S.myClue ? 1 : 0}:${S.myVote ? 1 : 0}:${S.role ? 1 : 0}`;
  if (key !== S.dockKey) { S.dockKey = key; dock.replaceChildren(...dockView(phase)); }
}

const joinUrl = () => { const u = new URL(location.href); u.search = "?pin=" + S.game.pin; return u.toString(); };
const timer = () => h("div.timer", {}, secondsLeft(S.game.phase_ends_at) ?? "");
function suspect(p, extra) {
  const isMe = p.user_id === myId();
  return h("div.hs-suspect" + (p.is_bot ? ".bot" : "") + (isMe ? ".me" : ""), { "--c": p.color },
    h("span.hs-avatar", {}, p.is_bot ? "AI" : initials(p.name)),
    h("span.hs-suspect-name", {}, p.name.replace(/^🤖\s*/, "") + (isMe ? " (you)" : "")),
    extra || null);
}

function lobby() {
  const qrBox = h("div.qr");
  if (fx.qr) fx.qr(qrBox, joinUrl());
  else qrBox.append(h("img", { alt: "QR code to join", src: "https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=0&data=" + encodeURIComponent(joinUrl()) }));
  const n = S.players.length, nh = humans().length, nb = n - nh;
  return h("div.hs-lobby", {},
    h("div.hs-join", {},
      h("p.hs-kicker", {}, "Scan to join"),
      qrBox,
      h("p.hs-or", {}, "or go to ", h("b", {}, new URL(joinUrl()).host + new URL(joinUrl()).pathname), " and enter"),
      h("div.hs-pin", {}, [...S.game.pin].map((ch) => h("span", {}, ch)))),
    h("div.hs-table", {},
      h("h1.hs-logo", {}, "FAKER"),
      h("p.hs-rule", {}, "Everyone gets the same secret word, except one faker. One word each. Then catch them."),
      h("div.hs-suspects", {}, n
        ? S.players.map((p, i) => {
            const s = suspect(p, p.is_bot ? h("button.hs-x", { title: "Remove", onclick: () => removeBot(p) }, "×") : null);
            s.style.setProperty("--i", i); return s; })
        : h("p.hs-empty", {}, "Waiting for suspects… scan the code!")),
      h("p.hs-count", {}, `${nh} human${nh === 1 ? "" : "s"}` + (nb ? ` + ${nb} AI` : "") + (n < 3 ? " · AI fills empty seats" : "")),
      h("div.hs-actions", {},
        h("button.btn.btn-big", { disabled: S.busy || nb >= 6, onclick: addBot }, "+ AI suspect"),
        h("button.btn.btn-primary.btn-big", { disabled: nh < 1 || S.busy, onclick: start },
          nh < 1 ? "Waiting for a player…" : "Start round ▶"))));
}

function clue() {
  const done = new Set(S.clues.map((c) => c.user_id));
  return h("div.hs-phase", {},
    h("header.hs-head", {}, h("span.hs-round", {}, `Round ${S.game.round} · clues`), timer()),
    h("h1.hs-big", {}, "Check your secret word."),
    h("p.hs-sub", {}, "Everyone knows it except the FAKER, who only knows the category. Give ONE word that proves you know it."),
    h("div.hs-suspects.hs-progress", {}, S.players.map((p) => suspect(p,
      done.has(p.user_id) ? h("span.hs-state.ok", {}, "✓ clue in") : h("span.hs-state", {}, h("i.dots", {}, h("i"), h("i"), h("i")))))),
    h("div.hs-foot", {}, h("span.hs-count", {}, `${done.size}/${S.players.length} clues in`),
      h("button.btn", { onclick: toVote, disabled: S.busy }, "Skip to vote ⏭")));
}

function votePhase() {
  const byUser = new Map(S.players.map((p) => [p.user_id, p]));
  const canVote = !!me() && !S.myVote;
  return h("div.hs-phase", {},
    h("header.hs-head", {}, h("span.hs-round", {}, `Round ${S.game.round} · vote`), timer()),
    h("h1.hs-big", {}, "Who's the FAKER?"),
    h("p.hs-sub", {}, canVote ? "Vote on your phone, or tap a card here if you're playing on this screen." : "Vote on your phone. The AI detective votes at the reveal."),
    h("div.evidence.hs-evidence", {}, S.clues.map((c, i) => {
      const p = byUser.get(c.user_id) || { name: "?", color: "#999" };
      const mine = c.user_id === myId();
      return h("button.evidence-card.dealt" + (mine ? ".mine" : "") + (S.myVote === c.user_id ? ".accused" : ""), {
        type: "button", "--c": p.color, "--i": i, disabled: !canVote || mine,
        onclick: () => castVote(c.user_id) },
        h("span.ev-name", {}, p.name + (mine ? " (you)" : "")),
        h("span.ev-clue", {}, c.clue),
        canVote && !mine ? h("span.ev-cta", {}, "Accuse") : null);
    })),
    h("div.hs-foot", {}, h("span.hs-count", {}, `${S.voted.size}/${humans().length} humans voted`),
      h("button.btn", { onclick: toReveal, disabled: S.busy }, "Reveal now 🔦")));
}

function guessPhase() {
  const r = S.game.last_result || {};
  const fk = r.faker || { name: "?", color: "#999" };
  return h("div.hs-phase.hs-guess", {},
    h("header.hs-head", {}, h("span.hs-round", {}, `Round ${S.game.round} · last chance`), timer()),
    h("div.hs-caught", { "--c": fk.color },
      h("span.hs-caught-stamp", {}, "CAUGHT!"),
      h("span.hs-caught-name", {}, fk.name)),
    h("h1.hs-big", {}, "…but the faker gets one last chance."),
    h("p.hs-sub", {}, `If ${fk.name} guesses the secret word (category: ${r.category}), they steal the round.`),
    h("div.hs-thinking", {}, "Guessing", h("i.dots", {}, h("i"), h("i"), h("i"))));
}

// ---------- the host as a player ----------
function dockView(phase) {
  if (phase === "lobby") {
    if (me()) return [h("div.hs-dock-card.ok", {}, `You're playing as ${me().name}. Your word will be hidden: hold the card to peek.`)];
    const name = h("input.input", { maxlength: 16, placeholder: "Your name", value: load("fk_name", ""), autocomplete: "off" });
    return [h("form.hs-dock-card.hs-play-too", { onsubmit: async (e) => {
      e.preventDefault();
      const v = name.value.trim(); if (!v) return name.focus();
      save("fk_name", v);
      try { await rpc.joinGame(S.game.pin, v, COLORS[Math.floor(Math.random() * COLORS.length)]); S.players = await loadPlayers(S.game.id); draw(); }
      catch (err) { flash(err.message); }
    } }, h("span.hs-dock-title", {}, "Playing too?"), name, h("button.btn.btn-go", { type: "submit" }, "I'm in"))];
  }
  if (!me()) return [];
  if (phase === "clue") {
    const r = S.role;
    if (!r) return [h("div.hs-dock-card", {}, "You joined mid-round: you'll play from the next round.")];
    const secret = h("span.hs-secret", {}, r.is_faker ? `FAKER · category: ${r.category}` : `${r.word} · ${r.category}`);
    const peek = h("button.hs-peek" + (r.is_faker ? ".faker" : ""), { type: "button" }, h("span.hs-peek-hint", {}, "Hold to peek at your card 👁"), secret);
    const show = (on) => (e) => { e.preventDefault(); peek.classList.toggle("open", on); };
    peek.addEventListener("pointerdown", show(true));
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => peek.addEventListener(ev, show(false)));
    if (S.myClue) return [peek, h("div.hs-dock-card.ok", {}, `Your clue “${S.myClue}” is locked in ✓`)];
    const input = h("input.input", { maxlength: 24, placeholder: "your one-word clue", autocomplete: "off", autocapitalize: "off" });
    const form = h("form.hs-dock-card.hs-clue", { onsubmit: async (e) => {
      e.preventDefault();
      const v = input.value.trim().split(/\s+/)[0]; if (!v) return input.focus();
      const res = await submitClue(S.game.id, S.game.round, v);
      if (res.error && !/AI couldn't/.test(res.error)) return flash(res.error);
      S.myClue = v; fx.sfx?.buzz?.(); draw();
    } }, input, h("button.btn.btn-primary", { type: "submit" }, "Lock clue 🔒"));
    return [peek, form];
  }
  if (phase === "guess") {
    const fk = S.game.last_result?.faker;
    if (fk?.user_id !== myId()) return [];
    const input = h("input.input", { maxlength: 24, placeholder: "the secret word is…", autocomplete: "off", autocapitalize: "off" });
    return [h("form.hs-dock-card.hs-clue.hs-guess-form", { onsubmit: (e) => {
      e.preventDefault(); const v = input.value.trim(); if (!v) return input.focus(); hostGuess(v);
    } }, h("span.hs-dock-title", {}, "You got caught! Guess:"), input, h("button.btn.btn-primary", { type: "submit" }, "Steal it 🗝"))];
  }
  if (phase === "vote") {
    return [h("div.hs-dock-card" + (S.myVote ? ".ok" : ""), {}, S.myVote ? "Vote cast ✓ waiting for the others" : "You're playing: tap a card above to accuse.")];
  }
  return [];
}

async function castVote(uid) {
  if (S.myVote) return;
  S.myVote = uid; draw();
  const r = await vote(S.game.id, S.game.round, uid);
  if (r.error && !/already/.test(r.error)) { S.myVote = null; flash(r.error); draw(); return; }
  S.voted.add(myId()); fx.sfx?.pop?.(); draw(); maybeAdvance();
}

function initials(name) {
  const clean = name.replace(/[^\p{L}\p{N} ]/gu, "").trim();
  return (clean.split(/\s+/).map((w) => w[0]).join("").slice(0, 2) || "?").toUpperCase();
}
function flash(msg) {
  const t = h("div.toast", {}, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
