# Agent briefs

All agents: read AGENTS.md (rules, file ownership, commit cadence) and NOTES.md first. Work ONLY in your own worktree.
Commit on your branch at least every 10 minutes, or whenever a change works. The lead (architect) merges into main often.
Keep the game working: never commit code that breaks join → round → buzz → arena.
Ask the lead for changes outside your files by writing a request in NOTES.md.

## DESIGN — worktree ~/Code/projects/hackathon-wt/design, branch feat/design, owns css/style.css (+ assets/)
Goal: make HIVEMIND look unforgettable on a projector AND on a phone. Theme: fun / crazy, honey and black, bees.
1. Arena: a hive/honeycomb feel (hex pattern, glowing core), clear rings, readable bubbles; make the 👑 bubble
   (class .king) and the 👽 bubble (class .weird) impossible to miss.
2. Typography and spacing pass. Join screen with real personality. Keep the existing class names and ids that
   js/ uses (.bubble, .pending, .king, .weird, .cursor, .fly, body.meld, #arena, #core, …).
3. CSS-only animations: bubble entrance, crown glow, meld shake, a pulse for body.countdown-hot (UX adds that class).
No purple gradients, no generic AI look. You can use the /unslop skill.

## UX — worktree ~/Code/projects/hackathon-wt/ux, branch feat/ux, owns index.html, js/chaos.js, new js/ux*.js
Goal: zero-friction play. The judges scan a QR and play on their phones within 10 seconds.
1. Mobile flow (≤480px): input + Buzz reachable without scrolling, arena fits, sidebar collapses. Clear feedback:
   "reading your mind…", "you landed X% like the hive", "you're the 👽!".
2. Presenter mode (?present=1): hides the composer, enlarges the prompt and arena, shows a big QR. Put the logic in
   js/ux.js; for a hook in main.js, ask the lead in NOTES.md.
3. Fun interactions in js/chaos.js: WebAudio sounds (buzz, fanfare on meld, pop), off until the first gesture, with
   a mute toggle; a 30-second round countdown synced over Realtime Broadcast (it adds body.countdown-hot in the
   last 5 seconds).

## CONNECTIONS & SECURITY — worktree ~/Code/projects/hackathon-wt/backend, branch feat/backend, owns supabase/**, config.example.js, docs/SECURITY.md
Goal: the Supabase backend is correct, secure and deployable, and nobody can cheat or break the demo.
1. Review supabase/migrations/20261210000000_init.sql and supabase/functions/embed/index.ts against the official
   Supabase docs (pgvector avg over vector(384), Realtime publication + RLS, Supabase.ai Session gte-small, verify_jwt).
   Fix problems in a NEW migration.
2. Security: RLS audit (anonymous users: what can they read or write?), limits (answer length, rounds per minute per
   user, so nobody spams the arena), embed function only embeds once and checks the caller is authenticated, no
   secrets in the client. Write docs/SECURITY.md (short threat model + mitigations).
3. Connection: once the lead has the project URL and keys, deploy with the Supabase CLI (npx supabase) and verify
   end to end. Add a hall_of_fame() RPC (👑 / 👽 count per player) and write its signature in NOTES.md for the lead.
