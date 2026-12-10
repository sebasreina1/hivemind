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

*(Point at the similarity bars next to each clue.)*

**1:50 — How (10 s) + close**
> "All on Supabase: **Anonymous Auth**, so you joined with a PIN and no sign-up; **Realtime** for the lobby, the phases and the votes on every phone; an **Edge Function** running the gte-small embedding model, with no external AI key; **pgvector** for the similarity; and **Row Level Security** plus a hidden word bank, so you can't read the word from the dev tools. Each phone only ever sees its own role. FAKER: you can fool your friends, but can you fool the vectors?"

## 5 words for the demo
Pick words with an obvious category, so the faker can bluff from it, and lots of one-word clues, so innocents have choices. These are a first list; they get verified in a real round when the word bank is live (docs/TEST.md).

| Word | Category | Innocent clues that score high | A good faker bluff |
|---|---|---|---|
| volcano | Nature | lava, eruption, magma | mountain |
| pirate | People | treasure, parrot, ship | captain |
| pizza | Food | cheese, slice, pepperoni | Italian |
| vampire | Monsters | blood, fangs, Dracula | night |
| snowman | Winter | carrot, frosty, scarf | cold |

Fun to watch: the bluff is usually *close to the category* but *far from the word*. That's exactly the gap the AI detective measures.

## If someone asks
- **"Can I cheat by reading the network tab?"** The word bank has no client access at all. The word is never in the `games` row. `my_role` gives each player only their own role, and the faker gets no word, only the category. Covered by `scripts/e2e-api.sh`.
- **"Is the AI an LLM?"** No: sentence embeddings (gte-small, 384 dims) and a cosine similarity. It can't be prompt-injected, and it's fast (~1 s).
- **"What if the AI is wrong?"** That's the game: the faker gets +100 more when the AI accuses someone else.
