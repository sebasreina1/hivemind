# QA results

Scripts: `scripts/e2e-api.sh` (API, FAKER), `scripts/e2e-browser.mjs` and `scripts/try-prompts.mjs` (browser, HIVEMIND; to be ported).

## FAKER (current)
_Pending: waiting for the backend RPCs (`20261210040000_faker.sql`, function `clue`) to land on main._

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
