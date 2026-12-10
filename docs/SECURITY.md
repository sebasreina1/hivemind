# HIVEMIND — security

Short threat model for a 90-minute party game. Goal: nobody can cheat or break the live demo.

## Trust boundaries
- **Browser** (untrusted): holds the anon/publishable key (public by design) and an anonymous-user JWT.
- **Postgres** (trusted): RLS, column privileges, constraints and triggers enforce every rule.
- **Edge Function `embed`** (trusted): the only code with the service role key, read from `Deno.env`.

## Threats and mitigations

| Threat | Mitigation | Where |
|---|---|---|
| Service role key leaks | Never in `config.js` or the repo; only an Edge Function secret | `config.example.js`, `embed` |
| Player sends a fake embedding to become 👑 | Clients can only INSERT `round_id, username, color, content`; only the service role writes `embedding` | `…010000_hardening.sql` §1 |
| Player answers as someone else | Insert policy `user_id = auth.uid()`; `user_id` comes from its default | init + §1 |
| Two answers per round | `unique (round_id, user_id)` | init |
| Arena spam with new rounds | Max 3 rounds per player per minute and 1 round every 5 s in total | §3 trigger |
| Flooding old rounds | Answers only for rounds younger than 15 min | §4 trigger |
| Long or blank text breaks the layout | `content` 1–80, `username` 1–24, `prompt` 1–140, never blank | init + §2 |
| CSS injection through `color` (`url(...)` in `--c`) | `color` must match `^#[0-9a-fA-F]{6}$` | §2 |
| HTML/script injection | The client renders player text with `textContent` only | `js/*.js` (keep it that way) |
| Anyone calls `embed` to burn CPU or re-embed other answers | `verify_jwt = true`, caller must own the answer, embeds once (`WHERE embedding IS NULL`) | `embed`, `config.toml` |
| Unauthenticated reads | No grants and no policies for `anon`; RPCs granted to `authenticated` only | init + §1, §6 |
| Fake cursors or emoji floods on the Broadcast channel | Policies on `realtime.messages` for topic `hive`; active once the client uses `private: true` **and calls `await sb.realtime.setAuth()` before subscribing** (verified live: without it the join fails with "Unauthorized … topic: hive"), and public Realtime access is off | §5 + NOTES request |
| Account farming via anonymous sign-ins | Auth rate limit for anonymous sign-ins (Dashboard → Auth → Rate Limits); optional CAPTCHA. **Demo risk:** the default (~30/hour per IP) blocks a room sharing one Wi-Fi IP, so raise it for the demo (e.g. 300/hour) | Dashboard |

## Accepted risks (it's a party game)
- Everyone sees answers live, so a player can copy the crowd to aim for 👑. That's part of the fun.
- Any player can start a round. The rate limit only stops spam.
- A player can open several anonymous accounts. Auth rate limits slow this down, but nothing prevents it.

## Deployment checklist
1. Auth → enable **Anonymous sign-ins**, and raise the anonymous sign-in rate limit for the demo (the whole room shares one IP).
2. Run the migrations in order (`npx supabase db push`, or paste them into the SQL Editor).
3. `npx supabase functions deploy embed` (keep `verify_jwt = true`).
4. Realtime → turn off "Allow public access" **after** the client switches to `private: true`.
5. Check that `config.js` contains only `url` and the anon/publishable key.
