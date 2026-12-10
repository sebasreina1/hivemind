# FAKER: 2-minute pitch

> One of you doesn't know the secret word. Give a one-word clue, blend in, and catch the faker.
> An AI detective knows the word, and it's voting too.

Setup before you speak: projector on `/?host` with the game created. The **lobby** shows the big QR and the 4-letter PIN. Your phone is already joined, so there's a 3rd player even if only 2 judges join. See DEMO.md.

## Script (≈2:00)

**0:00 — Hook (15 s), straight to the judges**
> "Judges, phones out. Scan this. You're about to play. One of you is going to get a secret word… and one of you won't. That person is the **faker**, and your job is to catch them."

*(Wait for the judges' names in the lobby: 10–20 s. Read their names out loud. It gets a laugh and makes sure they're in.)*

**0:30 — Clue phase (45 s timer on the screen)**
> "Look at your phone. Everyone has the word except one of you, who only gets the category. Type **one word** that proves you know it, but don't make it too obvious, or the faker learns the word."

*(While they type, point at the "who submitted" ticks on the projector.)*

**1:15 — Vote (30 s, but move on as soon as everyone has voted)**
> "All the clues are on the screen. Who's faking? Tap them."

**1:30 — Reveal (20 s): the twist**
> "Here's the faker… *(podium animation)* …and here's our **AI detective**. It knew the word all along. It turned every clue into an embedding, a vector of 384 numbers, on Supabase's Edge Runtime, and measured how close each clue is to the secret word. The clue furthest from the word gets accused. Today the AI said ___. Did it beat you?"

*(Point at the AI panel: each clue has a bar for how close it is to the word. The longest bar is the clue nearest the word; the shortest is the clue the AI accuses, marked on screen. If the bars don't show, read it out instead: "the AI found '___' furthest from the word".)*

**1:50 — How (10 s) + close**
> "All on Supabase: **Anonymous Auth**, so you joined with a PIN and no sign-up; **Realtime** for the lobby, the phases and the votes on every phone; an **Edge Function** running the gte-small embedding model, with no external AI key; **pgvector** for the similarity; and **Row Level Security** plus a hidden word bank, so you can't read the word from the dev tools. Each phone only ever sees its own role. FAKER: you can fool your friends, but can you fool the vectors?"

## Backup: solo vs the AI
If the room won't join (Wi-Fi, shy judges), play alone from your phone: press **+ AI player** once and **Start (AI fills the table)**. 🤖 Byte and 🤖 Sprocket give their own clues (picked by embeddings) and vote. One of them may be the faker. Line: *"Even the AI players are just vectors: the innocent bot picks the word closest to the secret, and the faker bot only knows the category."*

## 5 words for the demo
The host **can't pick the word**: `start_round` draws one at random from the 60-word bank (6 categories × 10). All 5 below are in the bank, so if one comes up, the presenter has a ready example to show the room after the reveal. Rehearse one round per category so you have an example for any draw.

| Word (category) | Innocent clues | Faker bluff that looks plausible | Tested |
|---|---|---|---|
| lifeguard (jobs) | whistle, beach, rescue | "jobs" → 0.78; random "spreadsheet" → 0.74 | ✅ API run: the AI accused the faker |
| volcano (places) | lava, eruption, magma | mountain | — |
| pizza (food) | pepperoni, slice, oven | Italian | — |
| penguin (animals) | tuxedo, ice, waddle | bird | — |
| umbrella (objects) | rain, drizzle, folding | handle | — |

Similarities from gte-small are squeezed into ~0.74–0.9, so a vague clue (the category itself) and a bluff are close. That's why it's a real game for the AI too.
**Rule to say out loud:** "Don't say the word itself." The game doesn't block it yet (issue #6).

## If someone asks
- **"Can I cheat by reading the network tab?"** The word bank has no client access at all. The word is never in the `games` row. `my_role` gives each player only their own role, and the faker gets no word, only the category. Covered by `scripts/e2e-api.sh`.
- **"Is the AI an LLM?"** No: sentence embeddings (gte-small, 384 dims) and a cosine similarity. It can't be prompt-injected, and it's fast (~1 s).
- **"What if the AI is wrong?"** That's the game: the faker gets +100 more when the AI accuses someone else.
