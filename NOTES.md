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

## 2026-12-10 — DESIGN (feat/design)
- Done tasks 1–3 in `css/style.css` only. All existing classes and ids are kept.
- Arena: honeycomb texture, honey rings, a glowing core that pulses, and a "👽 WEIRDO ZONE" rim label. `.king` = molten honey bubble, bigger, crown glow pulse. `.weird` = toxic green, dashed, jitter + glow. `.pending` = dotted + wobble. Every bubble pops in.
- Join screen: Bungee display font (`@import` in the CSS), 3D honey title, drifting comb, a bee that flies around the form (CSS `offset-path`).
- `body.meld`: shake + arena glow + a big "HIVEMIND!" stamp (`body::after`). `body.countdown-hot`: red pulsing vignette (`#app::after`), throbbing prompt, red Buzz button. UX: just toggle the class.
- Phone: composer is sticky at the bottom (16px input, so iOS doesn't zoom), smaller bubbles. Projector ≥1600px: wider sidebar. Respects prefers-reduced-motion.
- Checked with headless Chrome screenshots of a static mock (desktop 1600, join 1280, narrow ~500). Not yet checked with real data in two windows.
- Requests → UX (index.html): the inline `style="color:var(--hot)"` on `#join-status` and `style="color:var(--mute)"` in `#awards` can move to CSS if you want; not blocking.
