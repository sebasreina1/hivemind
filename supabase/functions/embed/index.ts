// Edge Function `embed`
//   POST { id } → embeds answer `id` (content read from the DB, never trusted from the client)
// Embeddings run inside the Edge Runtime with gte-small: no external AI API key needed.
// The UPDATE is broadcast by Realtime, so every player's arena re-scores live.
import { createClient } from "npm:@supabase/supabase-js@2";

const session = new Supabase.ai.Session("gte-small");

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { id } = await req.json();
    if (!id) return json({ error: "send { id }" }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: answer, error } = await admin.from("answers").select("content").eq("id", id).single();
    if (error || !answer) return json({ error: "answer not found" }, 404);

    const embedding = await session.run(answer.content, { mean_pool: true, normalize: true });
    const { error: upErr } = await admin.from("answers").update({ embedding }).eq("id", id);
    if (upErr) return json({ error: upErr.message }, 500);

    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
