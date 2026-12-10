# 🐝 HIVEMIND

**Think alike or get weird.** One absurd question, everyone answers from their phone, and AI finds the hive's mind live.
Answers that match the crowd drift to the center (👑); the strangest one gets flung to the edge (👽 Weirdo award).
Live cursors, emoji storms, and when the room syncs above 80%: HIVEMIND ACHIEVED.

## Built on Supabase
- **Anonymous Auth**: join with only a name.
- **Realtime Presence**: who's in the hive and who has buzzed.
- **Realtime Broadcast**: live cursors and emoji bursts.
- **Postgres Changes**: new rounds and answers appear on every screen.
- **Edge Functions + `Supabase.ai` (gte-small)**: embeddings with no external AI key.
- **pgvector**: `avg(embedding)` is literally the hive's mind; cosine distance to it scores everyone.
- **RLS**: players can only insert their own answers; only the server writes embeddings.

## Setup (5 min)
1. Create a Supabase project. Under Authentication → Sign In / Providers, enable **Anonymous sign-ins**.
2. In the SQL Editor, run `supabase/migrations/20261210000000_init.sql`.
3. Under Edge Functions → Deploy a new function → Via Editor, name it `embed` and paste `supabase/functions/embed/index.ts`.
   Alternatively: `npx supabase login && npx supabase functions deploy embed --project-ref <ref>`
4. Run `cp config.example.js config.js` and fill in the URL and the anon/publishable key.
5. Run `npx serve .` (or `python3 -m http.server`), then open two windows (one in incognito) and play.
