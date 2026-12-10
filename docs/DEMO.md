# HIVEMIND — demo checklist and fallback plans

Live site: https://sebasreina1.github.io/hivemind/ · Presenter: https://sebasreina1.github.io/hivemind/?present=1

## T−30 min
- [ ] **Auth rate limit raised** (issue #1). Supabase allows only **30 anonymous sign-ups per hour per IP**, and venue Wi-Fi is one IP. Check: Dashboard → Authentication → Rate Limits → anonymous sign-ins ≥ 500. Otherwise the room is locked out after ~30 joins.
- [ ] Don't run `scripts/e2e-*.sh` or open new incognito windows after this point: every one uses a sign-up.
- [ ] `main` is green in Actions, and the deployed `js/main.js` matches `main` (Pages can lag 1–2 min after a push).
- [ ] Delete test data: `npx supabase db query --remote --yes "delete from public.rounds where prompt like 'E2E:%'"`. The game always opens on the newest round, and a test round on the big screen looks bad.
- [ ] Warm up `embed`: play one round on the projector laptop and your phone, so the first answer at the demo isn't a cold start.

## T−5 min (projector laptop)
- [ ] Chrome, normal window (not incognito: the session must survive a reload), zoom 100%, full screen (⌃⌘F).
- [ ] Open `?present=1`. It joins by itself as "🖥️ Big Screen" and shows the big QR.
- [ ] Click once on the page to unlock sound. Check that 🔊 is on and the laptop volume is up.
- [ ] Do Not Disturb on. Close Slack/mail. Turn off any VPN.
- [ ] Phone (your own player) joined on mobile data, **not** venue Wi-Fi, as backup.
- [ ] Have the first prompt ready (see PITCH.md). Starting it with ✍️ gives a fresh round and starts the 30 s countdown for everyone.

## During the demo
- Press `Q` on the presenter to hide the QR once people have joined.
- Start a new round with 🎲 or ✍️. The countdown only runs for players who are already in when the round starts, so wait ~20 s for scans before starting.
- Meld (HIVEMIND! stamp) needs **3+ answers** and sync ≥ 80 %. Don't promise it: it happens only when the room really agrees.

## Fallbacks
| Problem | Sign | Plan B |
|---|---|---|
| Venue Wi-Fi blocks / is slow | Join spins, no bubbles | Laptop on phone hotspot. Tell the room to use mobile data. |
| Rate limit hit (429) | Join screen shows "Request rate limit reached" | Raise the limit in the Dashboard (30 s). Meanwhile play with the people already in. |
| QR image doesn't load | Empty white box | The QR comes from api.qrserver.com (external). Read the short URL under it out loud: `sebasreina1.github.io/hivemind` |
| `embed` slow or failing | Bubbles stay dotted ("thinking…") | Wait 5 s (cold start). If it still fails: Dashboard → Edge Functions → embed → Logs. Keep talking: the pitch works without the scores. |
| GitHub Pages down | 404 / old version | `npx serve .` on the laptop + hotspot. Phones can't reach localhost, so play from 3 laptop windows (2 incognito) instead. |
| Projector shows a stale round | Old prompt on screen | 🎲 for a new round. |
| Total failure | — | Screenshots in `docs/` (taken by `scripts/e2e-browser.mjs`) + explain the idea with the slide/pitch. |

## After the hackathon
- Lower the anonymous sign-up rate limit again.
- Rotate the database password and delete the `sbp_` access token: both were shared in a chat.
