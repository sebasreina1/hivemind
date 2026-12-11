// FAKER phone screens. Owned by UX. Contract: docs/FAKER.md.
// render(root, ctx) starts (or redraws) the player app inside `root`. ctx is optional: { pin } overrides ?pin.
// Screens: join → lobby (waiting room) → clue → vote → result, driven by games.phase over Realtime.
import { sb, ensureSession, myId, rpc, getGame, submitClue, vote, myVote, loadPlayers, loadClues, watchGame, COLORS } from "./api.js";
import { sfx, confetti, toggleMute, isMuted } from "./fx.js";

const S = {
  root: null, uid: null,
  game: null, me: null, players: [], clues: [],
  role: null, roleRound: 0,
  myClue: null, myVote: null, busy: false, error: "",
  channel: null, timer: 0, celebrated: 0, poll: 0,
  pin: "", draftName: null, draftClue: "", showPin: false, draftGuess: "", myGuess: null,
};

// ---------- tiny DOM helpers (user text only via textContent) ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
/** api.js may return {data,error}, a plain value, or throw: normalize to the value or throw. */
async function call(p) {
  const r = await p;
  if (r && typeof r === "object" && "error" in r && r.error) throw r.error;
  return r && typeof r === "object" && "data" in r ? r.data : r;
}
const errText = (e) => e?.message || e?.error_description || String(e || "Something broke");
const pid = (p) => p?.user_id ?? p?.id;

// ---------- entry ----------
export function render(root, ctx = {}) {
  const first = S.root !== root;
  S.root = root;
  if (first) boot(ctx);
  else draw();
}

async function boot(ctx) {
  const params = new URLSearchParams(location.search);
  const pin = (ctx.pin || params.get("pin") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  S.pin = pin;
  draw();
  // a refresh mid-game puts you straight back in (same anonymous session, same name)
  const saved = JSON.parse(localStorage.getItem("fk_session") || "null");
  if (saved && (!pin || saved.pin === pin)) {
    try { await joinFlow(saved.pin, saved.name, saved.color, true); } catch { localStorage.removeItem("fk_session"); draw(); }
  }
}

async function joinFlow(pin, name, color, silent) {
  S.busy = true; S.error = ""; if (!silent) draw();
  try {
    await ensureSession();
    S.uid = myId();
    const row = await call(rpc.joinGame(pin, name, color));
    const me = Array.isArray(row) ? row[0] : row;
    const gameId = me?.game_id;
    if (!gameId) throw new Error("No game with that PIN");
    S.me = me;
    localStorage.setItem("fk_session", JSON.stringify({ pin, name, color }));
    localStorage.setItem("fk_name", name);
    const game = await getGame(gameId);
    S.game = game;
    S.players = (await call(loadPlayers(gameId))) || [];
    S.channel?.unsubscribe?.();
    S.channel = watchGame(gameId, {
      onGame: (g) => onGame(g?.new ?? g),
      onPlayers: async (x) => { S.players = Array.isArray(x) ? x : (await call(loadPlayers(gameId))) || []; syncMe(); draw(); },
      onClues: async (x) => { S.clues = Array.isArray(x) ? x : (await call(loadClues(gameId, S.game.round))) || []; draw(); },
      presence: { name: me.name, color: me.color },
    });
    // Safety net: Realtime can drop events (late subscribe, phone screen locked). Re-check the game row.
    clearInterval(S.poll);
    const check = async () => {
      try {
        const g = await getGame(gameId);
        if (g.phase !== S.game?.phase || g.round !== S.game?.round) return onGame(g);
        if (g.phase === "lobby") {                       // nothing else changes in the lobby: refresh the roster
          const list = await loadPlayers(gameId);
          if (list.length !== S.players.length) { S.players = list; syncMe(); draw(); }
        }
      } catch { /* offline for a moment: next tick */ }
    };
    S.poll = setInterval(check, 2500);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    sfx.join();
    await onGame(game, true);
  } catch (e) {
    S.error = errText(e);
    if (silent) throw e;
  } finally {
    S.busy = false; draw();
  }
}

function syncMe() {
  const mine = S.players.find((p) => p.user_id === S.uid);
  if (mine) S.me = mine;
}

async function onGame(g, initial = false) {
  if (!g || (S.game && g.id !== S.game.id)) return;
  const prev = S.game;
  S.game = { ...S.game, ...g };
  const roundChanged = !prev || prev.round !== S.game.round || initial;
  if (prev && prev.phase !== S.game.phase) S.players = (await loadPlayers(S.game.id)) || S.players;
  if (roundChanged && S.game.phase !== "lobby") {
    S.myClue = null; S.myVote = null; S.clues = []; S.draftClue = ""; S.draftGuess = ""; S.myGuess = null;
  }
  if (S.game.phase === "clue" || S.game.phase === "vote" || S.game.phase === "guess") {
    if (S.roleRound !== S.game.round) {
      try {
        const r = await call(rpc.myRole(S.game.id));
        S.role = Array.isArray(r) ? r[0] : r;
        S.roleRound = S.game.round;
        if (S.game.phase === "clue") announceRole(S.role, initial);
      } catch { S.role = null; S.roleRound = S.game.round; }   // joined mid-round: spectator until next round
    }
    S.clues = (await call(loadClues(S.game.id, S.game.round))) || [];
    const mine = S.clues.find((c) => c.user_id === S.uid);
    if (mine) S.myClue = mine.clue;
    if (S.game.phase === "vote" && !S.myVote) S.myVote = await myVote(S.game.id, S.game.round).catch(() => null);
  }
  if (S.game.phase === "vote" && prev?.phase === "clue") sfx.horn();
  if (S.game.phase === "guess" && prev?.phase !== "guess") {
    sfx.sting();
    if (S.role?.is_faker) { vibrate([300, 100, 300]); fakerFlash("LAST CHANCE!", "Guess the word to steal the round."); }
  }
  if (S.game.phase === "reveal") celebrate();
  draw();
}

// ---------- screens ----------
function draw() {
  if (!S.root) return;
  clearInterval(S.timer);
  document.body.classList.remove("countdown-hot");
  const focused = document.activeElement?.id;   // keep focus across redraws
  const g = S.game;
  let view;
  if (!g || !S.me) view = joinView();
  else if (g.phase === "lobby") view = lobbyView();
  else if (g.phase === "clue") view = clueView();
  else if (g.phase === "vote") view = voteView();
  else if (g.phase === "guess") view = guessView();
  else if (g.phase === "reveal") view = resultView();
  else view = h("div", { class: "card", text: "…" });

  const muteBtn = h("button", { class: "btn btn-ghost btn-icon mute", type: "button", "aria-label": "Sound on/off",
    onclick: (e) => { toggleMute(); e.currentTarget.textContent = isMuted() ? "🔇" : "🔊"; } }, isMuted() ? "🔇" : "🔊");
  // phone header (#8.4): me · PIN · points · mute as separate items; layout is inline so it holds without extra CSS
  const top = g && S.me
    ? h("header", { class: "p-top", style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px" },
        h("span", { class: "chip me", style: `--c:${S.me.color};min-width:0` },
          h("span", { class: "name", text: S.me.name }), h("span", { class: "score", text: `${S.me.score ?? 0}` })),
        h("span", { class: "category p-pin", text: `PIN ${g.pin}` }),
        h("span", { style: "flex:1" }), muteBtn)
    : null;
  // the faker's whole screen goes red while the role matters (clue + vote)
  const fakerScreen = !!S.role?.is_faker && S.roleRound === g?.round && (g?.phase === "clue" || g?.phase === "vote" || g?.phase === "guess");
  document.body.classList.toggle("is-faker", fakerScreen);
  const backdrop = fakerScreen ? h("div", { class: "faker-backdrop", "aria-hidden": "true",
    style: "position:fixed;inset:0;z-index:-1;background:var(--red,#d92b1c);background-image:repeating-linear-gradient(-45deg,#0000 0 18px,#0000001f 18px 36px)" }) : null;
  const now = nowText();
  const banner = now ? h("p", { class: "now", role: "status", "aria-live": "polite",
    style: "margin:0 0 16px;padding:12px 16px;border:3px solid var(--ink,#111);border-radius:14px;background:var(--mustard,#ffc93c);" +
      "color:var(--ink,#111);font-weight:900;font-size:clamp(17px,5vw,22px);line-height:1.2;text-align:center;box-shadow:0 4px 0 var(--ink,#111)" },
    h("span", { style: "font:400 .8em var(--display,inherit);letter-spacing:1px;margin-right:8px;opacity:.7", text: "NOW" }), now) : null;
  S.root.replaceChildren(backdrop || "",h("div", { class: `player phase-${g?.phase || "join"}` }, top, banner, view));
  startTimer();
  if (focused) document.getElementById(focused)?.focus();
}

/** The one thing to do right now, for every screen (clarity first: one short line). */
function nowText() {
  const g = S.game;
  if (!g || !S.me) {
    if (S.busy) return "Joining…";
    return S.pin.length === 4 && !S.showPin ? "Type your name, then tap JOIN GAME." : "Type the 4-letter PIN from the big screen and your name.";
  }
  if (g.phase === "lobby") return "You're in! Look at the big screen: the host starts the round.";
  if ((!S.role || S.roleRound !== g.round) && g.phase !== "reveal" && g.phase !== "guess") return "Sit tight: you play from the next round.";
  if (g.phase === "clue") {
    if (S.myClue) return `Done ✓ Wait for the others (${S.clues.length}/${S.players.length}). Keep your screen hidden!`;
    return S.role.is_faker ? "Fake it: type ONE word that fits the category, then SEND." : "Type ONE word that hints at the secret word, then SEND.";
  }
  if (g.phase === "vote") {
    if (S.myVote) return "Vote locked ✓ Wait for the reveal on the big screen.";
    return S.role.is_faker ? "Tap someone to blame. Don't vote yourself out!" : "Tap the player you think is the FAKER.";
  }
  if (g.phase === "guess") {
    if (!S.role?.is_faker) return "Wait: the caught faker is guessing the word…";
    return S.myGuess ? "Guess sent ✓ Look at the big screen." : "Type your guess for the secret word, then STEAL IT.";
  }
  if (g.phase === "reveal") return "Look at the big screen for the reveal. Next round soon.";
  return "";
}

function joinView() {
  const pinVal = S.pin;
  const name = h("input", { id: "p-name", class: "input", maxlength: "16", placeholder: "Your name", autocomplete: "off",
    autocapitalize: "words", enterkeyhint: "go", required: true, oninput: (e) => { S.draftName = e.target.value; } });
  name.value = S.draftName ?? localStorage.getItem("fk_name") ?? "";
  const pin = h("input", { id: "p-pin", class: "input input-pin", maxlength: "4", placeholder: "PIN", autocomplete: "off",
    autocapitalize: "characters", inputmode: "text", required: true,
    oninput: (e) => { e.target.value = S.pin = e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4); } });
  pin.value = pinVal;
  const pinFromQr = pinVal.length === 4 && !S.showPin;
  const form = h("form", { class: "card join", onsubmit: (e) => {
      e.preventDefault();
      const n = name.value.trim().slice(0, 16), p = pin.value.trim();
      if (p.length !== 4) { S.error = "The PIN has 4 letters"; return draw(); }
      if (!n) return name.focus();
      localStorage.setItem("fk_name", n);
      const color = localStorage.getItem("fk_color") || COLORS[Math.floor(Math.random() * COLORS.length)];
      localStorage.setItem("fk_color", color);
      joinFlow(p, n, color);
    } },
    h("h1", { class: "logo", text: "FAKER" }),
    h("p", { class: "tagline", text: "One of you doesn't know the word. Blend in. Catch the faker." }),
    pinFromQr ? h("p", { class: "pin-badge" }, "Game ", h("b", { text: pinVal }), " ",
      h("button", { class: "btn-link", type: "button", onclick: () => { S.showPin = true; draw(); } }, "change")) : null,
    pin, name,
    h("button", { class: "btn btn-primary btn-big btn-block", type: "submit", disabled: S.busy }, S.busy ? "Joining…" : "Join game"),
    S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null);
  if (pinFromQr) pin.style.display = "none";          // PIN came from the QR: one field only
  if (!document.activeElement || document.activeElement === document.body) queueMicrotask(() => (pinFromQr ? name : pin).focus());
  return form;
}

const isBot = (p) => !!p?.is_bot;
/** Display name: bots get a 🤖 (unless their name already starts with one). */
const label = (p) => (isBot(p) && !String(p.name).startsWith("🤖") ? `🤖 ${p.name}` : p.name);
const botBadge = (p) => (isBot(p) ? h("span", { class: "score bot-badge", title: "AI player", text: "AI" }) : null);

function playerChips(list) {
  return h("div", { class: "chips" }, list.map((p) => {
    const isMe = pid(p) === S.uid;
    return h("span", { class: `chip${isMe ? " me" : ""}${isBot(p) ? " bot" : ""}`, style: `--c:${p.color}` },
      h("span", { class: "name", text: label(p) + (isMe ? " (you)" : "") }), botBadge(p));
  }));
}

/** Font size that makes a word fill the phone width (the secret word must be HUGE, #8). */
function hugeSize(text) {
  // measured: n letters at s vw take ≈ 0.68·n·s % of the card width → 110/n keeps it ≈ 75%
  const n = Math.max(3, [...text].length);
  const nowrap = n <= 12 ? ";white-space:nowrap;word-break:keep-all" : "";
  return `min(26vw, ${(110 / n).toFixed(1)}vw, 170px)${nowrap}`;
}

function lobbyView() {
  const n = S.players.length;
  return h("section", { class: "waiting", style: "display:grid;gap:18px" },
    h("div", { class: "card" },
      h("h2", { class: "card-title", text: "YOU'RE IN 🎉" }),
      playerChips(S.players),
      n < 3 ? h("p", { class: "muted solo-hint", style: "margin:14px 0 0" }, "Playing solo? The host can add ",
        h("b", { text: "AI players 🤖" }), ".") : null),
    h("div", { class: "card card-dark how-to" },
      h("h2", { class: "card-title", text: "HOW TO PLAY" }),
      h("ol", { style: "margin:0;padding-left:1.3em;display:grid;gap:8px" },
        h("li", {}, "Everyone gets the same secret word, ", h("b", { text: "except one FAKER" }), "."),
        h("li", {}, "Type ", h("b", { text: "one word" }), " that proves you know it, without giving it away."),
        h("li", {}, "Vote out the faker. 🤖 AI players and the ", h("b", { text: "AI detective" }), " are in on it too."))));
}

function timerEl() { return h("div", { class: "timer p-timer", style: "font-size:clamp(40px,14vw,72px)", "data-ends": S.game.phase_ends_at || "" }); }
function startTimer() {
  const el = S.root.querySelector(".p-timer");
  if (!el || !el.dataset.ends) return;
  const end = Date.parse(el.dataset.ends);
  let last = null;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (left === last) return; last = left;
    el.textContent = String(left);
    el.classList.toggle("hot", left <= 5);
    document.body.classList.toggle("countdown-hot", left > 0 && left <= 5);
    if (left > 0 && left <= 5) sfx.tick();
  };
  tick(); S.timer = setInterval(tick, 250);
}

function roleCard() {
  const r = S.role;
  if (r.is_faker) {
    return h("div", { class: "card faker-card role-card" },
      h("p", { class: "card-title", text: "SHHH… YOUR ROLE" }),
      h("div", { class: "word", style: `font-size:${hugeSize("FAKER")}`, text: "FAKER" }),
      h("p", { class: "big", text: "YOU ARE THE FAKER. Nobody told you the word: blend in." }),
      h("span", { class: "category", text: r.category || "?" }));
  }
  return h("div", { class: "card role-card", style: "text-align:center" },
    h("p", { class: "card-title", text: "THE SECRET WORD" }),
    h("div", { class: "word", style: `font-size:${hugeSize(r.word || "?")}`, text: r.word || "?" }),
    h("span", { class: "category", text: r.category || "?" }));
}

function clueView() {
  if (!S.role) return h("section", { class: "card" }, h("h2", { class: "card-title", text: "SIT THIS ONE OUT 🍿" }),
    h("p", { text: "You joined mid-round. You'll get a role next round." }));
  const r = S.role;
  const head = h("div", { style: "display:flex;justify-content:center" }, timerEl());
  if (S.myClue) {
    return h("section", { style: "display:grid;gap:16px" }, head, roleCard(),
      h("div", { class: "card card-dark" }, h("p", { class: "big" }, "Your clue: ", h("b", { text: S.myClue }), " ✓"),
        h("p", { class: "muted", text: "Act natural." })));
  }
  const input = h("input", { id: "p-clue", class: "input clue-input", maxlength: "24", placeholder: "One word", autocomplete: "off",
    autocapitalize: "off", spellcheck: "false", enterkeyhint: "send", required: true,
    oninput: (e) => { const v = e.target.value.replace(/\s+/g, ""); if (v !== e.target.value) e.target.value = v; S.draftClue = v; } });
  input.value = S.draftClue;
  const form = h("form", { class: "dock clue-form", style: r.is_faker ? "background:transparent" : null, onsubmit: async (e) => {
      e.preventDefault();
      const clue = input.value.replace(/\s+/g, "").slice(0, 24);
      if (!clue) return input.focus();
      S.busy = true; S.error = ""; draw();
      try { await call(submitClue(S.game.id, S.game.round, clue)); S.myClue = clue; S.draftClue = ""; sfx.submit(); }
      catch (err) { S.error = /duplicate|23505/.test(errText(err)) ? "You already sent a clue" : errText(err); }
      finally { S.busy = false; draw(); }
    } },
    input, h("button", { class: "btn btn-primary", type: "submit", disabled: S.busy }, S.busy ? "…" : "Send"));
  return h("section", { style: "display:grid;gap:16px" }, head, roleCard(),
    S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null, form);
}

function voteView() {
  const others = S.players.filter((p) => pid(p) !== S.uid);
  const picked = S.myVote;
  const pick = async (p) => {
    if (S.myVote) return;
    S.myVote = pid(p); S.error = ""; sfx.pop(); draw();
    try { await call(vote(S.game.id, S.game.round, pid(p))); }
    catch (err) { S.myVote = null; S.error = /duplicate|23505/.test(errText(err)) ? "You already voted" : errText(err); draw(); }
  };
  const onRed = !!S.role?.is_faker;
  const who = picked ? label(S.players.find((p) => pid(p) === picked)) : null;
  // the list stays after voting (#8.5): the picked one is highlighted, clues stay readable while you wait
  return h("section", { class: "vote", style: "display:grid;gap:16px" },
    h("div", { style: "display:flex;justify-content:center" }, timerEl()),
    picked ? h("p", { class: "muted", style: `text-align:center${onRed ? ";color:var(--paper,#f6ecd6);font-weight:700" : ""}`, text: `You voted for ${who}.` }) : null,
    h("div", { class: "vote-list" }, others.map((p) => {
      const clue = S.clues.find((c) => c.user_id === pid(p))?.clue;
      const sel = picked === pid(p);
      // on the faker's red screen a red "selected" button would vanish: draw it in ink instead
      const selStyle = sel && onRed ? ";background:var(--ink,#111);color:var(--paper,#f6ecd6)" : "";
      return h("button", { class: `vote-btn${sel ? " selected" : ""}`, style: `--c:${p.color}${selStyle}`, type: "button",
        disabled: picked != null, onclick: () => pick(p) },
        h("span", { class: "name", text: label(p) }), botBadge(p), clue ? h("span", { class: "clue-word", text: clue }) : null);
    })),
    S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null);
}

async function sendGuess(guess) {
  if (rpc.fakerGuess) return call(rpc.fakerGuess(S.game.id, guess));
  const { data, error } = await sb.rpc("faker_guess", { p_game: S.game.id, p_guess: guess });   // until api.js has rpc.fakerGuess
  if (error) throw new Error(error.message);
  return data;
}

function guessView() {
  const res = S.game.last_result || {};
  const head = h("div", { style: "display:flex;justify-content:center" }, timerEl());
  if (!S.role?.is_faker) {
    return h("section", { class: "guess", style: "display:grid;gap:16px;text-align:center" }, head,
      h("div", {}, h("span", { class: "stamp inline show", style: "font-size:clamp(40px,14vw,90px)", text: "CAUGHT!" })),
      h("div", { class: "card" },
        h("p", { class: "card-title", text: "BUT WAIT…" }),
        h("div", { class: "word", style: `font-size:${hugeSize(res.faker?.name || "?")};color:${res.faker?.color || "inherit"};text-shadow:3px 3px 0 var(--ink)`, text: label(res.faker || {}) || "?" }),
        h("p", { class: "big", text: "is guessing the secret word. If they get it, they steal the round!" })));
  }
  const r = S.role;
  if (S.myGuess) {
    return h("section", { class: "guess", style: "display:grid;gap:16px;text-align:center" }, head,
      h("div", { class: "card faker-card" }, h("p", { class: "card-title", text: "YOUR GUESS" }),
        h("div", { class: "word", style: `font-size:${hugeSize(S.myGuess)}`, text: S.myGuess }),
        h("p", { class: "big", text: "Fingers crossed… 🤞" })));
  }
  const input = h("input", { id: "p-guess", class: "input", maxlength: "24", placeholder: "The secret word is…", autocomplete: "off",
    autocapitalize: "off", spellcheck: "false", enterkeyhint: "send", required: true, style: "font-size:24px",
    oninput: (e) => { S.draftGuess = e.target.value; } });
  input.value = S.draftGuess;
  const form = h("form", { class: "dock guess-form", style: "background:transparent", onsubmit: async (e) => {
      e.preventDefault();
      const guess = input.value.trim().slice(0, 24);
      if (!guess) return input.focus();
      S.busy = true; S.error = ""; draw();
      try { await sendGuess(guess); S.myGuess = guess; sfx.submit(); }
      catch (err) { S.error = errText(err); }
      finally { S.busy = false; draw(); }
    } },
    input, h("button", { class: "btn btn-primary", type: "submit", disabled: S.busy }, S.busy ? "…" : "STEAL IT"));
  return h("section", { class: "guess", style: "display:grid;gap:16px" }, head,
    h("div", { class: "card faker-card role-card" },
      h("p", { class: "card-title", text: "YOU GOT CAUGHT… BUT" }),
      h("div", { class: "word", style: `font-size:${hugeSize("LAST CHANCE")}`, text: "LAST CHANCE!" }),
      h("p", { class: "big", text: "Guess the secret word to steal the round." }),
      h("span", { class: "category", text: r.category || "?" })),
    S.error ? h("p", { class: "error", role: "alert", style: "color:var(--paper,#f6ecd6);font-weight:900", text: S.error }) : null, form);
}

/** "X guessed “word”: STOLEN!" / "guessed wrong" / "ran out of time" — null when there was no guess. */
function guessLine(res) {
  const g = res.guess, who = label(res.faker || {}) || "The faker";
  if (!g || g.pending) return null;
  if (g.timeout) return `${who} ran out of time to guess.`;
  if (g.word != null) return res.stolen || g.correct ? `${who} guessed “${g.word}”: STOLEN!` : `${who} guessed “${g.word}”: wrong.`;
  return null;
}

/** One line that explains the points, so "GOT AWAY +100" never looks like a bug. */
function whyPoints(res, iAmFaker, delta) {
  if (iAmFaker) {
    if (res.stolen) return `+${delta} you guessed the word and stole the round!`;
    if (!delta) return "They caught you, and so did the AI.";
    const parts = [];
    if (!res.caught) parts.push("+200 nobody caught you");
    if (res.ai_suspect && !res.ai_correct) parts.push("+100 you fooled the AI");
    return parts.join(" · ") || `+${delta}`;
  }
  if (res.stolen) return "The faker stole the round: nobody scores.";
  return delta > 0 ? "You voted for the faker ✓" : "You didn't vote for the faker.";
}

function resultView() {
  const res = S.game.last_result || {};
  const me = (res.scores || []).find((s) => s.user_id === S.uid);
  const iAmFaker = res.faker?.user_id === S.uid;
  const delta = me?.delta ?? 0;
  const stamp = res.stolen ? (iAmFaker ? "STOLE IT!" : "STOLEN!")
    : iAmFaker ? (res.caught ? "BUSTED" : "FOOLED 'EM") : (res.caught ? "CAUGHT!" : "GOT AWAY");
  const good = res.stolen ? iAmFaker : iAmFaker ? !res.caught : res.caught;
  const gl = guessLine(res);
  const rank = (res.scores || []).findIndex((s) => s.user_id === S.uid);
  return h("section", { class: `result ${res.caught ? "caught" : "escaped"}`, style: "display:grid;gap:18px;text-align:center" },
    h("div", {}, h("span", { class: `stamp inline show${good ? " fooled" : ""}`, style: "font-size:clamp(34px,12vw,80px)", text: stamp })),
    h("div", { class: `delta${delta > 0 ? "" : " neg"}`, style: "font-size:56px", text: delta > 0 ? `+${delta}` : "+0" }),
    h("p", { class: "big why", style: "margin:-8px 0 0", text: whyPoints(res, iAmFaker, delta) }),
    h("div", { class: "card" },
      h("p", { class: "card-title", text: "THE FAKER WAS" }),
      h("div", { class: "word", style: `font-size:${hugeSize(res.faker?.name || "?")};color:${res.faker?.color || "inherit"};text-shadow:3px 3px 0 var(--ink)`, text: res.faker?.name || "?" }),
      gl ? h("p", { class: "big guess-line", style: `font-weight:900;color:${res.stolen ? "var(--red,#d92b1c)" : "var(--ink,#111)"}`, text: gl }) : null,
      h("p", {}, "The word was ", h("b", { text: res.word || "?" }), "."),
      res.ai_suspect ? h("p", { style: "color:var(--ink-2,#444);font-weight:700" }, "🤖 The AI accused ", h("b", { text: res.ai_suspect.name }),
        res.ai_correct ? ", and got it right." : ", and got it wrong.") : null),
    me ? h("p", { class: "big", text: `${me.score} pts${rank >= 0 ? ` · #${rank + 1} of ${res.scores.length}` : ""}` }) : null,
    null);
}

/** Make the role unmistakable: the faker gets a long angry buzz + alien sound, innocents a short tap. */
function announceRole(role, initial) {
  if (!role) return;
  if (role.is_faker && !initial) fakerFlash();
  vibrate(role.is_faker ? [400, 120, 400, 120, 700] : [80]);
  if (!initial) role.is_faker ? sfx.faker() : sfx.pop();
}
/** Full-screen red "YOU ARE THE FAKER" for 2.5 s (tap to close), on top of everything. */
function fakerFlash(top = "SHHH… YOU ARE THE", sub = "Nobody told you the word. Blend in.") {
  document.querySelector(".faker-flash")?.remove();
  const el = h("div", { class: "faker-flash", role: "alert",
    style: "position:fixed;inset:0;z-index:200;display:grid;place-content:center;gap:2vh;text-align:center;padding:6vw;" +
      "background:var(--red,#d92b1c);color:var(--paper,#f6ecd6);cursor:pointer;animation:pop .35s cubic-bezier(.3,1.6,.5,1) both",
    onclick: () => el.remove() },
    h("div", { style: "font:400 clamp(20px,6vw,32px) var(--display,inherit);letter-spacing:2px", text: top }),
    h("div", { class: "word", style: `margin:0;color:inherit;text-shadow:5px 5px 0 var(--ink,#111);font-size:${hugeSize("FAKER")}`, text: "FAKER" }),
    h("div", { style: "font-weight:900;font-size:clamp(18px,5vw,26px)", text: sub }));
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}
function vibrate(p) { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* unsupported */ } }

function celebrate() {
  const res = S.game.last_result;
  if (!res || S.celebrated === res.round) return;
  S.celebrated = res.round;
  const me = (res.scores || []).find((s) => s.user_id === S.uid);
  if (me) S.me = { ...S.me, score: me.score };
  if ((me?.delta ?? 0) > 0) { sfx.fanfare(); confetti(); vibrate([60, 40, 120]); }
  else { sfx.sting(); vibrate(200); }
}
