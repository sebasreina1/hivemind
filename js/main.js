import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { initChaos, attachChaos, burst, meld } from "./chaos.js";

const $ = (s) => document.querySelector(s);
const cfg = window.HIVEMIND_CONFIG;
if (!cfg) { $("#join-status").textContent = "Missing config.js — copy config.example.js"; throw new Error("no config"); }
const sb = createClient(cfg.url, cfg.key);

const PROMPTS = [
  "What do dogs dream about?",
  "The worst possible superpower",
  "A pizza topping that should be illegal",
  "The real reason the CN Tower exists",
  "Something you'd smuggle to Mars",
  "What's inside a cloud?",
  "The name of your future robot butler",
  "A sound that should be a word",
  "What raccoons are secretly planning",
  "The most useless invention ever",
  "What your houseplant thinks of you",
  "A new Olympic sport",
  "What the moon smells like",
  "The first law you'd pass as world leader",
  "A terrible name for a boat",
];
const COLORS = ["#f5b301", "#ff5a36", "#3ddc97", "#4cc3ff", "#ff7ad9", "#c6f432", "#ffa24c", "#9d8cff"];

let me = null;            // { id, name, color }
let round = null;         // current round row
let channel = null;
let answers = new Map();  // id -> answer row (no embedding)
let lastSync = 0;

// ---------- join ----------
$("#name").value = localStorage.getItem("hm_name") || "";
$("#join-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#name").value.trim().slice(0, 24);
  if (!name) return;
  $("#join-status").textContent = "Joining…";
  let { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) { $("#join-status").textContent = error.message + " (enable anonymous sign-ins)"; return; }
    session = data.session;
  }
  localStorage.setItem("hm_name", name);
  const color = localStorage.getItem("hm_color") || COLORS[Math.floor(Math.random() * COLORS.length)];
  localStorage.setItem("hm_color", color);
  me = { id: session.user.id, name, color };
  $("#join").hidden = true; $("#join").style.display = "none";
  $("#app").hidden = false;
  start();
});

async function start() {
  document.body.dataset.me = me.id;
  const presenter = new URLSearchParams(location.search).get("present") === "1";
  addEventListener("ux:timesup", () => { $("#answer").disabled = true; });
  initChaos({ channelGetter: () => channel, player: me });
  const { data } = await sb.from("rounds").select("*").order("id", { ascending: false }).limit(1).maybeSingle();
  if (data) await setRound(data); else await newRound();

  channel = sb.channel("hive", { config: { presence: { key: me.id }, broadcast: { self: false } } });
  attachChaos(channel)
    .on("presence", { event: "sync" }, renderPlayers)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "rounds" }, ({ new: r }) => setRound(r))
    .on("postgres_changes", { event: "*", schema: "public", table: "answers" }, ({ new: a }) => {
      if (round && a.round_id === round.id) refresh();
    })
    .subscribe(async (status) => {
      if (status === "SUBSCRIBED" && !presenter) await channel.track({ name: me.name, color: me.color });
    });
}

// ---------- rounds ----------
async function newRound(promptText) {
  const prompt = promptText || pick(PROMPTS.filter((p) => p !== round?.prompt));
  const { data, error } = await sb.from("rounds").insert({ prompt, created_by: me.id }).select().single();
  if (error) return status(error.message);
  await setRound(data);
}
$("#new-round").onclick = () => newRound();
$("#custom-round").onclick = () => {
  const p = window.prompt("Your weird question:");
  if (p?.trim()) newRound(p.trim().slice(0, 140));
};

async function setRound(r) {
  if (round && r.id < round.id) return;
  const changed = round?.id !== r.id;
  round = r;
  $("#prompt").innerHTML = "";
  const sm = document.createElement("small");
  sm.textContent = `Round ${r.id}`;
  $("#prompt").append(sm, document.createTextNode(r.prompt));
  dispatchEvent(new CustomEvent("hm:round", { detail: r }));
  if (changed) {
    answers.clear(); lastSync = 0;
    $("#arena").querySelectorAll(".bubble").forEach((b) => b.remove());
    $("#answer").value = ""; $("#answer").disabled = false; status("");
    burst("🎲", 8);
  }
  await refresh();
}

// ---------- answers ----------
$("#composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const content = $("#answer").value.trim().slice(0, 80);
  if (!content || !round) return;
  $("#answer").disabled = true;
  const { data, error } = await sb.from("answers")
    .insert({ round_id: round.id, username: me.name, color: me.color, content })
    .select("id").single();
  if (error) {
    $("#answer").disabled = false;
    return status(error.code === "23505" ? "You already buzzed this round 🐝" : error.message);
  }
  status("Reading your mind…");
  const { error: fnErr } = await sb.functions.invoke("embed", { body: { id: data.id } });
  status(fnErr ? "Embedding failed: " + fnErr.message : "Buzzed! Watch where you land 👀");
  refresh();
});

let refreshing = null, again = false;
async function refresh() {
  if (refreshing) { again = true; return; }
  refreshing = (async () => {
    const rid = round.id;
    const [{ data: rows }, { data: scores }] = await Promise.all([
      sb.from("answers").select("id, user_id, username, color, content").eq("round_id", rid),
      sb.rpc("round_results", { p_round_id: rid }),
    ]);
    if (!round || round.id !== rid) return;
    answers = new Map((rows || []).map((a) => [a.id, a]));
    const sim = new Map((scores || []).map((s) => [s.id, s.similarity]));
    if ((rows || []).some((a) => a.user_id === me.id)) $("#answer").disabled = true;
    renderArena(sim);
    renderPlayers();
  })();
  await refreshing; refreshing = null;
  if (again) { again = false; refresh(); }
}

function renderArena(sim) {
  const arena = $("#arena");
  const vals = [...sim.values()];
  const max = Math.max(...vals), min = Math.min(...vals);
  const ranked = [...sim.entries()].sort((a, b) => b[1] - a[1]);
  const kingId = ranked.length >= 3 ? ranked[0][0] : null;
  const weirdId = ranked.length >= 3 ? ranked.at(-1)[0] : null;
  const seen = new Set();

  for (const a of answers.values()) {
    seen.add(String(a.id));
    let el = arena.querySelector(`[data-id="${a.id}"]`);
    if (!el) {
      el = document.createElement("div");
      el.className = "bubble";
      el.dataset.id = a.id;
      el.dataset.uid = a.user_id;
      el.style.setProperty("--c", a.color);
      el.style.left = "50%"; el.style.top = "-6%";       // drop in from the top
      const who = document.createElement("span"); who.className = "who"; who.textContent = a.username;
      const txt = document.createElement("span"); txt.className = "txt"; txt.textContent = a.content;
      const tag = document.createElement("span"); tag.className = "tag";
      el.append(who, txt, tag);
      arena.append(el);
      el.getBoundingClientRect();                         // commit start position for the transition
    }
    const s = sim.get(a.id);
    const pending = s === undefined;
    // closer to the hive centroid → closer to the center
    const t = pending ? 1 : (max - min < 1e-6 ? 0 : (max - s) / (max - min));
    const radius = pending ? 46 : 12 + t * 32;           // % of arena
    const angle = a.id * 2.39996;                         // golden angle spreads bubbles evenly
    el.style.left = 50 + radius * Math.cos(angle) + "%";
    el.style.top = 50 + radius * Math.sin(angle) + "%";
    el.classList.toggle("pending", pending);
    el.classList.toggle("king", a.id === kingId);
    el.classList.toggle("weird", a.id === weirdId);
    el.querySelector(".tag").textContent = a.id === kingId ? "👑" : a.id === weirdId ? "👽" : "";
    el.title = pending ? "thinking…" : `${Math.round(s * 100)}% like the hive`;
  }
  arena.querySelectorAll(".bubble").forEach((b) => { if (!seen.has(b.dataset.id)) b.remove(); });

  // Sync: how tightly the hive agrees. gte-small similarities live roughly in 0.75–1, so stretch that range.
  if (vals.length >= 2) {
    const mean = vals.reduce((x, y) => x + y, 0) / vals.length;
    const sync = Math.max(0, Math.min(100, Math.round(((mean - 0.75) / 0.25) * 100)));
    $("#sync-num").textContent = sync + "%";
    $("#sync-fill").style.width = sync + "%";
    if (sync >= 80 && lastSync < 80 && vals.length >= 3) meld(status);
    lastSync = sync;
  } else {
    $("#sync-num").textContent = "—"; $("#sync-fill").style.width = "0";
  }

  const aw = $("#awards");
  aw.innerHTML = "<h3>Awards</h3>";
  if (kingId) {
    const k = answers.get(kingId), w = answers.get(weirdId);
    aw.append(line(`👑 Queen/King of the Hive: ${k.username} — “${k.content}”`),
              line(`👽 Weirdo award: ${w.username} — “${w.content}”`));
  } else aw.append(line("Need 3+ answers", true));
}

// ---------- presence ----------
function renderPlayers() {
  if (!channel) return;
  const state = channel.presenceState();
  const answered = new Set([...answers.values()].map((a) => a.user_id));
  const ul = $("#players"); ul.innerHTML = "";
  for (const [id, metas] of Object.entries(state)) {
    const m = metas[0];
    const li = document.createElement("li");
    li.style.setProperty("--c", m.color);
    const dot = document.createElement("span"); dot.className = "dot";
    const nm = document.createElement("span"); nm.textContent = m.name + (id === me.id ? " (you)" : "");
    const dn = document.createElement("span"); dn.className = "done"; dn.textContent = answered.has(id) ? "buzzed 🐝" : "thinking…";
    li.append(dot, nm, dn); ul.append(li);
  }
}

// ---------- utils ----------
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function status(t) { $("#status").textContent = t; }
function line(t, muted) { const d = document.createElement("div"); d.textContent = t; if (muted) d.style.color = "var(--mute)"; return d; }
