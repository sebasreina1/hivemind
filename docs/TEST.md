# QA results

Scripts (FAKER): `bash scripts/e2e-api.sh` (API + security, cached sessions) and `node scripts/e2e-faker.mjs [url]` (host + 3 players in Chrome; needs `playwright-core`). HIVEMIND-era: `e2e-browser.mjs`, `try-prompts.mjs`.

## FAKER v2: solo games with AI players (🤖)
- API `e2e-api.sh` solo case ✅: add_bot/remove_bot host-only · start_round fills to 1 human + 2 bots · `bots` fn host-only, 2 clues in ~1.2 s, never the secret word · bot votes counted at reveal (3 votes) · faker seen as a bot and as the human; the AI caught both.
- Browser `SOLO=1 e2e-faker.mjs` → 21/21 ✅: Start enabled with 1 human ("AI fills the table"), "+ AI player" chip, bots clue → host goes to VOTE by itself, Ana votes for 🤖, reveal by itself, Ana seen as innocent and as faker.
- Screens: `docs/screens/` (36 JPEGs, gallery `index.html`). Phone screens look good. Projector issues: reveal (#7, #8 + dark title), vote cards and landing (#9).

## FAKER (current), 2026-12-10

### Re-test after #6/#7/#8 fixes (main = deployed, host.js 39abbf3d)
| Issue | Result | |
|---|---|---|
| #6 secret word as clue | ✅ closed | rejected on the server (P0001, incl. UPPERCASE+plural); phone shows "No saying the word! 🤫" and you can retry |
| #7 AI similarity bars | ❌ open | values fixed (100/100/12 %, suspect row marked), but `.sim-bar` is 1663×**0** px: invisible |
| #8 visual pass | ❌ open | ✅ lobby PIN fits, phone header spaced, vote list stays · ❌ reveal names 30 px, no CAUGHT stamp on host, podium starts at y=906 |
API `e2e-api.sh`: all passed (now 41 checks with #6). Browser `e2e-faker.mjs`: 29/32 local and deployed; the 3 failures are #7/#8.
Gotcha: GitHub Pages sends `cache-control: max-age=600`, so a browser can run 10-minute-old JS after a deploy (DEMO.md: hard reload).


### API: `scripts/e2e-api.sh` → 39/39 ✅
| Area | Checks |
|---|---|
| Lobby | create_game → 4-letter PIN, phase lobby · start_round refused with < 3 players and for a non-host · join_game ×3 (lowercase PIN ok) · bad colour rejected |
| Roles | exactly 1 faker · **faker gets NO word**, only the category · innocents share the word · a player reads only their own role · word_bank unreadable (403) · games row doesn't leak the word |
| Clues | one-word rule (space → 400) · `clue` fn ~1.2–1.8 s · someone else's clue → 403 · similarity on all 3 clues |
| Vote/reveal | start_vote host-only · 3 votes · a player reads only their own vote · reveal → last_result: right faker, caught, **AI accuses the furthest clue**, clues sorted, +100 innocents / +0 caught faker, phase reveal |

Finding: the secret word itself is accepted as a clue (similarity 1.0) → #6.

### Browser game: `scripts/e2e-faker.mjs` → 24/25 local (main @7cda87f) and 24/25 on https://sebasreina1.github.io/hivemind/ (same single failure: bars 84/84/78 %)
| Check | Result |
|---|---|
| Host creates game, PIN + QR in lobby | ✅ |
| 3 players join from the QR link (PIN prefilled), host lists them live | ✅ |
| Start → every phone gets its role; 1 faker with category only; timers on host and phone | ✅ |
| All clues in → host goes to VOTE by itself (1.4 s) and shows the 3 clues | ✅ |
| All votes in → host reveals by itself (0.8 s) | ✅ |
| Reveal: right faker, CAUGHT, AI accuses the faker, word shown, podium | ✅ |
| Phones: Busted +0 / Faker caught +100 | ✅ |
| Next round starts on the phones | ✅ |
| Phone 390 px: no horizontal scroll | ✅ |
| AI similarity bars visibly different | ❌ 81/81/75 % and not drawn → #7 |

Visual problems (lobby PIN cut off at 1080p, reveal names tiny, podium order, phone header) → #8.

## HIVEMIND (before the 18:15 pivot): browser E2E, 2026-12-10
3 players in separate Chrome profiles (= separate anonymous users) + presenter, local `npx serve` and the deployed site.

| Check | Local | Deployed |
|---|---|---|
| Join, presence lists everyone | ✅ | ✅ |
| New round reaches every window | ✅ | ✅ |
| 30 s countdown synced, time's up in another window | ✅ (diag) | ✅ |
| 3 answers embedded and placed (1.6–2.1 s) | ✅ | ✅ |
| 👑/👽 correct, 👑 nearer the centre | ✅ | ✅ |
| Awards, sync %, buzz status, one answer per round | ✅ | ✅ |
| Live cursors, emoji key 1, M mute | ✅ | ✅ |
| Phone 390 px: no horizontal scroll, composer, drawer | ✅ | ✅ |
| Presenter: auto-join, QR without `?present`, not in player list | ✅ | ✅ |
| Meld at sync ≥ 80 % ("What's inside a cloud?" → 82 %) | — | ✅ |
| Console errors | only `/favicon.ico` 404 | none |

Seen once, not reproduced: one answer missing from a round (2 of 3 bubbles).
Issues filed: #1 anonymous sign-up limit (still relevant for FAKER), #2 misleading join error, #3 anyone can wipe the round, #4 arena layout, #5 late joiners get no countdown. #2–#5 are HIVEMIND-only after the pivot.
