// Edge Function `clue` (FAKER): POST { clue_id } with the player's JWT.
// Embeds the secret word once (stored in word_bank) and the clue, then saves
// clues.similarity = cosine (both vectors normalized → dot product). Idempotent.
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
// pgvector returns vectors as "[0.1,0.2,...]" text through PostgREST
const toArray = (v: unknown): number[] => (typeof v === "string" ? JSON.parse(v) : (v as number[]));
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user }, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !user) return json({ error: "sign in first" }, 401);

    const body = await req.json().catch(() => ({}));
    const id = Number(body?.clue_id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ error: "send { clue_id }" }, 400);

    const { data: clue } = await admin.from("clues")
      .select("id, game_id, round, user_id, clue, similarity").eq("id", id).maybeSingle();
    if (!clue) return json({ error: "clue not found" }, 404);
    if (clue.user_id !== user.id) return json({ error: "not your clue" }, 403);
    if (clue.similarity !== null) return json({ ok: true, cached: true, similarity: clue.similarity });

    const { data: game } = await admin.from("games").select("round, word_id").eq("id", clue.game_id).single();
    if (!game || game.round !== clue.round || !game.word_id) return json({ error: "round is over" }, 409);

    const { data: word } = await admin.from("word_bank").select("id, word, embedding").eq("id", game.word_id).single();
    let wordVec = word.embedding ? toArray(word.embedding) : null;
    if (!wordVec) {
      wordVec = await embed(word.word);
      await admin.from("word_bank").update({ embedding: wordVec }).eq("id", word.id).is("embedding", null);
    }

    const similarity = dot(await embed(clue.clue.toLowerCase()), wordVec);
    const { error: upErr } = await admin.from("clues").update({ similarity }).eq("id", id).is("similarity", null);
    if (upErr) return json({ error: upErr.message }, 500);

    return json({ ok: true, similarity });
  } catch (e) {
    console.error(e);
    return json({ error: "clue scoring failed" }, 500);
  }
});
