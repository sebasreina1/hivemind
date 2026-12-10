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

## Equipo — propiedad de archivos
Regla del hackathon: **el código se actualiza con regularidad**. Cada agente hace commit en su rama como mínimo cada 10 minutos o tras cada cambio que funcione (mensajes del tipo `feat(design): …`). El líder fusiona en `main` con frecuencia y hace push.

Cada agente trabaja en su propio worktree (nunca en `~/Code/projects/hackathon`, que es el del líder):

| Agente | Rol | Worktree / rama | Archivos propios |
|---|---|---|---|
| Líder (sesión principal) | Jefe de arquitectura: mantener todo funcionando, integrar, CI/CD | `~/Code/projects/hackathon` · `main` | `js/main.js`, `AGENTS.md`, `README.md`, `.github/`, `supabase/config.toml` |
| Diseño | Identidad visual, arena, animaciones CSS | `~/Code/projects/hackathon-wt/design` · `feat/design` | `css/style.css`, `assets/` |
| QA y pitch | Pruebas reales, issues de bugs, guion y checklist de la demo | `~/Code/projects/hackathon-wt/qa` · `feat/qa` | `docs/TEST.md`, `docs/PITCH.md`, `docs/DEMO.md`, `scripts/` |
| UX | Flujos, móvil, modo presentador, feedback, sonido, cuenta atrás | `~/Code/projects/hackathon-wt/ux` · `feat/ux` | `index.html`, `js/chaos.js`, nuevos `js/ux*.js` |
| Conexiones y seguridad | Supabase, RLS, Edge Function, Realtime, secretos, despliegue | `~/Code/projects/hackathon-wt/backend` · `feat/backend` | `supabase/migrations/` (solo archivos NUEVOS), `supabase/functions/`, `config.example.js`, `docs/SECURITY.md` |

- Para cambiar un archivo ajeno, se deja una petición en `NOTES.md` (sección del dueño); no se edita directamente. Los cambios en `js/main.js` los pide al líder quien los necesite.
- Antes de cada commit: `for f in js/*.js; do node --check --input-type=module < "$f"; done`.
- Nunca editar una migración ya fusionada: crear una nueva con timestamp posterior.
- Para traer lo último de main: `git merge main` en tu worktree (sin rebase ni force-push).
