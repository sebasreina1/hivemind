# HIVEMIND — hackathon (tema: "algo divertido / loco", 90 min)

Memoria: `~/Documents/ChatGPT/Brain/Personal/hackathon/CONTEXT.md`. Traspasos en `NOTES.md`.

## Qué es
Juego multijugador: una pregunta absurda, todos responden; cada respuesta se convierte en embedding (gte-small en Edge Function), se calcula el centroide con `avg(vector)` en Postgres y cada respuesta se coloca en la arena según su similitud: centro = 👑 hivemind, borde = 👽 weirdo.

## Stack
- `index.html` (marcado), `css/style.css`, `js/main.js` (juego: join, rondas, respuestas, arena) y `js/chaos.js` (cursores, emojis, meld, QR): sin build; supabase-js por esm.sh; configuración en `config.js` (ignorado por git, copiar de `config.example.js`).
- `supabase/migrations/20261210000000_init.sql`: tablas `rounds` y `answers`, RLS, publicación Realtime y RPC `round_results`.
- `supabase/functions/embed/index.ts`: `{ id }` → embedding → UPDATE (Realtime avisa a todos).
- Funciones de Supabase usadas: Anonymous Auth, Realtime (Presence + Broadcast + postgres_changes), Edge Functions con `Supabase.ai`, pgvector, RLS.

## Reglas
- Nunca poner la service role key en el cliente. La anon/publishable key es pública.
- Probar con dos ventanas (una de ellas en incógnito) antes de declarar algo listo.

## Equipo (4 sesiones + líder) — propiedad de archivos
Cada sesión trabaja en su rama `feat/<rol>` y abre un PR contra `main`. CI debe pasar. El líder (sesión principal) integra y fusiona.

| Sesión | Rol | Archivos propios | No tocar |
|---|---|---|---|
| Líder | Integración, CI/CD, merges, config | `.github/`, `supabase/config.toml`, `AGENTS.md`, `README.md` | — |
| S1 | Backend Supabase | `supabase/migrations/` (archivos NUEVOS), `supabase/functions/` | frontend |
| S2 | UI y móvil | `index.html`, `css/style.css` | `js/` excepto selectores acordados |
| S3 | Caos y diversión | `js/chaos.js`, archivos nuevos en `js/` (p. ej. `js/sound.js`) | `js/main.js` salvo 1–2 líneas de enganche |
| S4 | QA + demo + pitch | `docs/`, `NOTES.md`, issues de GitHub | código (reporta bugs como issues) |

Cambios en `js/main.js`: solo el líder, o S1/S3 con un PR pequeño y avisando en `NOTES.md`.
Nunca editar una migración ya fusionada: crear una nueva con timestamp posterior.
