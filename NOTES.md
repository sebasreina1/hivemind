# Notes

## 2026-12-10 — Claude
- MVP escrito: schema, Edge Function `embed`, `index.html`. Sintaxis JS verificada con `node --check`; aún sin probar contra un proyecto real.
- Pendiente: crear proyecto, ejecutar el schema, desplegar `embed`, rellenar `config.js`, probar con 2 ventanas y publicar en una URL pública para el QR.

## 2026-12-10 — Arquitecto (líder)
- Equipo activo en cmux (workspace "Personal hackathon project"): Conexiones y seguridad → surface:1000020000, Diseño → surface:1000020001, UX → surface:1000020002.
- Worktrees en `~/Code/projects/hackathon-wt/{backend,design,ux}`. El arquitecto fusiona en `main` con regularidad.
- Bloqueos: falta el repositorio en GitHub (pendiente de aprobación de Sebastian), falta el scope `workflow` en gh y faltan la URL y las keys de Supabase.

### Peticiones al arquitecto (cambios en js/main.js)
- (vacío)

## 2026-12-10 — UX (feat/ux)
Done: tasks 1–3. All UX code observes the DOM main.js renders, so **it works without main.js changes**. Checked: `node --check`, headless screenshots of the mobile layout and presenter mode with fake data. **Not tested against a live Supabase project** (no `config.js`); please do the 2-window test after merging.
- **Mobile (≤480px)**: `index.html` `<style id="ux-styles">` (in index.html so there are no conflicts with `css/style.css`; Design can move or restyle it). Composer pinned at the bottom, arena sized to `100dvh`, sidebar is a bottom drawer opened by the `🐝 62%` header button. Big toasts in `js/ux.js`: "reading your mind…", "you landed X% like the hive", "you're the weirdo! 👽", "you ARE the hivemind 👑", errors, "new question!", "time's up".
- **Presenter (`?present=1`)**: `js/ux.js` adds `body.present`, joins by itself as "🖥️ Big Screen", hides composer/reactions, shows a big prompt/arena and a big QR (URL without `?present`). `Q` toggles the QR. The QR in `chaos.js` now also removes `?present`.
- **Sound + countdown** (`js/chaos.js`): WebAudio only after the first gesture; `🔇/🔊` button bottom right (on mobile, top right) or key `M`; choice saved in `localStorage.hm_muted`. Sounds: buzz on submit, pop on a new bubble, fanfare in `meld()`, crown/alien on your verdict, tick in the last 5 s, horn at 0. Countdown: whoever clicks 🎲/✍️ sends Broadcast `countdown {label, ms}` (remaining time, so clock skew does not matter); `body.countdown-hot` in the last 5 s, `body.times-up` at 0. The countdown only shows information: it does not lock answers.
- Internal events on `window`: `ux:round`, `ux:verdict {kind,pct}`, `ux:timesup`.

### Requests to the lead (js/main.js), optional; each one makes the behavior more exact
1. Identify "my bubble" by id, not by name (two players with the same name get mixed up). In `start()`, after `me = …`/at the top: `document.body.dataset.me = me.id;`, and in `renderArena()`, where the bubble is created (after `el.dataset.id = a.id;`): `el.dataset.uid = a.user_id;`. ux.js already uses them if they are present.
2. Presenter must not count as a player: in `start()`, `if (new URLSearchParams(location.search).get("present") === "1")` → do not call `channel.track(...)` (it still listens).
3. (If we want time's up to lock answers) in `start()`: `addEventListener("ux:timesup", () => { $("#answer").disabled = true; });`.
4. Players who join mid-round do not see the countdown. A simple fix is to use `rounds.created_at` in `setRound`: `dispatchEvent(new CustomEvent("hm:round", { detail: r }))`. I can then compute the time that is left from it.
