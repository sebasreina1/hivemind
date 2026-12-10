# FAKER (antes HIVEMIND): hackathon con el tema "algo divertido / loco"

**PIVOTE 18:15: el contrato vigente es `docs/FAKER.md`. Lo de HIVEMIND de abajo es histórico.**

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

## Equipo — propiedad de archivos
Regla del hackathon: **el código se actualiza con regularidad**. Cada agente hace commit en su rama como mínimo cada 10 minutos o tras cada cambio que funcione (mensajes del tipo `feat(design): …`). El líder fusiona en `main` con frecuencia y hace push.

Cada agente trabaja en su propio worktree (nunca en `~/Code/projects/hackathon`, que es el del líder):

| Agente | Rol | Worktree / rama | Archivos propios |
|---|---|---|---|
| Líder (sesión principal) | Arquitectura, integración, CI/CD | `~/Code/projects/hackathon` · `main` | `js/api.js`, `js/app.js`, `js/host.js`, `docs/FAKER.md`, `AGENTS.md`, `README.md`, `.github/` |
| Diseño | Kit de UI de juego, pantallas del proyector y del móvil | `hackathon-wt/design` · `feat/design` | `index.html`, `css/style.css`, `assets/` |
| UX | Pantallas del jugador y efectos | `hackathon-wt/ux` · `feat/ux` | `js/player.js`, `js/fx.js` |
| Conexiones y seguridad | Esquema, RPCs, RLS y Edge Function `clue` | `hackathon-wt/backend` · `feat/backend` | `supabase/**`, `docs/SECURITY.md` |
| QA y pitch | Pruebas, issues, pitch y demo | `hackathon-wt/qa` · `feat/qa` | `docs/TEST.md`, `docs/PITCH.md`, `docs/DEMO.md`, `scripts/` |

- Para cambiar un archivo ajeno, se deja una petición en `NOTES.md` (sección del dueño); no se edita directamente. Los cambios en `js/main.js` los pide al líder quien los necesite.
- Antes de cada commit: `for f in js/*.js; do node --check --input-type=module < "$f"; done`.
- Nunca editar una migración ya fusionada: crear una nueva con timestamp posterior.
- Para traer lo último de main: `git merge main` en tu worktree (sin rebase ni force-push).
