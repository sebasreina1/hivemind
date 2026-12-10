# HIVEMIND — 2-minute pitch

Setup before you speak: projector on `?present=1` with the big QR showing (see DEMO.md). Your phone in your hand, already joined.

## Script (≈2:00)

**0:00 — Hook (to the judges, 15 s)**
> "Quick question for you, judges: *what do dogs dream about?* Don't say it out loud. Hold that thought, because in 30 seconds a computer is going to tell you whether you think like everyone else in this room… or whether you're the weirdo."

**0:15 — Scan (20 s)**
> "Scan the QR. No sign-up, no app: type a name and you're in."

*(Point at the player list filling up. Wait for 4–5 names, press `Q` to hide the QR, click ✍️ and type the first prompt. The 30 s countdown starts on every phone.)*

**0:35 — Play (30 s)**
> "Everyone answer. Thirty seconds. Go."

*(While they type, talk over the bubbles dropping into the arena.)*
> "Every answer you buzz becomes a 384-number vector, an embedding, computed on Supabase's Edge Runtime. No OpenAI key, no external AI API."

**1:05 — The reveal (25 s)**
> "Now the trick. We take all your vectors and run one line of SQL: `avg(embedding)`. That average *is* the hive's mind. Literally: the centroid of everything this room thinks. Every answer is placed by its cosine distance to it. Middle of the arena: 👑 you ARE the hivemind. Out on the rim: 👽 the weirdo."

*(Read out the 👑 and the 👽 from the awards panel. Expect laughs at the 👽.)*

**1:30 — How (20 s)**
> "It's one static page plus Supabase, and we used most of it: **Anonymous Auth** so you joined in one tap; **Realtime**: Presence for who's here, Broadcast for live cursors, emoji and the synced countdown, and Postgres Changes to drop every bubble on every screen; **Edge Functions** running the gte-small model; **pgvector** for `avg` and cosine distance; and **Row Level Security** so nobody can fake their own embedding to crown themselves. We tried."

**1:50 — Close (10 s)**
> "HIVEMIND: the first party game where the judge is the average of everyone. One more round? *(click 🎲)*"

## Prompts that work (tested)
Filled in from real rounds. See docs/TEST.md for the raw results.

1. _(pending test)_
2. _(pending test)_
3. _(pending test)_

## If someone asks
- **"Is it really AI?"** gte-small sentence embeddings (384 dims) running inside the Edge Function with `Supabase.ai.Session`, then pgvector in Postgres. No LLM, so no prompt to game.
- **"Can I cheat?"** Clients can't write the `embedding` column (column-level grants + RLS), and `embed` only processes your own answer. Tested: both return 403.
- **"Why does 'sync' sometimes stay low?"** Sync is the mean similarity to the centroid. A room that agrees goes ≥80 % and the screen melds ("HIVEMIND!").
