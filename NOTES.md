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
