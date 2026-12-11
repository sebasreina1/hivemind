// SOLO mode: one person, one device, vs AI suspects. No QR, no second screen.
// Flow per round: your card (word or FAKER) → your one-word clue → the AI suspects' clues are dealt →
// you accuse → step-by-step reveal (shared with the party host) → next round.
import { rpc, runBots, runBotGuess, submitClue, vote, loadPlayers, loadClues, getGame, secondsLeft, myId, COLORS, h } from "./api.js";
import { playReveal } from "./reveal.js";

let fx = {};
import("./fx.js").then((m) => (fx = m)).catch(() => {});

const S = { game: null, me: null, players: [], role: null, round: 0, myClue: "", bots: 3 };
let root;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const load = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export function render(el) {
  root = el;
  document.body.classList.add("is-solo");
  setup();
}

function screen(...kids) {
  root.replaceChildren(h("section.solo", {}, ...kids));
  root.scrollTop = 0; scrollTo(0, 0);
}

const steps = ["Your card", "Your clue", "Accuse", "Reveal"];
function stepper(active) {
  return h("ol.stepper", {}, steps.map((s, i) => h("li" + (i === active ? ".on" : i < active ? ".done" : ""), {}, h("b", {}, i + 1), s)));
}

// ---------- setup ----------
function setup(err) {
  const name = h("input.input", { maxlength: 16, placeholder: "Your name", value: load("fk_name", ""), autocomplete: "off" });
  const pick = (n) => () => { S.bots = n; setup(); };
  screen(
    h("a.back", { href: "./" }, "← Menu"),
    h("h1.solo-title", {}, "Solo vs the AI"),
    h("p.lead", {}, "You and a few AI suspects get the same secret word. One of you is the FAKER and only knows the category."),
    h("div.howto", {},
      h("div.howto-step", { "--i": 0 }, h("b", {}, "1"), h("span", {}, "Look at your card: the word, or ", h("em", {}, "FAKER"), ".")),
      h("div.howto-step", { "--i": 1 }, h("b", {}, "2"), h("span", {}, "Give ONE word that hints at it (not too obvious!).")),
      h("div.howto-step", { "--i": 2 }, h("b", {}, "3"), h("span", {}, "Read the clues and accuse the faker. The AI accuses too."))),
    h("form.solo-form", { onsubmit: (e) => { e.preventDefault(); begin(name.value.trim()); } },
      h("label.field", {}, h("span", {}, "Name"), name),
      h("div.field", {}, h("span", {}, "AI suspects"),
        h("div.seg", {}, [2, 3, 4, 5].map((n) => h("button.seg-btn" + (S.bots === n ? ".on" : ""), { type: "button", onclick: pick(n) }, n)))),
      err ? h("p.error-line", {}, err) : null,
      h("button.btn.btn-primary.btn-big.btn-block", { type: "submit" }, "Deal me in ▶")));
  name.focus();
}

async function begin(name) {
  if (!name) return setup("Type your name first.");
  save("fk_name", name);
  loading("Shuffling the suspects…");
  try {
    S.game = await rpc.createGame();
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    await rpc.joinGame(S.game.pin, name, color);
    for (let i = 0; i < S.bots; i++) await rpc.addBot(S.game.id);
    await newRound();
  } catch (e) { setup("Couldn't start: " + e.message); }
}

// ---------- round ----------
async function newRound() {
  loading("Dealing the cards…");
  try {
    await rpc.startRound(S.game.id);
    const bots = runBots(S.game.id);               // AI suspects think while you look at your card
    S.role = await rpc.myRole(S.game.id);
    S.players = await loadPlayers(S.game.id);
    S.me = S.players.find((p) => p.user_id === myId());
    S.round = S.role.round;
    S.myClue = "";
    S.botsDone = bots;
    card();
  } catch (e) { fail(e); }
}

function card() {
  const faker = S.role.is_faker;
  const inner = h("div.role-card-inner", {},
    h("div.role-face.role-back", {}, h("span.role-q", {}, "?"), h("span.role-tap", {}, "Tap to flip")),
    h("div.role-face.role-front" + (faker ? ".faker" : ""), {},
      faker
        ? [h("span.role-kicker", {}, "You are the"), h("span.role-word", { "--len": 5 }, "FAKER"),
           h("span.role-cat", {}, `Category: ${S.role.category}`),
           h("span.role-hint", {}, "Everyone else knows the word. Blend in!")]
        : [h("span.role-kicker", {}, "Secret word"), h("span.role-word", { "--len": S.role.word.length }, S.role.word),
           h("span.role-cat", {}, `Category: ${S.role.category}`),
           h("span.role-hint", {}, "One suspect is faking. Don't make it easy for them.")]));
  const go = h("button.btn.btn-primary.btn-big.btn-block", { hidden: true, onclick: () => clue() }, "Got it: give my clue ▶");
  const flip = () => {
    if (cardEl.classList.contains("flipped")) return;
    cardEl.classList.add("flipped");
    faker ? (fx.sfx?.alien?.(), navigator.vibrate?.([80, 60, 160])) : fx.sfx?.crown?.();
    setTimeout(() => (go.hidden = false), 500);
  };
  const cardEl = h("button.role-card", { type: "button", onclick: flip, "aria-label": "Flip your card" }, inner);
  screen(stepper(0), h("p.round-tag", {}, `Round ${S.round}`), cardEl, go);
  setTimeout(flip, 900);
}

function clue(err) {
  const faker = S.role.is_faker;
  const input = h("input.input.input-huge", { maxlength: 24, placeholder: "one word", autocomplete: "off", autocapitalize: "off", enterkeyhint: "send" });
  screen(
    stepper(1),
    h("h2.ask", {}, faker ? `You're the faker. Category: ${S.role.category}.` : `Your word: ${S.role.word}`),
    h("p.lead", {}, faker
      ? "Give a one-word clue that sounds like you know the word."
      : "Give a one-word clue. Too obvious and the faker learns the word; too vague and you look suspicious."),
    h("form.clue-form", { onsubmit: async (e) => {
        e.preventDefault();
        const v = input.value.trim().split(/\s+/)[0] || "";
        if (!v) return;
        btn.disabled = true; btn.textContent = "Sending…";
        const r = await submitClue(S.game.id, S.round, v);
        if (r.error && !/AI couldn't/.test(r.error)) { clue(r.error); return; }
        S.myClue = v; fx.sfx?.buzz?.();
        deal();
      } },
      input,
      err ? h("p.error-line", {}, typeof err === "string" ? err : "") : null,
      h("div.suspects-thinking", {}, S.players.filter((p) => p.is_bot).map((p) =>
        h("span.chip.bot.thinking", { "--c": p.color }, p.name, h("i.dots", {}, h("i"), h("i"), h("i"))))),
      (btn = h("button.btn.btn-primary.btn-big.btn-block", { type: "submit" }, "Lock in my clue 🔒"))));
  input.focus();
}
let btn;

// ---------- the AI suspects' clues get dealt ----------
async function deal() {
  screen(stepper(2), h("h2.ask", {}, "The suspects' clues"), h("p.lead", {}, "Reading the room…"), h("div.evidence", {}));
  await S.botsDone;
  let clues = await loadClues(S.game.id, S.round);
  for (let i = 0; i < 6 && clues.length < S.players.length; i++) { await wait(700); clues = await loadClues(S.game.id, S.round); }
  try { await rpc.startVote(S.game.id); } catch (e) { return fail(e); }
  accuse(clues);
}

function accuse(clues) {
  const byUser = new Map(S.players.map((p) => [p.user_id, p]));
  const faker = S.role.is_faker;
  const grid = h("div.evidence", {});
  screen(
    stepper(2),
    h("h2.ask", {}, faker ? "Frame someone!" : "Who's the FAKER?"),
    h("p.lead", {}, faker
      ? `The word was something in “${S.role.category}”. Accuse an innocent so you get away with it.`
      : `Your word was “${S.role.word}”. Which clue doesn't fit? Tap to accuse.`),
    grid);
  clues.forEach((c, i) => {
    const p = byUser.get(c.user_id) || { name: "?", color: "#999" };
    const mine = c.user_id === myId();
    const el = h("button.evidence-card" + (mine ? ".mine" : ""), {
      type: "button", "--c": p.color, "--i": i, disabled: mine,
      onclick: () => doVote(c.user_id, el) },
      h("span.ev-name", {}, p.name + (mine ? " (you)" : "")),
      h("span.ev-clue", {}, c.clue),
      h("span.ev-cta", {}, mine ? "your clue" : "Accuse"));
    grid.append(el);
    setTimeout(() => { el.classList.add("dealt"); fx.sfx?.pop?.(); }, 150 + i * 260);
  });
}

async function doVote(uid, el) {
  document.querySelectorAll(".evidence-card").forEach((b) => (b.disabled = true));
  el.classList.add("accused");
  navigator.vibrate?.(40);
  const v = await vote(S.game.id, S.round, uid);
  if (v.error && !/already/.test(v.error)) return fail(new Error(v.error));
  await wait(700);
  loading("The suspects are voting…");
  try {
    await rpc.reveal(S.game.id);
    let g = await getGame(S.game.id);
    if (g.phase === "guess") g = await lastChance(g);   // the caught faker gets one guess
    const result = g.last_result;
    root.replaceChildren();
    const box = h("div.solo-reveal");
    root.append(box);
    await playReveal(box, result, { me: myId(), fx, onNext: newRound, nextLabel: "Next round ▶" });
    const mine = result.scores.find((s) => s.user_id === myId());
    if (mine?.delta) fx.confetti?.();
  } catch (e) { fail(e); }
}

// ---------- the faker's last chance ----------
async function lastChance(g) {
  const fk = g.last_result.faker;
  if (fk.user_id === myId()) {
    // I'm the caught faker: one guess, 20 seconds
    return new Promise((resolve) => {
      let done = false;
      const finish = async (fn) => { if (done) return; done = true; clearInterval(t); loading("Checking your guess…");
        try { await fn(); } catch {} resolve(await getGame(S.game.id)); };
      const input = h("input.input.input-huge", { maxlength: 24, placeholder: "the word is…", autocomplete: "off", autocapitalize: "off" });
      const clock = h("div.solo-timer", {}, secondsLeft(g.phase_ends_at) ?? 20);
      screen(stepper(3),
        h("div.caught-banner", {}, "CAUGHT!"),
        h("h2.ask", {}, "Last chance: guess the secret word"),
        h("p.lead", {}, `The category was “${g.last_result.category}”. Read the others' clues again. Guess right and you steal the round (+250).`),
        clock,
        h("form.clue-form", { onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) finish(() => rpc.fakerGuess(S.game.id, v)); } },
          input, h("button.btn.btn-primary.btn-big.btn-block", { type: "submit" }, "Steal it 🗝")));
      input.focus();
      const t = setInterval(() => {
        const left = secondsLeft(g.phase_ends_at) ?? 0;
        clock.textContent = left; clock.classList.toggle("hot", left <= 5);
        if (left <= 0) finish(() => rpc.skipGuess(S.game.id));
      }, 250);
    });
  }
  // a bot faker was caught: watch it guess
  screen(stepper(3), h("div.caught-banner", {}, "CAUGHT!"),
    h("h2.ask", {}, `${fk.name} gets one last chance…`),
    h("p.lead", {}, `If it guesses the secret word, it steals the round.`),
    h("div.loading", {}, h("div.spinner-cards", {}, h("i"), h("i"), h("i")), h("p", {}, "The AI is guessing…")));
  await wait(1200);
  const r = await runBotGuess(S.game.id);
  let g2 = await getGame(S.game.id);
  if (r?.error || g2.phase === "guess") { try { await rpc.skipGuess(S.game.id); } catch {} g2 = await getGame(S.game.id); }
  return g2;
}

// ---------- utils ----------
function loading(text) { screen(h("div.loading", {}, h("div.spinner-cards", {}, h("i"), h("i"), h("i")), h("p", {}, text))); }
function fail(e) {
  screen(h("div.card.error-card", {}, h("h2", {}, "Something broke"), h("p", {}, e.message || String(e)),
    h("button.btn.btn-primary", { onclick: () => (S.game ? newRound() : setup()) }, "Try again")));
}
