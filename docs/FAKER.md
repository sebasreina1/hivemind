# FAKER: the architecture contract (source of truth)

> One of you doesn't know the secret word. Give a one-word clue, blend in, and catch the faker.
> The AI detective knows the word: it measures how close each clue is to the word (embeddings) and
> accuses the clue that is furthest away.

This pivot replaces HIVEMIND. It reuses the stack: Anonymous Auth, Realtime, the Edge Function with gte-small, RLS and CI/CD.
Lobby-style flow (host screen + phones). Do NOT copy any existing brand's look: no purple/white quiz-show
palette, no shape-and-color answer buttons.

## Screens

| Who | URL | Screen sequence |
|---|---|---|
| Host (projector) | `/?host` | Create game → **LOBBY: big QR + 4-letter PIN + players joining** → CLUE (timer, who submitted) → VOTE (all clues shown, timer) → REVEAL (faker unmasked, AI's accusation, votes, **animated podium**) → Next round |
| Player (phone) | `/?pin=ABCD` (the QR) or `/` → enter PIN | Name → Waiting room → CLUE: your word (or "YOU ARE THE FAKER", plus the category) + one-word input → VOTE: tap a player → Result (caught / fooled, +points) |

The host drives the phases. Timers live on the host screen, which calls the RPC when they reach 0. Phones only react to `games` changes.

## Data (migration `20261210040000_faker.sql`, owned by BACKEND)

```
word_bank(id, word, category, embedding vector(384) null)   -- no client access at all
games(id, pin text unique (4 uppercase letters), host_id uuid, phase text check in ('lobby','clue','vote','reveal'),
      round int default 0, word_id bigint null (hidden: word_bank is unreadable), phase_ends_at timestamptz null,
      last_result jsonb null, created_at)
players(id, game_id, user_id default auth.uid(), name (1..16), color (#hex6), score int default 0, joined_at,
        unique(game_id,user_id))
roles(game_id, round, user_id, is_faker bool, primary key(game_id, round, user_id))   -- each user reads ONLY their own row
clues(id, game_id, round, user_id default auth.uid(), clue text (1..24, one word: no spaces), similarity float null,
      created_at, unique(game_id, round, user_id))
votes(game_id, round, voter_id default auth.uid(), suspect_id uuid, primary key(game_id, round, voter_id))
```

RLS: games, players and clues are readable by authenticated users (clue.similarity is only filled in, never secret).
votes: each user reads only their own (the totals come in last_result). roles: own row only. word_bank: nothing.
Realtime publication: games, players, clues, votes.

## RPCs (security definer, `set search_path = public, extensions`, check `auth.uid()`)

| RPC | Who | Does | Returns |
|---|---|---|---|
| `create_game()` | anyone | new game with a unique random PIN; the caller is host_id | games row |
| `join_game(p_pin text, p_name text, p_color text)` | anyone | upsert into players (only while phase = 'lobby', or later as a spectator who still gets a role next round) | players row + `game_id` |
| `start_round(p_game bigint)` | host | requires ≥3 players; round += 1; random word from word_bank (not used in this game); random faker; inserts roles; phase = 'clue', phase_ends_at = now() + 45s | games row |
| `my_role(p_game bigint)` | player | for the current round | `{round, is_faker, word (null when faker), category}` |
| `start_vote(p_game bigint)` | host | phase = 'vote', phase_ends_at = now() + 30s | games row |
| `reveal(p_game bigint)` | host | computes the result, adds the scores, phase = 'reveal', saves last_result | last_result |

`last_result` jsonb:
```
{ round, word, category,
  faker: {user_id, name, color},
  caught: bool,                         -- the faker had strictly the most votes
  ai_suspect: {user_id, name} | null,   -- clue with the LOWEST similarity to the word
  ai_correct: bool,
  clues: [{user_id, name, color, clue, similarity, votes}],   -- ordered by similarity desc
  scores: [{user_id, name, color, score, delta}]              -- ordered by score desc
}
```
Scoring: each innocent player who voted for the faker gets +100. The faker gets +200 if not caught, and +100 more if the AI accuses someone else.

## Edge Function `clue` (owned by BACKEND)
`POST {clue_id}` with the player's JWT. Checks that the clue belongs to the caller. If the game's word has no embedding yet, it computes
and stores it. Then it embeds the clue and saves `clues.similarity` (cosine; both vectors are normalized, so it is a dot product).
Idempotent: if similarity is already set, it returns `{ok, cached:true}`.

## Frontend (no build, ES modules)

| File | Owner | Contents |
|---|---|---|
| `index.html` | DESIGN | Shell: `#screen` (where views render), fonts, CSS/JS libraries |
| `css/style.css` | DESIGN | Game UI kit (big buttons, cards, PIN, podium, timer), projector + phone layouts |
| `js/api.js` | ARCHITECT | Supabase client, signIn, RPC wrappers, `watchGame(gameId, handlers)` |
| `js/app.js` | ARCHITECT | Router: `?host` → host.js; otherwise → player.js |
| `js/host.js` | ARCHITECT | Host screens + timers + auto-advance |
| `js/player.js` | UX | Phone screens |
| `js/fx.js` | UX | QR (library), confetti (canvas-confetti), sounds (reused from chaos.js), podium animation |

`js/api.js` API (stable, use it as is):
```js
export const sb;                                   // supabase client
export async function ensureSession()              // anonymous sign-in, reused
export const rpc = { createGame, joinGame(pin,name,color), startRound(id), myRole(id), startVote(id), reveal(id) };
export async function submitClue(gameId, round, clue)   // insert + invoke 'clue'; returns {error?}
export async function vote(gameId, round, suspectId)
export async function loadPlayers(gameId), loadClues(gameId, round)
export function watchGame(gameId, { onGame, onPlayers, onClues, onVotes, onVoted, onPresence, presence })  // returns channel
// vote() broadcasts 'voted' {uid} on the game channel (votes are RLS-private): call watchGame BEFORE vote().
export function h(tag, props, ...kids)   // DOM helper, text always as textContent
export function secondsLeft(ts), myId(), getGame(id), myVote(gameId, round), COLORS
```
Views receive `(root, ctx)` and re-render on every event. Use `textContent` for user text (never innerHTML with data).

## Third-party code
Permissive licenses only (MIT/ISC/Apache-2.0/CC0). Load from cdn.jsdelivr.net with a pinned version. Credit each one in
`README.md` → "Credits". Candidates: canvas-confetti (ISC), qrcode-generator (MIT), Kenney UI assets (CC0).

## v2: AI players (🤖) and solo games (18:30)
Goal: you can play with **1 human**. The game fills the table with AI players who give clues and vote.

### Data (BACKEND, NEW migration `20261210050000_bots.sql`)
- `players.is_bot bool default false`. A bot has `user_id = gen_random_uuid()` and is not in auth.users: drop or
  adjust the FKs to auth.users on players/roles/clues/votes if they exist. RLS still protects humans (bots are written
  only by definer RPCs / service_role).
- `clue_vocab(word text primary key, embedding vector(384) null)` with ~300 common one-word hints (adjectives,
  places, actions, objects; e.g. hot, sweet, wet, loud, round, metal, kitchen, ocean, run, sharp…). No client access.

### RPCs
| RPC | Who | Does |
|---|---|---|
| `add_bot(p_game)` | host, lobby only | adds a bot with a fun name ("🤖 Byte", "🤖 Pixel", "🤖 Echo", "🤖 Nova", "🤖 Glitch", "🤖 Sprocket") and a color; max 6 bots → players row |
| `remove_bot(p_game, p_player bigint)` | host, lobby | removes a bot |
| `start_round` (changed) | host | **at least 1 human**; if players < 3 it adds bots until there are 3. The faker is random among humans AND bots |
| `reveal` (changed) | host | before counting, inserts the **bot votes**: an innocent bot votes for the clue with the LOWEST similarity, excluding its own; a faker bot votes for the innocent with the lowest similarity. A bot's clue counts like anyone's |

### Edge Function `bots` (BACKEND)
`POST {game_id}` with the HOST's JWT, right after start_round. For every bot without a clue this round:
- innocent bot: the `clue_vocab` word closest to the secret word, picked at random from the top 5 so it doesn't repeat,
  never the word itself, a plural of it, or a substring of it;
- faker bot: it does NOT know the word, only the category: the clue_vocab word closest to the CATEGORY, random from the top 5.
It inserts the clue with its similarity to the word already computed (that's how the AI detective judges it too). Missing
embeddings are computed lazily and stored. It responds `{ok, clues:n}` in < 5 s. Optional: a 1–3 s delay per bot, so they feel human.

### Frontend
- host.js (ARCHITECT): lobby "Start" enabled with ≥1 human; "+ AI player 🤖" button (add_bot), removable chips;
  calls `bots` after start_round; vote counting only expects humans.
- player.js (UX): 🤖 badge on bots; voting for bots is allowed.

## v3: the faker's last chance (revancha)
If the table CATCHES the faker, the faker gets one guess at the secret word before the final reveal.
Guessing right steals the round.

### Phases: lobby → clue → vote → **guess** (only if caught) → reveal
- `reveal(p_game)` (changed): computes the votes as before. If `caught`: phase = 'guess', phase_ends_at = now() + 20 s,
  and last_result is saved with `guess: {"pending": true}`. Scores are NOT applied yet. If not caught: as before.
- `faker_guess(p_game bigint, p_guess text)` NEW. Callable by the faker of the current round (human), or by the host
  when the faker is a bot (the `bots` function calls it with service_role). Only in phase 'guess'. Normalizes the guess
  (lower, trim, plural s/es). Applies the scores: if `correct`, the faker gets +250 and the innocents get NO +100 for the
  catch; otherwise the normal caught scoring applies (innocents who voted for the faker +100). Sets
  `last_result.guess = {"word": p_guess, "correct": bool, "by": "human"|"bot"}`, last_result.scores with the final
  deltas, `last_result.stolen = correct`, and phase = 'reveal'.
- `skip_guess(p_game)` NEW, host only, phase 'guess' (the timer ran out): guess = {"timeout": true}, normal scoring,
  phase = 'reveal'.
- Edge Function `bots` (changed): `POST {game_id, action: "guess"}` with the host's JWT. If the faker is a bot: embed the
  innocents' clues, take the centroid, pick the `word_bank` word in the round's category closest to it (pgvector),
  and call faker_guess for the bot. Responds `{ok, guess}`.

### Frontend
- host.js / solo.js (ARCHITECT): phase 'guess' → a "LAST CHANCE" screen with a 20 s timer; if the faker is a bot the host
  calls `bots {action:'guess'}`; at 0 → skip_guess. The shared reveal shows a beat after the stamp:
  "…but they guessed “X”: STOLEN!" or "guessed “X”: wrong".
- player.js (UX): phase 'guess' → the faker gets a big input "Guess the word to steal the round" with the category
  shown; everyone else gets "Caught! The faker is guessing the word…". The result explains whether it was stolen.
