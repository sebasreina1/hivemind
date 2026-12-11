# FAKER (antes HIVEMIND): hackathon con el tema "algo divertido / loco"

**PIVOTE 18:15: el contrato vigente es `docs/FAKER.md`. Lo de HIVEMIND de abajo es histórico.**

Memoria: `~/Documents/ChatGPT/Brain/Personal/hackathon/CONTEXT.md`. Traspasos en `NOTES.md`.

## Qué es
Juego de deducción social. Todos reciben la misma palabra secreta menos el faker, que solo conoce la categoría. Cada jugador da una pista de una palabra y luego se vota. Un detective IA (embeddings gte-small) acusa a la pista más lejana de la palabra. Hay modo solo (1 dispositivo contra bots IA) y modo fiesta (`?host` en pantalla grande, móviles por QR/PIN; el host puede jugar). Contrato: `docs/FAKER.md`. Visión general: `README.md`.

## Stack
- Sin build: `index.html`, `css/style.css` (kit), `css/screens.css` (inicio, solo, host, revelación), `js/{api,app,solo,host,player,reveal,fx}.js`; supabase-js por jsDelivr; `config.js` ignorado por git.
- Supabase: migraciones en `supabase/migrations/` (las de `rounds`/`answers`/`embed` son legado de HIVEMIND), Edge Functions `clue` y `bots`, RLS en todas las tablas.
- CI/CD: `.github/workflows/pipeline.yml` (checks, despliegue de Supabase, Pages con cache-busting `?v=<sha>`).

## Reglas
- Nunca poner la service role key en el cliente. La anon/publishable key es pública.
- Probar con dos ventanas (una de ellas en incógnito) antes de declarar algo listo.
- Un cambio de backend que añade fases, cambia lo que devuelve un RPC o cambia la puntuación NO se aplica en producción hasta que host.js, solo.js y player.js lo soporten (lección del 2026-12-10: la fase `guess` se desplegó antes que los clientes y las partidas se quedaron colgadas). Si no puede esperar, debe ser compatible con los clientes actuales.
- Verificar con capturas a 1280×720 (portátil), 1440×900 y 390×844 (móvil), no solo a pantalla grande.

## Equipo — propiedad de archivos
Regla del hackathon: **el código se actualiza con regularidad**. Cada agente hace commit en su rama como mínimo cada 10 minutos o tras cada cambio que funcione (mensajes del tipo `feat(design): …`). El líder fusiona en `main` con frecuencia y hace push.

Cada agente trabaja en su propio worktree (nunca en `~/Code/projects/hackathon`, que es el del líder):

| Agente | Rol | Worktree / rama | Archivos propios |
|---|---|---|---|
| Líder (sesión principal) | Arquitectura, integración, CI/CD | `~/Code/projects/hackathon` · `main` | `js/api.js`, `js/app.js`, `js/host.js`, `js/solo.js`, `js/reveal.js`, `css/screens.css`, `docs/FAKER.md`, `AGENTS.md`, `README.md`, `.github/` |
| Diseño | Kit de UI de juego, pantallas del proyector y del móvil | `hackathon-wt/design` · `feat/design` | `index.html`, `css/style.css`, `assets/` |
| UX | Pantallas del jugador y efectos | `hackathon-wt/ux` · `feat/ux` | `js/player.js`, `js/fx.js` |
| Conexiones y seguridad | Esquema, RPCs, RLS y Edge Function `clue` | `hackathon-wt/backend` · `feat/backend` | `supabase/**`, `docs/SECURITY.md` |
| QA y pitch | Pruebas, issues, pitch y demo | `hackathon-wt/qa` · `feat/qa` | `docs/TEST.md`, `docs/PITCH.md`, `docs/DEMO.md`, `scripts/` |

- Para cambiar un archivo ajeno, se deja una petición en `NOTES.md` (sección del dueño); no se edita directamente. Los cambios en archivos del líder se piden en `NOTES.md`.
- Antes de cada commit: `for f in js/*.js; do node --check --input-type=module < "$f"; done`.
- Nunca editar una migración ya fusionada: crear una nueva con timestamp posterior.
- Para traer lo último de main: `git merge main` en tu worktree (sin rebase ni force-push).
