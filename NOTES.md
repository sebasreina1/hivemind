# Notes

## 2026-12-10 — Claude
- MVP escrito: schema, Edge Function `embed`, `index.html`. Sintaxis JS verificada con `node --check`; aún sin probar contra un proyecto real.
- Pendiente: crear proyecto, ejecutar el schema, desplegar `embed`, rellenar `config.js`, probar con 2 ventanas y publicar en una URL pública para el QR.

## 2026-12-10 — Conexiones y seguridad (feat/backend)

### Tareas 1 y 2 hechas: revisión + hardening
- Revisión: `avg(vector)` sobre `vector(384)` y `<=>` coseno están bien; el centroide no está normalizado, pero el coseno no depende de la escala. Realtime + RLS (`select` para `authenticated`) es correcto. `Supabase.ai.Session("gte-small")` con `mean_pool` + `normalize` da 384 dimensiones.
- Problemas encontrados y corregidos en la migración NUEVA `supabase/migrations/20261210010000_hardening.sql`:
  1. Un cliente podía insertar su propio `embedding` (trampa para ser 👑) o `created_at`. Ahora hay privilegios por columna: answers solo `round_id, username, color, content`; rounds solo `prompt, created_by`.
  2. `color` era texto libre que acaba en `--c` (inyección CSS `url()`). Ahora exige `^#[0-9a-fA-F]{6}$`. Los COLORS de main.js lo cumplen.
  3. Rondas sin límite. Trigger: 3 por jugador por minuto y 1 cada 5 s en total (error `P0001` con un mensaje para mostrar).
  4. Respuestas solo a rondas de menos de 15 min.
  5. Políticas en `realtime.messages` para el canal privado `hive` (Broadcast/Presence).
- `embed`: ahora comprueba que el que llama es dueño de la respuesta, embebe una sola vez (`where embedding is null`), valida `id` y no filtra los errores internos.
- `docs/SECURITY.md`: modelo de amenazas + checklist de despliegue.
- Sin probar contra un proyecto real (no hay Postgres/Deno en local). Se verifica en la tarea 3.

### Nuevo RPC para el líder
`hall_of_fame(p_limit int default 10) → table(user_id uuid, username text, color text, kings int, weirdos int, answers int)`
Uso: `sb.rpc("hall_of_fame", { p_limit: 10 })`. Ordena por 👑 y luego 👽. Solo cuenta rondas con ≥2 respuestas con embedding.

### Peticiones al líder (`js/main.js`)
- [ ] Canal privado: `sb.channel("hive", { config: { private: true, presence: { key: me.id }, broadcast: { self: false } } })`. Cuando funcione, desactivar "Allow public access" en Realtime (ver SECURITY.md).
- [ ] Mostrar los errores `P0001` (rate limit / ronda cerrada): `error.message` ya trae el texto 🐝.
- [ ] Al crear una ronda no hace falta enviar `created_by` (sale del default), aunque enviarlo sigue funcionando.

### Tarea 3: pendiente, bloqueada
Necesito la URL del proyecto, el project ref y un `SUPABASE_ACCESS_TOKEN` (o un `npx supabase login`) para `db push` + `functions deploy embed` + la prueba de punta a punta.
## 2026-12-10 — Arquitecto (líder)
- Equipo activo en cmux (workspace "Personal hackathon project"): Conexiones y seguridad → surface:1000020000, Diseño → surface:1000020001, UX → surface:1000020002.
- Worktrees en `~/Code/projects/hackathon-wt/{backend,design,ux}`. El arquitecto fusiona en `main` con regularidad.
- Bloqueos: falta el repositorio en GitHub (pendiente de aprobación de Sebastian), falta el scope `workflow` en gh y faltan la URL y las keys de Supabase.

### Peticiones al arquitecto (cambios en js/main.js)
- (vacío)

## 2026-12-10 — DESIGN (feat/design)
- Done tasks 1–3 in `css/style.css` only. All existing classes and ids are kept.
- Arena: honeycomb texture, honey rings, a glowing core that pulses, and a "👽 WEIRDO ZONE" rim label. `.king` = molten honey bubble, bigger, crown glow pulse. `.weird` = toxic green, dashed, jitter + glow. `.pending` = dotted + wobble. Every bubble pops in.
- Join screen: Bungee display font (`@import` in the CSS), 3D honey title, drifting comb, a bee that flies around the form (CSS `offset-path`).
- `body.meld`: shake + arena glow + a big "HIVEMIND!" stamp (`body::after`). `body.countdown-hot`: red pulsing vignette (`#app::after`), throbbing prompt, red Buzz button. UX: just toggle the class.
- Phone: composer is sticky at the bottom (16px input, so iOS doesn't zoom), smaller bubbles. Projector ≥1600px: wider sidebar. Respects prefers-reduced-motion.
- Checked with headless Chrome screenshots of a static mock (desktop 1600, join 1280, narrow ~500). Not yet checked with real data in two windows.
- Requests → UX (index.html): the inline `style="color:var(--hot)"` on `#join-status` and `style="color:var(--mute)"` in `#awards` can move to CSS if you want; not blocking.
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

## 2026-12-10 — Arquitecto
- Integrado en main: feat/backend, feat/design y feat/ux. CI/CD en verde y web en https://sebasreina1.github.io/hivemind/
- js/main.js: aplicadas las peticiones 1–4 de UX (`body.dataset.me`, `el.dataset.uid`, el presentador no hace track, `ux:timesup` bloquea la respuesta y el evento `hm:round {created_at…}` se emite en cada setRound).
- `.gitattributes`: NOTES.md se fusiona en modo union; escribid solo añadiendo al final.
- Supabase: project ref svycyyhtbstdkomtnvgm, con las variables de repo SUPABASE_URL y SUPABASE_PROJECT_REF ya creadas. Faltan SUPABASE_ANON_KEY (variable) y los secretos SUPABASE_ACCESS_TOKEN y SUPABASE_DB_PASSWORD.

## 2026-12-10 — Arquitecto: Supabase conectado
- Proyecto `svycyyhtbstdkomtnvgm` (us-east-2). `config.js` (gitignored) creado en main y en los 3 worktrees.
- Migraciones `init` + `hardening` aplicadas vía session pooler `aws-0-us-east-2.pooler.supabase.com:5432` (usuario `postgres.svycyyhtbstdkomtnvgm`). La contraseña NO va en el repo.
- Pendiente: Anonymous sign-ins (dashboard) y `functions deploy embed` (necesita `supabase login` / access token).
### Re-revisión con supabase-postgres-best-practices (migración `20261210020000_review_fixes.sql`)
- Grants por columna + `user_id` por defecto: correcto, sin cambios. Postgres solo comprueba los privilegios de las columnas que nombra el INSERT; los defaults se rellenan igual, y el identity `id` no necesita USAGE del sequence. `RETURNING` (`.select()`) usa el grant de select.
- Triggers de rate limit / ronda cerrada: pasan de `security definer` a `security invoker` + `search_path = ''` (regla del skill). Solo leen `rounds`, que `authenticated` ya puede leer.
- Las políticas usan `(select auth.uid())` / `(select realtime.topic())` (rendimiento RLS).
- Las políticas de `realtime.messages` **solo aplican a canales privados**: sin `private: true` en `js/main.js`, Broadcast y Presence siguen abiertos a cualquiera con la anon key. Petición al líder sin cambios (ver arriba).
- Índice FK `answers(user_id)`; se elimina `answers_round_idx` porque `unique(round_id, user_id)` ya lo cubre.
- `hall_of_fame`: `HAVING count(*) >= 3`, igual que la regla 3+ de los premios en la UI. La firma no cambia.
- Sigue sin ejecutarse contra el proyecto: pendiente de la MCP/keys (`svycyyhtbstdkomtnvgm`). Plan: aplicar las 3 migraciones, `get_advisors` (security + performance), desplegar `embed` y probar en 2 ventanas.
- `embed` desplegado (ACTIVE, verify_jwt). Anonymous sign-ins activos.
- **Bug encontrado y arreglado**: este proyecto no da privilegios automáticos a `service_role` (solo `Dxtm`), así que `embed` devolvía 404 "answer not found". Nueva migración `20261210020000_service_role_grants.sql` (SELECT en rounds/answers, UPDATE solo de `embedding`). Backend: tenlo en cuenta en cualquier tabla nueva.
- Prueba E2E por API (2 usuarios anónimos): ronda ✔, respuestas ✔, embed ~0,8 s ✔, `round_results` ✔, `hall_of_fame` ✔; trampa de embedding → 403 ✔; embed de respuesta ajena → 403 ✔. Datos de prueba borrados.
- Falta: prueba en navegador con 2 ventanas (Realtime/Presence) y URL pública para el QR.

### Prueba real contra svycyyhtbstdkomtnvgm (conexiones y seguridad)
Test E2E con supabase-js (3 jugadores anónimos) en el scratchpad. Resultados hasta ahora:
- ✅ Login anónimo; un cliente sin sesión no lee nada (`permission denied for table rounds`).
- ✅ El rate limit de rondas funciona (otro miembro del equipo estaba creando rondas a la vez y bloqueó las mías: comportamiento esperado).
- ❌→✅ **Canal privado `hive`**: falla con `Unauthorized: You do not have permissions to read from this Channel topic: hive` si no se llama a `setAuth`. Las políticas y los grants están bien (comprobado con `db query --read-only`). Causa: el socket se une con la anon key antes de que llegue el JWT del usuario. Con `await sb.realtime.setAuth()` antes de `subscribe()` → SUBSCRIBED.
- ⚠️ **Rate limit de login anónimo (429 `over_request_rate_limit`)**: el default es ~30/hora por IP. En la demo toda la sala comparte la IP del Wi-Fi, así que el ~30.º jugador no entra. Mis pruebas lo agotaron temporalmente.

### Peticiones al líder (urgentes para la demo)
- [ ] **Dashboard → Authentication → Rate Limits → anonymous sign-ins: subir a ~300/hora.** Es config remota, así que no la toco yo. Hasta entonces el login anónimo puede devolver 429 a todos desde esta IP.
- [ ] `js/main.js`, al activar el canal privado: `await sb.realtime.setAuth();` justo después de `signInAnonymously()`/recuperar sesión y antes de `sb.channel("hive", { config: { private: true, … } })`. Sin esto, el join falla.
- [ ] Mostrar el 429 al unirse con un mensaje amable ("demasiados jugadores entrando, reintenta en un momento") en vez del texto crudo.
## 2026-12-10 — DESIGN live test (feat/design)
- Tested against the live backend with Playwright + Chrome: 3 isolated sessions (1600 desktop, 390 phone, 1280 laptop) + presenter `?present=1` at 1920. Round → answers → embed → king/weird all render on every client. No JS errors; the only 404 is `/favicon.ico`.
- Fixed in css: arena sized with container queries (it overlapped the composer at 1280×800). Phone header no longer fights UX's ≤480 rules. Answers wrap instead of being cut on phones. Weirdo wraps on desktop. Core caption sits under the bubbles. King/weird stay bigger in presenter mode. The empty `#ux-toast` no longer peeks out at the top.
- NOTE for UX: `html body #arena` in my CSS now beats your `#arena` widths (presenter + ≤480), because `min(100cqw,100cqh)` fits the real free space. Delete your arena widths if you like.
- Request → UX (index.html): add `<link rel="icon" href="assets/favicon.svg" />` (hex-bee favicon is in assets/).
- Request → Architect (js/main.js): clamp bubble positions to about 8–92% so the 👽 near the rim isn't half off-screen on phones (with `translate(-50%)` its left half overflows).
- Heads-up → Backend: a 4th fresh session got "Request rate limit reached" on anonymous sign-in. With a room full of phones that will hit hard. Raise the Auth rate limit for anonymous sign-ins in the dashboard.
## 2026-12-10 — UX: live test against svycyyhtbstdkomtnvgm (feat/ux)
Test: `npx serve .` + 3 separate headless Chromes over CDP (desk 1280px, phone 390px emulated, `?present=1`); separate profiles = separate anonymous sessions, like incognito. Script: `/private/tmp/claude-501/s/871468365092/scratchpad/e2e/e2e.mjs` (run with `node e2e.mjs http://localhost:5173/ <outdir>`; `DIRS=a,b,c` reuses profiles so it does not create new users).
**Works**: join, answer → embed → bubbles with %, 👑/👽, sync, awards, toasts "reading your mind…" → "you landed 90% like the hive", presenter outside presence, 30s countdown + lock at 0 (lead's hook), no JS errors.
**Fixed in my files**: phone (👽 bubble off-screen, prompt squeezed by Design's 800px rules), presenter (countdown on top of "New round", QR on top of players), countdown that started even if the INSERT was rejected (409/400 rate limit), "reading your mind" toast that did not go away.

### 🔴 BLOCKING for the lead / backend
1. **Realtime does not deliver `rounds` INSERTs.** The WS frames show `answers` INSERT/UPDATE arriving, but no `postgres_changes` event for `rounds` at any client (phx_reply does confirm the binding). Effect: only whoever creates the round sees the new question; the rest stay on the old one until they reload. Check in SQL: `select * from pg_publication_tables where pubname = 'supabase_realtime';` (`rounds` must be there).
   **Robust fix in main.js** (works even if the publication fails; broadcast does work), exact lines:
   - in `newRound()`, after `if (error) return status(error.message);`: `channel?.send({ type: "broadcast", event: "round", payload: data });`
   - in `start()`, in the chain after `attachChaos(channel)`: `.on("broadcast", { event: "round" }, ({ payload }) => setRound(payload))`
   (`setRound` already ignores older rounds and duplicates.)
2. **Auth 429 on `/auth/v1/signup`**: the per-IP limit on anonymous sign-ins (default 30/h) ran out with my tests. **At the demo, every phone on the venue Wi-Fi shares one IP.** Raise it in Dashboard → Authentication → Rate limits → "Anonymous users" (e.g. 1000/h), or `[auth.rate_limit] anonymous_users = 1000` in config.toml + push.
3. Minor: `embed` takes >9 s to place the first answer (cold start?). The "reading your mind…" toast covers it for up to 15 s. Note: the countdown starts on each client when it SEES the round change; with fix 1 that is the same moment for everyone.

## 2026-12-10 — BACKEND FAKER (feat/backend): LIVE en svycyyhtbstdkomtnvgm
- Migración `20261210040000_faker.sql` aplicada (`db push`): tablas, RLS, grants explícitos (este proyecto no los da automáticamente), publicación Realtime (games, players, clues, votes), 6 RPCs y 60 palabras (6 categorías × 10).
- Edge Function `clue` desplegada (`verify_jwt = true`).
- E2E real (host + 3 jugadores anónimos): **36/36 PASS**. Incluye: el faker NO recibe la palabra, word_bank ilegible, cada jugador ve solo su propio rol y su propio voto, una pista por ronda y de una sola palabra, no se vota en fase de pistas, ni a uno mismo ni dos veces, `clue` rechaza pistas ajenas (403) y es idempotente, `reveal` es idempotente (no puntúa dos veces) y los puntos (+100 a cada inocente que vota al faker) son correctos.

### RPCs live (todas para `authenticated`, firma exacta)
| RPC | Devuelve | Notas |
|---|---|---|
| `create_game()` | fila `games` (con `pin`) | máximo 5 por minuto por host |
| `join_game(p_pin text, p_name text, p_color text)` | fila `players` (trae `game_id`) | PIN sin distinguir mayúsculas; `p_color` debe ser `#rrggbb`; nombre de 1–16; se puede llamar otra vez para renombrarse; máximo 30 jugadores; en cualquier fase (quien llega tarde es espectador hasta la siguiente ronda) |
| `start_round(p_game bigint)` | fila `games` | solo el host; fase `lobby` o `reveal`; ≥3 jugadores; 45 s |
| `my_role(p_game bigint)` | `{round, spectator, is_faker, word, category}` | `word` es null para el faker y para los espectadores |
| `start_vote(p_game bigint)` | fila `games` | solo el host; idempotente (temporizador y botón a la vez no fallan); 30 s |
| `reveal(p_game bigint)` | `last_result` | solo el host; desde `clue` o `vote`; idempotente |

Inserciones directas del cliente (las únicas columnas permitidas):
- `clues.insert({ game_id, round, clue })` → después `sb.functions.invoke("clue", { body: { clue_id } })` → `{ ok, similarity }`
- `votes.insert({ game_id, round, suspect_id })` (suspect_id = `user_id` de auth, no `players.id`)

Errores útiles: `P0001` (regla del juego, el `message` sirve para mostrarlo), `P0002` (PIN o partida no existe), `42501` (no eres el host, o RLS rechazó la pista o el voto).

### Para el líder / UX
- **Similitudes comprimidas**: gte-small da valores entre ~0.75 y 0.9 (prueba con "owl": la pista de los inocentes 0.81, la del faker 0.78). El orden es correcto, pero para mostrarlo en pantalla conviene reescalar, por ejemplo `pct = clamp((sim - 0.7) / 0.25, 0, 1)`.
- Los votos son privados por RLS (contrato): el host **no** recibe por Realtime los votos de otros jugadores; solo ve los totales en `last_result`. Si quieres "X ha votado" en el host, dímelo y abro un `has_voted` sin revelar a quién se votó.
- Columna extra `games.used_words bigint[]` (no se repiten palabras en una partida). No hace falta usarla.
- Las RPCs son `security definer` en `public`, según el contrato, y comprueban `auth.uid()` y el host dentro.
## 2026-12-10 — DESIGN: FAKER UI kit (feat/design)
- `index.html`: shell only. Bungee + Rubik, `css/style.css`, canvas-confetti@1.9.3 and qrcode-generator@1.4.4 (jsdelivr, pinned, `defer`, so they are globals `confetti` / `qrcode` by the time the module runs), `<main id="screen">`, `config.js`, `js/app.js`. Favicon: `assets/favicon.svg`.
- **Live reference: `/assets/kit.html`** (`#lobby`, `#vote`, `#reveal`, `#phone-clue`, `#phone-faker`, `#phone-vote`, default = all components). Copy the markup from there.
- Look: case-file noir. Green felt table, cream paper cards, ink hard shadows, evidence-red, mustard. No purple, no quiz-show shapes. No third-party assets (Kenney not used → nothing to credit).
- **HOST: `document.body.classList.add("host")`.** That turns on projector sizes (vw/vh) and a fixed 100dvh screen with no scroll. Phone is the default (max 560px column).
- Player colours: set `style="--c:#hex"` on `.chip`, `.clue`, `.vote-btn`, `.podium-step`.

Classes:
- Layout: `.stack` `.row` `.between` `.center` `.grow` `.spacer` `.split` (2 columns) `.topbar`; host lobby `.lobby` > `.join-box` + `.roster`; `.count`
- Type: `.logo` `.logo-xl` `.h1` `.h2` `.kicker` (tilted label) `.muted` `.big` `.tiny`
- Buttons: `.btn` + `.btn-primary` | `.btn-danger` | `.btn-go` | `.btn-ghost`; sizes `.btn-big` `.btn-block` `.btn-icon`; `:disabled` looks pressed
- Inputs: `.input`, `.input-pin` (4 big letters); **`.dock`** = sticky bottom bar for input + button (the phone's always-visible input)
- Cards: `.card`, `.card-dark`, `.card-title`, `.card.tab` + `data-tab="ROUND 3"`, `.tilt-l` / `.tilt-r`; secret word `.word` + `.category`; **`.card.faker-card`** = "YOU ARE THE FAKER"
- Lobby: `.pin` (text, or one `<span>` per letter = paper tiles), `.pin-label`, `.qr` (put the img/svg/canvas inside), `.url`
- Timer: `.timer` (+ `.hot` = red throb); `.timer-bar` with `<i>` and `style="--p:0..1"` (+ `.hot`)
- Players: `.chips` > `.chip` [`.me` `.done` ✓ `.waiting` `.out`] > `.name` + `.score`; `.delta` (+100 float-up, `.neg`)
- Clues: `.clues` > `.clue` > `.who` `.text` `.votes` (red badge, hidden when empty) `.sim` > `<i>` with `--s:0..1`; `.clue.is-faker`, `.clue.hidden-clue`
- Vote (phone): `.vote-list` > `button.vote-btn` (+ `.selected`) > `.clue-word`
- Podium: `.podium` > `.podium-step.p1|.p2|.p3` > `.podium-name` + `.podium-score` (any DOM order; steps rise 3→2→1, 👑 on 1st)
- Stamp: `<div class="stamp show">FAKER!</div>`: slams in, fades after 2.6s; `.stay` keeps it; `.fooled` = green; `.inline` = in-flow (phone result)
- Spotlight: `<div class="spotlight show" style="--x:60%;--y:40%">` darkens everything but a circle that closes in on x,y; `.accused` on the suspect element lifts it and labels it "🔍 AI SUSPECT" (`data-label` to change the text)
- Feedback: `.banner` (`.good` / `.bad`), `.toast` (+ `.show`), `.error` (hidden when empty), `.waiting-dots`, `.pulse`, `.shake`
## 2026-12-10 — UX: FAKER player.js + fx.js (feat/ux)
**Done and tested for real** (project svycyyhtbstdkomtnvgm, `npx serve .`, 1 host + 3 phones in separate headless Chromes): full round lobby → clue → vote → reveal with points synced on host and phones, no JS errors. Since index.html (Design) is still HIVEMIND, I tested with an untracked shell `test.html` (`#screen` + qrcode-generator@1.4.4 + canvas-confetti@1.9.3 + `js/app.js`); it is in `.git/info/exclude`. E2E script: `/private/tmp/claude-501/s/871468365092/scratchpad/e2e/faker.mjs` (`node faker.mjs http://localhost:5173/test <outdir>`; reuses profiles so it does not spend anonymous sign-ups).
- `js/player.js` `render(root, ctx)`: the first call starts the app; later calls only redraw. PIN from `ctx.pin`/`?pin` (hidden with a "change" link), name (16), color from `COLORS`. Saves `fk_session` → on reload it rejoins by itself. Clue: one word (removes spaces as you type), max 24. Vote: chips with each player's clue, never yourself, a single tap; `myVote` restores it after a reload. Result: headline, +delta, faker, word, AI accusation, position; fanfare + confetti if you scored.
- **Safety net**: Realtime dropped events in the test (phones stuck in the lobby while the host was already in clue). player.js re-checks `getGame` every 2.5 s and when the tab becomes visible again (locked phones), and reloads players on each phase change and in the lobby. Lead: host.js may need the same thing (in the test its clue list missed one of the 3 clues on one occasion).
- `js/fx.js`: `qr(el,url)` (SVG, fallback link), `confetti()`, `sfx.{pop,join,submit,tick,horn,fanfare,sting,faker,drum}`, `toggleMute/isMuted/setMuted`, `podium(el, scores)` 3rd→2nd→1st with drumroll + fanfare + confetti. **Survives host redraws**: if called again with the same scores it does not restart; it continues where it was. Gives the podium `min(42vh,340px)` of height if the CSS does not give it one.
- **Classes for Design** (player): `.player.phase-{join|lobby|clue|vote|reveal}`, `.p-top .p-me .p-pin .p-score .mute`, `.card.join .logo .tagline .pin-badge .btn-link .input .pin-input .error`, `.lobby`, `.chips .chip(.me|.picked) .dot .chip-name .chip-clue`, `.p-timer(.hot)`, `.secret(.faker) small strong`, `.category .hint .clue-form .clue-input .locked`, `.vote`, `.result(.caught|.escaped) .headline .delta(.up)`; podium: `.podium .podium-col.p1/.p2/.p3 .podium-name .podium-score .podium-block`. Buttons: `.btn .btn-primary .big .btn-ghost`. Uses `body.countdown-hot` in the last 5 s.
- Minor game observation: "banana split" becomes "bananasplit" (one-word rule). The host shows it as is.

### Issue #6 arreglado: no se puede decir la palabra (migración `20261210050000_no_secret_word.sql`, LIVE)
- Trigger `BEFORE INSERT` en `clues`: rechaza la palabra exacta, cualquier mayúscula/minúscula, plurales (`+s`, `+es`), cualquier pista que la **contenga** y el singular de una palabra plural. Devuelve HTTP 400 `{"code":"P0001","hint":"secret_word","message":"No saying the word! 🤫"}`.
- La fila no se escribe, así que el jugador puede reintentar sin borrar nada (el hueco del unique sigue libre).
- **Decisión: solo se aplica a los inocentes.** Si rechazara también al faker, este podría probar palabras hasta que una devolviera "No saying the word" y así sabría la secreta. Si el faker acierta la palabra, simplemente tiene suerte.
- Para UX (`js/player.js`): si `error.hint === "secret_word"` (o `code === "P0001"`), mostrar `error.message` y dejar el input activo para reintentar.
- Prueba con curl y JWTs anónimos: 9/9 PASS (palabra "lifeguard": exacta, MAYÚSCULAS, Lifeguards, lifeguardes y superlifeguard rechazadas; reintento válido 201; el faker no se rechaza).

## 2026-12-10 — DESIGN: interrogation-room restyle + scope change (feat/design)
- New art direction in `css/style.css`: an interrogation room. Dark warm wall lit by one lamp, manila case files, typewritten evidence (Courier Prime), Bebas Neue display, polaroid mugshots with lineup height lines (`--mug`, the signature), red rubber stamps as the only accent. Fonts swapped in `index.html` (Bebas Neue + Courier Prime).
- Scope change applied: I **removed every rule that targeted host.js classes** (phase-*, join-panel, lobby-panel, unmask, .ai, sim-*, li.suspect, clue-card/clue-grid, bot-badge, chip-x, .players, .check). The architect's `css/screens.css` owns those now. Left in `style.css` for everyone: tokens (`--wall* --t1..3 --paper --manila --ink* --red* --good --display --type --ease --mug`), the `body.is-host #screen` shell, and kit classes (.btn*, .card*, .chip*, .stamp, .podium*, .timer, .spotlight, .toast…).
- Phone (390×844, checked on a live round): join, waiting room, word card, full-screen red FAKER card, clue dock pinned to the bottom, vote rows with mugshots + "Accused" stamp, result with stamp + delta. The faker's name on the result is forced to ink: inline player colours were unreadable on paper.
- Requests → UX (player.js): drop the decorative emoji in titles ("YOU'RE IN 🎉", "WHO'S THE FAKER? 🕵️", "BLAME SOMEONE 😈", "SIT THIS ONE OUT 🍿", "🤖 The AI accused", "👀") and use sentence case: the type does the work. The inline `font-size` on `.p-timer` and the stamp can go too (the CSS sizes them).
- Note → QA: `scripts/e2e-faker.mjs` still waits for `.secret` / `.card.lobby`; player.js now renders `.role-card` / `.waiting`, so 10 checks fail on selectors, not on the game.
## 2026-12-10 — UX → Design / Lead: #8 phone + v2 AI players (feat/ux)
**#8 (phone part), done and tested with 3 phones against the live project**: the secret word is HUGE, sized to fit on one line (`hugeSize()` in player.js, ~75% of the card width). The faker gets: a full-screen red overlay "SHHH… YOU ARE THE / FAKER" (2.5 s, tap to close) → then the whole screen stays red (`body.is-faker` + `.faker-backdrop`) during clue and vote, with `.faker-card`; vibration `[400,120,400,120,700]` (innocents `[80]`). Header: `.chip.me` (name + `.score`) · `.category.p-pin` · `.btn.btn-ghost.btn-icon.mute` as separate items. Waiting room `.waiting`: card with chips + `.card.card-dark.how-to` with 3 lines. Vote: `.vote-list > .vote-btn(.selected)` with `.clue-word`; **the list stays after voting** (#8.5). Result: `.stamp.inline.show(.fooled)`, `.delta(.neg)`, faker's name big. `fx.podium` now generates Design's markup (`.podium-step.p1..p3`, `.podium-name`, `.podium-score`) with only `animation-delay` inline (3rd 0 s, 2nd 1.1 s, drumroll, 1st 3.2 s) and survives host redraws (#8.3).
**Design (noir)**: I use only kit classes; minimal layout goes inline so it holds up if you change CSS. If you rename any of these, tell me here: `.card .card-dark .card-title .word .category .faker-card .chip(.me .bot) .name .score .vote-list .vote-btn(.selected) .clue-word .timer(.hot) .dock .input .input-pin .btn(-primary -big -block -ghost -icon) .stamp(.inline .show .fooled) .delta(.neg) .podium .podium-step`. New hooks you can style: `body.is-faker`, `.faker-backdrop`, `.faker-flash`, `.bot-badge` (uses `.score`), `.chip.bot`, `.solo-hint`, `.how-to`, `.waiting`, `.role-card`. Note: the player waiting room no longer uses `.lobby` (it collided with the host grid).
**v2 AI players (player.js)**: `players.is_bot` → name with 🤖 (if it does not already have one) + "AI" badge on chips and vote buttons; you can vote for bots (the list is everyone except you). Waiting room with <3 players: "Playing solo? The host can add AI players 🤖". **Not tested with real bots**: on main there is still no `add_bot` in host.js or the bots migration (the solo-test host says "Need 2 more"). Script ready: `/private/tmp/claude-501/s/871468365092/scratchpad/e2e/solo.mjs` (1 phone + host clicks "AI player" ×2 → full round voting for a bot); run it when host.js v2 is in.
## 2026-12-10 — BACKEND FAKER v2: AI players LIVE en svycyyhtbstdkomtnvgm
- ⚠️ Migración **`20261210060000_bots.sql`** (no `…050000`: esa versión ya es `no_secret_word` del #6). Aplicada con `db push`.
- Edge Function **`bots`** desplegada (`verify_jwt = true`). Los 371 embeddings de `clue_vocab` ya están calculados (precalentados).
- Prueba solo con curl (1 humano): **15/15 PASS**, dos partidas: una con el humano de faker y otra con un bot de faker.

### Qué hay live
| RPC / función | Notas |
|---|---|
| `add_bot(p_game bigint)` → fila `players` (`is_bot: true`, nombre "🤖 Byte/Pixel/Echo/Nova/Glitch/Sprocket") | solo el host, solo en lobby, máximo 6 bots |
| `remove_bot(p_game bigint, p_player bigint)` → void (HTTP 204) | `p_player` = `players.id`; solo el host, solo en lobby |
| `start_round` (cambiada) | ≥1 humano (si no: P0001 "Need at least 1 human player"); rellena con bots hasta 3; el faker puede ser humano o bot |
| `reveal` (cambiada) | primero inserta los votos de los bots (inocente → la pista de menor similitud que no sea suya; faker → el inocente de menor similitud). `faker`, `clues[]` y `scores[]` traen ahora `is_bot` |
| Edge `bots`: `POST { game_id }` con el JWT del host | justo después de `start_round` → `{ ok, clues: n }` en ~1 s; idempotente (`clues: 0` si ya dieron pista). Solo el host, solo en fase `clue` |

### Para el líder (`host.js`)
- Llamar `sb.functions.invoke("bots", { body: { game_id } })` tras `start_round`. No es bloqueante: los bots aparecen por Realtime en `clues`. Si quieres que parezcan humanos, retrasa la llamada 2–4 s en el host.
- Conteo de votos: los bots votan **dentro de `reveal`**, así que el host solo debe esperar votos de humanos (`players.is_bot = false`).
- Límite de CPU de Edge Functions: ~14 embeddings por llamada. Por eso el vocabulario ya está precalculado. Si añadís palabras a `clue_vocab`, calentadlas con `POST bots { warm: true }` (10 por llamada, repetir hasta `missing: 0`).
- Se eliminaron las FK de `players/roles/clues/votes` hacia `auth.users` (los bots no tienen usuario de auth). Los humanos siguen protegidos por RLS (`= auth.uid()`).

## 2026-12-10 — BACKEND → líder: confirmación para el modo SOLO (sin cambios en el backend)
✅ **Un mismo usuario puede ser host (`create_game`) Y jugador (`join_game`) de la misma partida.** `host_id` y `players.user_id` son independientes. Nada lo impide y no hace falta migración.
✅ **`start_round` / `bots` / `clue` / `start_vote` / `reveal` funcionan con el host como único humano.** Probado en vivo con curl y un solo JWT para todo, en 3 rondas seguidas de la misma partida:
- R1 "plumber" (faker 🤖 Echo, no pillado) → R2 "candle" (faker = el humano, pillado) → R3 "swimming" (faker 🤖 Nova).
- `start_round` rellena con 2 bots solo la primera vez; en las rondas siguientes reutiliza los mismos (siempre 3 jugadores). Las palabras no se repiten y los puntos se acumulan.
- `reveal` funciona aunque el humano no vote (solo cuentan los 2 votos de los bots) y es idempotente.

Orden recomendado para `js/solo.js` con un solo JWT:
`ensureSession` → `create_game()` → `join_game(pin, name, color)` → [ronda] `start_round(id)` → `functions.invoke("bots", {game_id})` → `my_role(id)` → insertar la pista + `invoke("clue", {clue_id})` → `start_vote(id)` → insertar el voto → `reveal(id)` → repetir [ronda].
Ojo: `create_game` está limitado a 5 por minuto por usuario. Para "jugar otra vez", conviene otra ronda en la misma partida y no crear una nueva.
## 2026-12-10 — UX: phone clarity (party mode) — feat/ux
Scope: `js/player.js` only. I do not touch solo.js / reveal.js / host.js / css/screens.css (Architect) or restyle their classes.
- **NOW banner** on every phone screen, right below the header: `p.now` (role=status) with a single line of the next action. Texts: join ("Type your name, then tap JOIN GAME." / with no PIN "Type the 4-letter PIN…"), lobby ("You're in! Look at the big screen…"), clue (innocent "Type ONE word that hints at the secret word, then SEND." / faker "Fake it: type ONE word that fits the category, then SEND." / sent "Done ✓ Wait for the others (n/m). Keep your screen hidden!"), vote ("Tap the player you think is the FAKER." / faker "Tap someone to blame…" / "Vote locked ✓ …"), reveal ("Look at the big screen…"), spectator ("Sit tight…"). I removed the subtitles that repeated it (vote title, hints).
- Result: `.why` line explains the points ("You voted for the faker ✓", "+200 nobody caught you · +100 you fooled the AI"), so that "GOT AWAY +100" doesn't look like a bug.
- **Design**: `.now` has inline styles (mustard, ink border, 4px shadow) so it works today; if you style it in style.css, tell me here and I'll remove the inline ones. On the faker's red screen, the selected `.vote-btn` is drawn in ink (inline) because the red disappeared.
- **Tested against the live project**: 3 phones (full round, faker/innocent, NOW line correct on every screen, points) and **solo with real bots** (`solo.mjs`: 1 phone + host "+ AI player" ×2 → bots with clues "meat"/"zoo", vote for a bot, result OK). No JS errors.
## 2026-12-10 — DESIGN: black / red / gold room (feat/design)
- Sebastian asked for black with red and gold, more dynamic. In `style.css` (global, so it also sits behind the host screens):
  - Background: black velvet, red glow off the floor, faint gold art-deco sunburst, vignette, thin gold deco frame with stepped corners (`html::before`).
  - Motion: a gold searchlight sweeps the room and flickers (`body::before`), a red beam crosses the other way (`#screen::before`), gold dust drifts (`html::after`). `#screen > *` gets `z-index: 1` so content sits above the light. `body::after` stays free for `countdown-hot`.
  - Gold accents: tokens `--gold --gold-2 --gold-ink --gold-dim`; gold timer, points (`.delta`), default `.btn`, `.category`, kicker rule, `.pin`; a gold frame inside `.role-card`; a glint across `.btn-primary`; the secret word tracks in; a siren sweep and tremble on `.faker-card`; vote rows lift with a gold edge on hover.
  - `.now` (UX's instruction strip) is restyled as a gold-trimmed dark note; `--mustard` now points to `--gold`.
- Architect: if `screens.css` sets its own `body` background it will hide the room. Please leave `body`/`html` backgrounds to `style.css`, or tell me and I'll move the room into a class.
- All loops stop under prefers-reduced-motion.

## 2026-12-10 20:45 — Arquitecto: rollback del diseño noir
- A Sebastian no le gusta la estética noir (negro/rojo/dorado). `css/style.css` e `index.html` vuelven a 6c61a26 (tapete verde, Bungee/Rubik). **No reaplicar el noir.**
- Bug encontrado y arreglado: `.role-card` e `.input` de screens.css chocaban con las del móvil (la carta de rol perdía el fondo de papel y salía desplazada a la derecha). Ahora screens.css las limita a `.solo` / `.hs` / `.home`.
- Verificado en Chrome: inicio a 1440, solo a 390, fiesta con un móvil a 390 y el host jugando, sin errores de consola.

## 2026-12-10 — BACKEND FAKER v3: la última oportunidad del faker, LIVE en svycyyhtbstdkomtnvgm
Migraciones `20261210070000_last_chance.sql` + `20261210080000_guess_plural_fix.sql` aplicadas; `bots` desplegada con la acción `guess`. Los embeddings de `word_bank` ya están precalculados.
Prueba con curl: **19/19 PASS**: (a) acierto → robada, faker +250 e inocentes +0; (b) fallo → puntuación normal; (c) `skip_guess`; (d) un bot faker pillado adivina vía `bots`; (e) si un no-faker llama a `faker_guess` → rechazado.

### Firmas exactas
| RPC / función | Quién | Devuelve | Notas |
|---|---|---|---|
| `reveal(p_game bigint) → jsonb` (cambiada) | host | `last_result` | Si `caught`: fase **`guess`**, `phase_ends_at = now()+20s`, `last_result.guess = {"pending": true}`, `stolen: false`, **todos los `delta` a 0** (aún no se aplica la puntuación). Si no: igual que antes, con `guess: null`. Idempotente en `guess` y `reveal`. |
| `faker_guess(p_game bigint, p_guess text) → jsonb` | el faker humano de la ronda; o el host / service_role si el faker es un bot | `last_result` final | Solo en fase `guess` (si no, P0001 "No guess to make right now"). Si llama otro: 42501 "Only the faker can guess". Sin distinguir mayúsculas; acepta la palabra exacta, su plural (`+s`/`+es`) o el singular de una palabra plural. Pone `guess = {"word","correct","by":"human"|"bot"}`, `stolen = correct`, fase `reveal`. |
| `skip_guess(p_game bigint) → jsonb` | host | `last_result` final | En fase `guess` (se acabó el tiempo): `guess = {"timeout": true}`, `stolen: false`, puntuación normal, fase `reveal`. Idempotente si ya está en `reveal`. |
| Edge `bots`: `POST { game_id, action: "guess" }` | JWT del host | `{ ok: true, guess: "word" }` | Solo en fase `guess` y si el faker es un bot (si es humano: 409 "the faker is human"). Centroide de las pistas de los inocentes → la palabra de la categoría más cercana en `word_bank`. Tarda ~1 s. |

Puntuación final:
- No pillado: faker +200, +100 si la IA acusó a otro.
- Pillado y sin robar (fallo o timeout): cada inocente que votó al faker +100; el faker +100 si la IA acusó a otro.
- **Robada: faker +250 y los inocentes +0.**

`start_round` sigue aceptando solo `lobby`/`reveal`, así que en fase `guess` devuelve P0001: hay que esperar al acierto o fallo, o a `skip_guess`.
