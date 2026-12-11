# FAKER

**Everyone gets the same secret word, except one faker. Give a one-word clue. Find the one who's bluffing.**
An AI detective plays every round: it knows the word, measures how close each clue is to it, and accuses too.

▶ **Play:** https://sebasreina1.github.io/hivemind/

| Mode | How |
|---|---|
| **Solo** | One person, one device, against 2–5 AI suspects. Open the link and press *Play solo*. |
| **Party** | Put `?host` on a big screen. Friends scan the QR (or type the 4-letter PIN) on their phones. The host can play too, from the big screen: the secret word only shows while you hold the card. |

## How a round works
1. Everyone sees the secret word, except the faker, who only gets the category.
2. Each player (human or AI) gives **one word** as a clue. The secret word itself is rejected.
3. Everyone votes for the faker. The **AI detective** accuses the clue that is semantically furthest from the word.
4. Step-by-step reveal: votes, then the faker unmasked, then the AI's evidence bars, then points.
   Innocents who catch the faker +100 · faker not caught +200 · faker fools the AI +100.

## Built on Supabase
- **Anonymous Auth:** no sign-up; you join with a name.
- **Postgres + RLS:** the faker can't read the word. `roles` rows are visible only to their owner, `word_bank` can't be read at all, votes are private until the reveal, and nobody can write another player's clue or vote.
- **Security-definer RPCs:** `create_game`, `join_game`, `start_round`, `my_role`, `start_vote`, `reveal`, `add_bot`, `remove_bot`, all host-checked.
- **Realtime:** postgres changes drive every screen. Broadcast announces votes (they are private) and Presence tracks the lobby.
- **Edge Functions + `Supabase.ai` (gte-small):** `clue` embeds each clue and scores it against the secret word. `bots` lets the AI suspects pick clues by vector similarity to the word (or only to the category, when the bot is the faker). No external AI API.
- **pgvector:** word, clue and vocabulary embeddings (384-d).

## Code
```
index.html, css/style.css (UI kit), css/screens.css (home, solo, party host, reveal)
js/api.js      Supabase client, RPC wrappers, realtime
js/app.js      router + home page with the animated demo table
js/solo.js     solo mode            js/host.js    party big screen (+ host-as-player)
js/player.js   party phone          js/reveal.js  shared animated reveal     js/fx.js  QR, confetti, sound
supabase/migrations/*.sql   schema, RLS, RPCs, bots      supabase/functions/{clue,bots}   Edge Functions
docs/FAKER.md  architecture contract   docs/SECURITY.md   docs/TEST.md   docs/PITCH.md
```
No build step. Run it locally with `cp config.example.js config.js` (fill in the URL and the publishable key) and `npx serve .`.
CI/CD (`.github/workflows/pipeline.yml`) runs syntax and secret checks on every PR. On `main` it pushes the migrations, deploys the Edge Functions and publishes GitHub Pages with cache-busted assets.

Built in one evening by a team of Claude Code agents (architecture, design, UX, connections & security, QA) working in parallel git worktrees. It started as HIVEMIND and pivoted to FAKER mid-hackathon.

## Credits
canvas-confetti (ISC) · qrcode-generator (MIT) · Google Fonts: Bebas Neue, Courier Prime (OFL) · gte-small embeddings via Supabase Edge Runtime.
