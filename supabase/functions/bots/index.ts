// Edge Function `bots` (FAKER v2): POST { game_id } with the HOST's JWT, right after start_round.
// Every AI player without a clue this round gives one:
//   innocent bot → clue_vocab word closest to the secret word (random among the top 5)
//   faker bot    → it only knows the category: word closest to the CATEGORY (random among the top 5)
// The clue is stored with its similarity to the secret word, so the AI detective judges it like anyone's.
// POST { game_id, action: "guess" } (host JWT, phase 'guess', faker is a bot): the bot embeds the innocents'
//   clues, takes their centroid and guesses the word_bank word of the category closest to it (faker_guess).
// POST { warm: true } (any signed-in user) precomputes missing clue_vocab + word_bank embeddings in batches.
import { createClient } from "npm:@supabase/supabase-js@2";

const session = new Supabase.ai.Session("gte-small");
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const embed = async (text: string) =>
  (await session.run(text, { mean_pool: true, normalize: true })) as number[];
const toArray = (v: unknown): number[] => (typeof v === "string" ? JSON.parse(v) : (v as number[]));
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

// fill up to `n` missing embeddings (clue_vocab first, then word_bank); returns how many are still missing
async function warmVocab(n: number) {
  const { data } = await admin.from("clue_vocab").select("word").is("embedding", null).limit(n);
  for (const { word } of data ?? []) {
    await admin.from("clue_vocab").update({ embedding: await embed(word) }).eq("word", word);
  }
  const left = n - (data?.length ?? 0);
  if (left > 0) {
    const { data: wb } = await admin.from("word_bank").select("id, word").is("embedding", null).limit(left);
    for (const w of wb ?? []) {
      await admin.from("word_bank").update({ embedding: await embed(w.word) }).eq("id", w.id).is("embedding", null);
    }
  }
  const [{ count: a }, { count: b }] = await Promise.all([
    admin.from("clue_vocab").select("word", { count: "exact", head: true }).is("embedding", null),
    admin.from("word_bank").select("id", { count: "exact", head: true }).is("embedding", null),
  ]);
  return (a ?? 0) + (b ?? 0);
}

// the faker bot's last chance: centroid of the innocents' clues → closest word of the category
async function botGuess(game: { id: number; round: number; word_id: number }) {
  const [{ data: roles }, { data: bots }, { data: clues }, { data: word }] = await Promise.all([
    admin.from("roles").select("user_id, is_faker").eq("game_id", game.id).eq("round", game.round),
    admin.from("players").select("user_id").eq("game_id", game.id).eq("is_bot", true),
    admin.from("clues").select("user_id, clue").eq("game_id", game.id).eq("round", game.round),
    admin.from("word_bank").select("category").eq("id", game.word_id).single(),
  ]);
  const faker = roles?.find((r) => r.is_faker)?.user_id;
  if (!faker || !bots?.some((b) => b.user_id === faker)) return json({ error: "the faker is human" }, 409);

  const innocentClues = (clues ?? []).filter((c) => c.user_id !== faker).map((c) => c.clue.toLowerCase()).slice(0, 8);
  let guess: string | null = null;
  if (innocentClues.length) {
    const vecs = [];
    for (const c of innocentClues) vecs.push(await embed(c));
    const centroid = vecs[0].map((_, i) => vecs.reduce((s, v) => s + v[i], 0) / vecs.length);
    const norm = Math.hypot(...centroid) || 1;
    const { data } = await admin.rpc("bot_guess_word", {
      p_vec: centroid.map((x) => x / norm), p_category: word.category,
    });
    guess = data as string | null;
  }
  if (!guess) {   // no clues or no embeddings: a random word of the category
    const { data: ws } = await admin.from("word_bank").select("word").eq("category", word.category);
    guess = pick((ws ?? []).map((w) => w.word)) ?? "something";
  }
  const { error } = await admin.rpc("faker_guess", { p_game: game.id, p_guess: guess });
  if (error) return json({ error: error.message }, 409);
  return json({ ok: true, guess });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user }, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !user) return json({ error: "sign in first" }, 401);

    const body = await req.json().catch(() => ({}));
    if (body?.warm) return json({ ok: true, missing: await warmVocab(10) }); // ~14 embeddings hit the CPU limit

    const gameId = Number(body?.game_id);
    if (!Number.isSafeInteger(gameId) || gameId <= 0) return json({ error: "send { game_id }" }, 400);

    const { data: game } = await admin.from("games")
      .select("id, host_id, phase, round, word_id").eq("id", gameId).maybeSingle();
    if (!game) return json({ error: "game not found" }, 404);
    if (game.host_id !== user.id) return json({ error: "only the host" }, 403);
    if (body?.action === "guess") {
      if (game.phase !== "guess") return json({ error: "not in the guess phase" }, 409);
      return await botGuess(game);
    }
    if (game.phase !== "clue" || !game.word_id) return json({ error: "not in the clue phase" }, 409);

    // bots that have a role this round and no clue yet
    const [{ data: bots }, { data: roles }, { data: done }] = await Promise.all([
      admin.from("players").select("user_id, name").eq("game_id", gameId).eq("is_bot", true),
      admin.from("roles").select("user_id, is_faker").eq("game_id", gameId).eq("round", game.round),
      admin.from("clues").select("user_id").eq("game_id", gameId).eq("round", game.round),
    ]);
    const role = new Map((roles ?? []).map((r) => [r.user_id, r.is_faker]));
    const gave = new Set((done ?? []).map((c) => c.user_id));
    const todo = (bots ?? []).filter((b) => role.has(b.user_id) && !gave.has(b.user_id));
    if (!todo.length) return json({ ok: true, clues: 0 });

    const { data: word } = await admin.from("word_bank")
      .select("id, word, category, embedding").eq("id", game.word_id).single();
    let wordVec = word.embedding ? toArray(word.embedding) : null;
    if (!wordVec) {
      wordVec = await embed(word.word);
      await admin.from("word_bank").update({ embedding: wordVec }).eq("id", word.id).is("embedding", null);
    }
    let catVec: number[] | null = null;

    const given: { name: string; clue: string }[] = [];
    for (const bot of todo) {               // sequential: each bot avoids the clues already given
      const faker = role.get(bot.user_id) === true;
      if (faker && !catVec) catVec = await embed(word.category);
      const { data: cands, error } = await admin.rpc("bot_candidates", {
        p_rank: faker ? catVec : wordVec, p_word_vec: wordVec, p_word: word.word,
        p_game: gameId, p_round: game.round, p_k: 5,
      });
      if (error || !cands?.length) {             // vocab not warmed yet: warm a few, try next call
        console.error("no candidates", error); await warmVocab(3); continue;
      }
      const c = pick(cands as { word: string; similarity: number }[]);
      const { error: insErr } = await admin.from("clues").insert({
        game_id: gameId, round: game.round, user_id: bot.user_id, clue: c.word, similarity: c.similarity,
      });
      if (!insErr) given.push({ name: bot.name, clue: c.word });
      else console.error("insert", insErr.message);
    }
    return json({ ok: true, clues: given.length });
  } catch (e) {
    console.error(e);
    return json({ error: "bots failed" }, 500);
  }
});
