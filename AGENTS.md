# HIVEMIND — hackathon (tema: "algo divertido / loco", 90 min)

Memoria: `~/Documents/ChatGPT/Brain/Personal/hackathon/CONTEXT.md`. Traspasos en `NOTES.md`.

## Qué es
Juego multijugador: una pregunta absurda, todos responden; cada respuesta se convierte en embedding (gte-small en Edge Function), se calcula el centroide con `avg(vector)` en Postgres y cada respuesta se coloca en la arena según su similitud: centro = 👑 hivemind, borde = 👽 weirdo.

## Stack
- `index.html`: sin build; supabase-js por esm.sh; configuración en `config.js` (ignorado por git, copiar de `config.example.js`).
- `supabase/schema.sql`: tablas `rounds` y `answers`, RLS, publicación Realtime y RPC `round_results`.
- `supabase/functions/embed/index.ts`: `{ id }` → embedding → UPDATE (Realtime avisa a todos).
- Funciones de Supabase usadas: Anonymous Auth, Realtime (Presence + Broadcast + postgres_changes), Edge Functions con `Supabase.ai`, pgvector, RLS.

## Reglas
- Nunca poner la service role key en el cliente. La anon/publishable key es pública.
- Probar con dos ventanas (una de ellas en incógnito) antes de declarar algo listo.
