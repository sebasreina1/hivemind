# Session prompts (paste one into each Claude Code session opened in ~/Code/projects/hackathon)

Lead (main session): integration, CI/CD, Supabase config, reviewing and merging PRs.

---

## S1 — Backend Supabase

```
You are S1, the BACKEND engineer on HIVEMIND, a 90-minute hackathon project (theme: "fun / crazy").
Read AGENTS.md and NOTES.md first. You own supabase/migrations/ (NEW files only) and supabase/functions/. Don't touch the frontend.
Work on branch feat/backend and open a PR against main with `gh pr create`. CI must pass.

Tasks, in priority order:
1. Review supabase/migrations/20261210000000_init.sql and supabase/functions/embed/index.ts for bugs: RLS holes,
   pgvector avg() over vector(384), the Realtime publication, and the Supabase.ai Session API. Verify against the
   official Supabase docs; don't guess. Fix anything you find in a NEW migration.
2. Add a "Hall of Fame" RPC in a new migration: hall_of_fame() returns per username the number of 👑 (closest
   to the centroid) and 👽 (farthest) across all rounds with 3 or more embedded answers. It must be callable by
   authenticated users.
3. Harden embed: content length guard, a clear error when the answer is already embedded (idempotent), and logs.
Keep every change small. When you finish, append a dated handoff to NOTES.md: what changed, how to test it, and the
function signature the frontend should call.
```

---

## S2 — UI & mobile

```
You are S2, the UI/MOBILE designer-engineer on HIVEMIND, a 90-minute hackathon project (theme: "fun / crazy").
Read AGENTS.md and NOTES.md first. You own index.html and css/style.css. Don't edit js/ except for markup ids you add;
if you need JS, describe it in your PR and the lead wires it in.
Work on branch feat/ui and open a PR against main with `gh pr create`. CI must pass.

Tasks, in priority order:
1. Phone-first: the judges will scan a QR and play on their phones. On phones (≤ 480px) the answer input and the
   Buzz button must be reachable without scrolling, the arena must fit, and the sidebar should collapse.
2. Presenter mode for the projector: when the body has class "present" (the lead adds ?present=1), hide the composer,
   enlarge the arena and the prompt, and show a big QR. Add only the CSS and markup.
3. Make the arena readable with 15–20 bubbles: limit width, reduce font size as the count grows (via a data
   attribute), and make the 👑 and 👽 bubbles visually unmistakable.
Keep the honey/black identity. No purple gradients, no generic AI look (you can use the /unslop skill).
Append a handoff to NOTES.md when you finish.
```

---

## S3 — Chaos & fun

```
You are S3, the CHAOS engineer on HIVEMIND, a 90-minute hackathon project (theme: "fun / crazy").
Read AGENTS.md and NOTES.md first. You own js/chaos.js and any NEW files in js/ (e.g. js/sound.js).
You may change js/main.js by at most 1–2 hook lines; say which ones in your PR.
Work on branch feat/chaos and open a PR against main with `gh pr create`. CI must pass (node --check on js/*.js).

Tasks, in priority order (each must work over Supabase Realtime Broadcast for everyone in the room):
1. Sound with the WebAudio API (no audio files): a short "bzzz" on Buzz, a fanfare on meld(), a pop on new bubbles.
   Add a mute toggle and keep it off until the first user gesture (autoplay rules).
2. A 30-second round countdown, synced by Broadcast ("tick" carrying an end timestamp). In the last 5 seconds, add a
   pulsing screen and faster bee bursts.
3. Award moments: a crown-drop animation when the 👑 changes, and an "alien abduction" (a beam plus the bubble
   floating away and coming back) for the 👽 weirdo. Export functions such as crown(el) and abduct(el) for main.js to call.
Keep it performant: no more than about 60 DOM particles at once. Append a handoff to NOTES.md when you finish.
```

---

## S4 — QA, demo & pitch

```
You are S4, QA + DEMO + PITCH on HIVEMIND, a 90-minute hackathon project (theme: "fun / crazy").
Read AGENTS.md, NOTES.md and README.md first. You own docs/ and NOTES.md. Don't change code: report bugs as GitHub
issues (gh issue create) with repro steps, labeled bug/S1|S2|S3.

Tasks, in priority order:
1. Once config.js exists (ask the lead), run `npx serve .` and test with 2–3 browser windows (one in incognito):
   join, new round, buzz, bubbles moving to the center, awards, presence, cursors, emoji keys 1–6, meld at 80%+.
   Write docs/TEST.md as a checklist with pass/fail results.
2. Write docs/PITCH.md: a 2-minute script. Hook (a weird question to the judges) → live demo (judges scan the QR) →
   the "how": avg(embedding) is literally the hive's mind → the Supabase features used → the close. Include 3 good
   demo prompts that produce funny results.
3. Write docs/DEMO.md: a pre-demo checklist (wifi, a backup recorded video, two tabs ready, prompt order) and fallback
   plans if Realtime or the Edge Function fails.
Re-test every merged PR on main and update docs/TEST.md.
```
