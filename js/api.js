// FAKER data layer: the only module that talks to Supabase. Contract: docs/FAKER.md
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

const cfg = window.HIVEMIND_CONFIG || window.FAKER_CONFIG;
if (!cfg) throw new Error("Missing config.js (copy config.example.js)");

export const sb = createClient(cfg.url, cfg.key);

export const COLORS = ["#ffcc00", "#ff5a36", "#3ddc97", "#4cc3ff", "#ff7ad9", "#c6f432", "#ffa24c", "#b9a3ff", "#00e0c6", "#ff3b6b"];

const channels = new Map();   // gameId → Realtime channel
let session = null;
/** Anonymous sign-in, reused across reloads (doesn't burn the per-IP anonymous sign-up limit). */
export async function ensureSession() {
  if (session) return session;
  const { data } = await sb.auth.getSession();
  session = data.session;
  if (!session) {
    const { data: d, error } = await sb.auth.signInAnonymously();
    if (error) throw error;
    session = d.session;
  }
  return session;
}
export const myId = () => session?.user?.id;

async function call(fn, args = {}) {
  await ensureSession();
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length === 1 ? data[0] : data;
}

export const rpc = {
  createGame: () => call("create_game"),
  joinGame: (pin, name, color) => call("join_game", { p_pin: pin.toUpperCase(), p_name: name, p_color: color }),
  startRound: (id) => call("start_round", { p_game: id }),
  myRole: (id) => call("my_role", { p_game: id }),
  startVote: (id) => call("start_vote", { p_game: id }),
  reveal: (id) => call("reveal", { p_game: id }),
  addBot: (id) => call("add_bot", { p_game: id }),
  removeBot: (id, playerId) => call("remove_bot", { p_game: id, p_player: playerId }),
  fakerGuess: (id, guess) => call("faker_guess", { p_game: id, p_guess: guess }),
  skipGuess: (id) => call("skip_guess", { p_game: id }),
};

/** Host only: when a BOT faker was caught, let it guess the word (phase 'guess'). */
export async function runBotGuess(gameId) {
  await ensureSession();
  const { data, error } = await sb.functions.invoke("bots", { body: { game_id: gameId, action: "guess" } });
  return error ? { error: error.message } : data;
}

/** Host only: ask the AI players to give their clues for the current round. */
export async function runBots(gameId) {
  await ensureSession();
  const { data, error } = await sb.functions.invoke("bots", { body: { game_id: gameId } });
  return error ? { error: error.message } : data;
}

export async function getGame(id) {
  const { data, error } = await sb.from("games").select("*").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function loadPlayers(gameId) {
  const { data } = await sb.from("players").select("*").eq("game_id", gameId).order("joined_at");
  return data || [];
}

export async function loadClues(gameId, round) {
  const { data } = await sb.from("clues").select("*").eq("game_id", gameId).eq("round", round).order("created_at");
  return data || [];
}

/** Insert my one-word clue, then ask the Edge Function to score it against the secret word. */
export async function submitClue(gameId, round, clue) {
  await ensureSession();
  const word = clue.trim().split(/\s+/)[0].slice(0, 24);
  const { data, error } = await sb.from("clues").insert({ game_id: gameId, round, clue: word }).select("id").single();
  if (error) return { error: error.code === "23505" ? "You already gave a clue" : error.message };
  const { error: fnErr } = await sb.functions.invoke("clue", { body: { clue_id: data.id } });
  return fnErr ? { error: "AI couldn't read your clue (still counts)" } : { ok: true };
}

export async function vote(gameId, round, suspectId) {
  await ensureSession();
  const { error } = await sb.from("votes").insert({ game_id: gameId, round, suspect_id: suspectId });
  if (error) return { error: error.code === "23505" ? "You already voted" : error.message };
  // votes are private (RLS), so tell the host screen "someone voted" over Broadcast
  channels.get(gameId)?.send({ type: "broadcast", event: "voted", payload: { uid: myId() } });
  return { ok: true };
}

export async function myVote(gameId, round) {
  const { data } = await sb.from("votes").select("suspect_id").eq("game_id", gameId).eq("round", round).eq("voter_id", myId()).maybeSingle();
  return data?.suspect_id || null;
}

/** One Realtime channel per game: DB changes + presence. Returns the channel. */
export function watchGame(gameId, { onGame, onPlayers, onClues, onVotes, onVoted, onPresence, presence } = {}) {
  const ch = sb.channel(`game:${gameId}`, { config: { presence: { key: myId() } } });
  const f = `game_id=eq.${gameId}`;
  ch.on("postgres_changes", { event: "*", schema: "public", table: "games", filter: `id=eq.${gameId}` }, (p) => onGame?.(p.new))
    .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: f }, (p) => onPlayers?.(p.new))
    .on("postgres_changes", { event: "*", schema: "public", table: "clues", filter: f }, (p) => onClues?.(p.new))
    .on("postgres_changes", { event: "*", schema: "public", table: "votes", filter: f }, (p) => onVotes?.(p.new))
    .on("broadcast", { event: "voted" }, ({ payload }) => onVoted?.(payload.uid))
    .on("presence", { event: "sync" }, () => onPresence?.(ch.presenceState()))
    .subscribe(async (s) => { if (s === "SUBSCRIBED" && presence) await ch.track(presence); });
  channels.set(gameId, ch);
  return ch;
}

/** Seconds left until a timestamptz (null → null). */
export const secondsLeft = (ts) => (ts ? Math.max(0, Math.ceil((new Date(ts) - Date.now()) / 1000)) : null);

/** Tiny DOM helper: h("div.card.big", {onclick}, "text", child) — text is always textContent. */
export function h(tag, props = {}, ...kids) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("--")) el.style.setProperty(k, v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
