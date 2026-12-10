// FAKER phone screens. Owned by UX. Contract: docs/FAKER.md.
// render(root, ctx) starts (or redraws) the player app inside `root`. ctx is optional: { pin } overrides ?pin.
// Screens: join → lobby (waiting room) → clue → vote → result, driven by games.phase over Realtime.
import { ensureSession, myId, rpc, getGame, submitClue, vote, myVote, loadPlayers, loadClues, watchGame, COLORS } from "./api.js";
import { sfx, confetti, toggleMute, isMuted } from "./fx.js";

const S = {
  root: null, uid: null,
  game: null, me: null, players: [], clues: [],
  role: null, roleRound: 0,
  myClue: null, myVote: null, busy: false, error: "",
  channel: null, timer: 0, celebrated: 0, poll: 0,
  pin: "", draftName: null, draftClue: "", showPin: false,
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
    S.myClue = null; S.myVote = null; S.clues = []; S.draftClue = "";
  }
  if (S.game.phase === "clue" || S.game.phase === "vote") {
    if (S.roleRound !== S.game.round) {
      try {
        const r = await call(rpc.myRole(S.game.id));
        S.role = Array.isArray(r) ? r[0] : r;
        S.roleRound = S.game.round;
        if (S.game.phase === "clue" && !initial) S.role?.is_faker ? sfx.faker() : sfx.pop();
      } catch { S.role = null; S.roleRound = S.game.round; }   // joined mid-round: spectator until next round
    }
    S.clues = (await call(loadClues(S.game.id, S.game.round))) || [];
    const mine = S.clues.find((c) => c.user_id === S.uid);
    if (mine) S.myClue = mine.clue;
    if (S.game.phase === "vote" && !S.myVote) S.myVote = await myVote(S.game.id, S.game.round).catch(() => null);
  }
  if (S.game.phase === "vote" && prev?.phase === "clue") sfx.horn();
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
  else if (g.phase === "reveal") view = resultView();
  else view = h("div", { class: "card", text: "…" });

  const muteBtn = h("button", { class: "btn-ghost mute", type: "button", "aria-label": "Sound on/off",
    onclick: (e) => { toggleMute(); e.currentTarget.textContent = isMuted() ? "🔇" : "🔊"; } }, isMuted() ? "🔇" : "🔊");
  const top = g && S.me
    ? h("header", { class: "p-top" },
        h("span", { class: "p-me", style: `--c:${S.me.color}` }, h("span", { class: "dot" }), S.me.name),
        h("span", { class: "p-pin", text: `PIN ${g.pin}` }),
        h("span", { class: "p-score", text: `${S.me.score ?? 0} pts` }), muteBtn)
    : null;
  S.root.replaceChildren(h("div", { class: `player phase-${g?.phase || "join"}` }, top, view));
  startTimer();
  if (focused) document.getElementById(focused)?.focus();
}

function joinView() {
  const pinVal = S.pin;
  const name = h("input", { id: "p-name", class: "input", maxlength: "16", placeholder: "Your name", autocomplete: "off",
    autocapitalize: "words", enterkeyhint: "go", required: true, oninput: (e) => { S.draftName = e.target.value; } });
  name.value = S.draftName ?? localStorage.getItem("fk_name") ?? "";
  const pin = h("input", { id: "p-pin", class: "input pin-input", maxlength: "4", placeholder: "PIN", autocomplete: "off",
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
    h("button", { class: "btn btn-primary big", type: "submit", disabled: S.busy }, S.busy ? "Joining…" : "Join game"),
    S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null);
  if (pinFromQr) pin.style.display = "none";          // PIN came from the QR: one field only
  if (!document.activeElement || document.activeElement === document.body) queueMicrotask(() => (pinFromQr ? name : pin).focus());
  return form;
}

function playerChips(list, { onPick, picked, disableMe = true, showClue = false } = {}) {
  return h("div", { class: "chips" }, list.map((p) => {
    const isMe = pid(p) === S.uid;
    const clue = showClue ? S.clues.find((c) => c.user_id === pid(p))?.clue : null;
    return h(onPick ? "button" : "div", {
      class: `chip${isMe ? " me" : ""}${picked === pid(p) ? " picked" : ""}`, style: `--c:${p.color}`,
      type: onPick ? "button" : null, disabled: onPick && ((disableMe && isMe) || picked != null) ? true : null,
      onclick: onPick ? () => onPick(p) : null,
    }, h("span", { class: "dot" }), h("span", { class: "chip-name", text: p.name + (isMe ? " (you)" : "") }),
       clue ? h("span", { class: "chip-clue", text: `“${clue}”` }) : null);
  }));
}

function lobbyView() {
  const n = S.players.length;
  return h("section", { class: "card lobby" },
    h("h2", { text: "You're in! 🎉" }),
    h("p", { class: "muted", text: n < 3 ? `Waiting for players… (${n}/3 minimum)` : "Waiting for the host to start…" }),
    playerChips(S.players));
}

function timerEl() { return h("div", { class: "p-timer", "data-ends": S.game.phase_ends_at || "" }); }
function startTimer() {
  const el = S.root.querySelector(".p-timer");
  if (!el || !el.dataset.ends) return;
  const end = Date.parse(el.dataset.ends);
  let last = null;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (left === last) return; last = left;
    el.textContent = left + "s";
    el.classList.toggle("hot", left <= 5);
    document.body.classList.toggle("countdown-hot", left > 0 && left <= 5);
    if (left > 0 && left <= 5) sfx.tick();
  };
  tick(); S.timer = setInterval(tick, 250);
}

function clueView() {
  const r = S.role;
  if (!r) return h("section", { class: "card" }, h("h2", { text: "Sit this one out 🍿" }),
    h("p", { class: "muted", text: "You joined mid-round. You'll get a role next round." }));
  const secret = r.is_faker
    ? h("div", { class: "secret faker" }, h("small", { text: "shhh…" }), h("strong", { text: "YOU ARE THE FAKER" }),
        h("p", { text: "Nobody told you the word. Fake it." }))
    : h("div", { class: "secret" }, h("small", { text: "the secret word" }), h("strong", { text: r.word }));
  const cat = h("p", { class: "category" }, "Category: ", h("b", { text: r.category || "?" }));
  const done = S.clues.length, total = S.players.length;
  if (S.myClue) {
    return h("section", { class: "card clue" }, timerEl(), secret, cat,
      h("p", { class: "locked" }, "Your clue: ", h("b", { text: S.myClue }), " ✓"),
      h("p", { class: "muted", text: `${done}/${total} clues in. Act natural.` }));
  }
  const input = h("input", { id: "p-clue", class: "input clue-input", maxlength: "24", placeholder: "One word", autocomplete: "off",
    autocapitalize: "off", spellcheck: "false", enterkeyhint: "send", required: true,
    oninput: (e) => { const v = e.target.value.replace(/\s+/g, ""); if (v !== e.target.value) e.target.value = v; S.draftClue = v; } });
  input.value = S.draftClue;
  const form = h("form", { class: "clue-form", onsubmit: async (e) => {
      e.preventDefault();
      const clue = input.value.replace(/\s+/g, "").slice(0, 24);
      if (!clue) return input.focus();
      S.busy = true; S.error = ""; draw();
      try { await call(submitClue(S.game.id, S.game.round, clue)); S.myClue = clue; S.draftClue = ""; sfx.submit(); }
      catch (err) { S.error = /duplicate|23505/.test(errText(err)) ? "You already sent a clue" : errText(err); }
      finally { S.busy = false; draw(); }
    } },
    input, h("button", { class: "btn btn-primary big", type: "submit", disabled: S.busy }, S.busy ? "Sending…" : "Send clue"));
  return h("section", { class: "card clue" }, timerEl(), secret, cat,
    h("p", { class: "hint", text: r.is_faker ? "Give a clue vague enough to blend in." : "Give a clue that proves you know it, without giving it away." }),
    form, S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null);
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
  const who = picked ? S.players.find((p) => pid(p) === picked)?.name : null;
  return h("section", { class: "card vote" }, timerEl(),
    h("h2", { text: S.role?.is_faker ? "Blame someone 😈" : "Who's the faker? 🕵️" }),
    h("p", { class: "muted", text: picked ? `You voted for ${who}. Waiting for the others…` : "Tap a player. You can't vote for yourself." }),
    playerChips(others, { onPick: pick, picked, showClue: true }),
    S.error ? h("p", { class: "error", role: "alert", text: S.error }) : null);
}

function resultView() {
  const res = S.game.last_result || {};
  const me = (res.scores || []).find((s) => s.user_id === S.uid);
  const iAmFaker = res.faker?.user_id === S.uid;
  const delta = me?.delta ?? 0;
  let headline;
  if (iAmFaker) headline = res.caught ? "Busted! 🚨" : "You fooled them! 😎";
  else headline = res.caught ? "Faker caught! 🎯" : "The faker got away 💨";
  const rank = (res.scores || []).findIndex((s) => s.user_id === S.uid);
  return h("section", { class: `card result ${res.caught ? "caught" : "escaped"}` },
    h("h2", { class: "headline", text: headline }),
    h("div", { class: `delta${delta > 0 ? " up" : ""}`, text: delta > 0 ? `+${delta}` : "+0" }),
    h("p", {}, "The faker was ", h("b", { style: `color:${res.faker?.color || "inherit"}`, text: res.faker?.name || "?" }),
      ". The word was ", h("b", { text: res.word || "?" }), "."),
    res.ai_suspect ? h("p", { class: "muted" }, "🤖 The AI accused ", h("b", { text: res.ai_suspect.name }),
      res.ai_correct ? " and got it right." : " and got it wrong.") : null,
    me ? h("p", { class: "muted", text: `You have ${me.score} pts${rank >= 0 ? ` · #${rank + 1} of ${res.scores.length}` : ""}` }) : null,
    h("p", { class: "muted small", text: "Look at the big screen for the podium 👀" }));
}

function celebrate() {
  const res = S.game.last_result;
  if (!res || S.celebrated === res.round) return;
  S.celebrated = res.round;
  const me = (res.scores || []).find((s) => s.user_id === S.uid);
  if (me) S.me = { ...S.me, score: me.score };
  const buzz = (p) => { try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(p); } catch { /* no vibration */ } };
  if ((me?.delta ?? 0) > 0) { sfx.fanfare(); confetti(); buzz([60, 40, 120]); }
  else { sfx.sting(); buzz(200); }
}
