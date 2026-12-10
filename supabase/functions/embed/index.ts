// Edge Function `embed`
//   POST { id } → embeds answer `id` (content read from the DB, never trusted from the client)
// Embeddings run inside the Edge Runtime with gte-small: no external AI API key needed.
// The UPDATE is broadcast by Realtime, so every player's arena re-scores live.
// Security: verify_jwt = true (config.toml) + the caller must own the answer, and each answer
// is embedded only once (UPDATE ... WHERE embedding IS NULL).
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    // Who is calling? (the gateway already checked the JWT signature; we need the user id)
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user }, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !user) return json({ error: "sign in first" }, 401);

    const body = await req.json().catch(() => ({}));
    const id = Number(body?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ error: "send { id }" }, 400);

    const { data: answer, error } = await admin
      .from("answers").select("content, user_id, embedding").eq("id", id).maybeSingle();
    if (error || !answer) return json({ error: "answer not found" }, 404);
    if (answer.user_id !== user.id) return json({ error: "not your answer" }, 403);
    if (answer.embedding) return json({ ok: true, cached: true });

    const embedding = await session.run(answer.content, { mean_pool: true, normalize: true });
    const { error: upErr } = await admin
      .from("answers").update({ embedding }).eq("id", id).is("embedding", null);
    if (upErr) return json({ error: upErr.message }, 500);

    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "embedding failed" }, 500);
  }
});
