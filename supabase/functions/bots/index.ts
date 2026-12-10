// Edge Function `bots` (FAKER v2): POST { game_id } with the HOST's JWT, right after start_round.
// Every AI player without a clue this round gives one:
//   innocent bot → clue_vocab word closest to the secret word (random among the top 5)
//   faker bot    → it only knows the category: word closest to the CATEGORY (random among the top 5)
// The clue is stored with its similarity to the secret word, so the AI detective judges it like anyone's.
// POST { warm: true } (any signed-in user) precomputes missing clue_vocab embeddings in batches.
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

// fill up to `n` missing vocab embeddings; returns how many are still missing
async function warmVocab(n: number) {
  const { data } = await admin.from("clue_vocab").select("word").is("embedding", null).limit(n);
  for (const { word } of data ?? []) {
    await admin.from("clue_vocab").update({ embedding: await embed(word) }).eq("word", word);
  }
  const { count } = await admin.from("clue_vocab").select("word", { count: "exact", head: true }).is("embedding", null);
  return count ?? 0;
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
