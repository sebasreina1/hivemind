# FAKER: demo checklist and fallback plans

Live: https://sebasreina1.github.io/hivemind/ · Host screen: https://sebasreina1.github.io/hivemind/?host · Players: QR or `/?pin=ABCD`

## T−30 min
- [ ] **Anonymous sign-up limit raised** (issue #1). The default is ~30/h per IP, and the whole room shares the venue Wi-Fi IP. Check under Dashboard → Authentication → Rate Limits: anonymous ≥ 500/h.
- [ ] `main` green in Actions. The deployed `js/app.js` matches `main` (Pages lags 1–2 min).
- [ ] `bash scripts/e2e-api.sh` → ALL PASSED. It reuses 3 cached sessions, so no new sign-ups. Don't open new incognito windows after this.
- [ ] Warm up the `clue` function: play one full round (host + 2 windows + phone), so the first clue at the demo isn't a cold start (~5–10 s).
- [ ] Word bank has embeddings for the demo words, or the first round computes them; the warm-up round covers this.

## T−5 min (projector laptop)
- [ ] Chrome, normal window (not incognito: the host session must survive a reload), zoom 100 %, full screen (⌃⌘F).
- [ ] **Hard reload (⌘⇧R)** on the host screen and on your phone after the last deploy: GitHub Pages lets browsers cache JS for 10 min, so a plain reload can run the old version.
- [ ] Open `/?host` → **Create game**. The lobby shows the QR and the PIN.
- [ ] Click once on the page so sound can play. Laptop volume up.
- [ ] Do Not Disturb on. Slack/mail closed. VPN off.
- [ ] Your phone joined **on mobile data** with the PIN, as backup. With fewer than 3 people, **Start (AI fills the table)** adds 🤖 players automatically, so the game always runs.

## During the demo
- Don't start the round until the judges' names are in the lobby. Players who join late only get a role next round.
- The host screen drives the timers (45 s clue, 30 s vote). **Don't reload the host mid-phase.** If you have to, the timers come back from `phase_ends_at`.
- Reveal: give the podium animation a second, then point at the AI's accusation.

## Fallbacks
| Problem | Sign | Plan B |
|---|---|---|
| Venue Wi-Fi blocks / slow | Phones stuck on "joining" | Laptop on phone hotspot. Tell the room to use mobile data. |
| Sign-up limit (429) | Player sees a rate-limit message | Raise the limit in the Dashboard (30 s). Meanwhile, the people already in keep playing. |
| QR doesn't scan / doesn't load | — | Read the PIN out loud: open `sebasreina1.github.io/hivemind` and type it. |
| < 3 players | — | Not a problem: Start fills the table with 🤖 AI players (or press **+ AI player**). |
| Nobody joins at all | Lobby empty | Join from your phone and play **solo vs the bots** on stage: it shows the whole game in 90 s. |
| `clue` slow / fails | Clue stays without a similarity | Carry on to the vote. The humans still play, and the AI just has fewer clues. Logs: Dashboard → Edge Functions → clue. |
| Host stuck in a phase | Timer at 0, nothing happens | Reload `/?host` (same session = still host). If it's still stuck, create a new game: everyone re-joins with the new PIN in ~20 s. |
| GitHub Pages down | 404 / old version | `npx serve .` + hotspot. Phones can't reach localhost, so play with 3 windows on the laptop (2 incognito). |
| Total failure | — | Screenshots in `/tmp/hm-shots*` (from the scripts) + explain the game with the pitch. |

## After the hackathon
- Lower the anonymous sign-up limit again.
- Rotate the database password and delete the `sbp_` access token (both were shared in a chat).
