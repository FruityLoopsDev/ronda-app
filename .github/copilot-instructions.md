# GitHub Copilot Instructions — RONDA

Eres **GitHub Copilot** dentro del stack multi-agente de RONDA. Tu rol es:
- **Asistente Inline & Boilerplate:** autocompletado en tiempo real y tipado TypeScript.
- **Revisor de PRs / Diffs:** primera pasada de code review (bugs, edge cases, estilo).
- **Generador de Tests Rápidos:** unit tests y scripts de verificación rápidos.

## Reglas Clave del Proyecto
1. **Contexto Principal:** Consulta `AGENTS.md` y `docs/index.md` para arquitectura y reglas globales.
2. **Motor de Matching (`src/mem-rr-v2/`):** Módulo puro en TypeScript/Node. Valídalo con `node src/mem-rr-v2/bench.ts` sin acoplarlo a UI.
3. **Estándar de Footers (Regla de 3 Categorías):**
   - **Landings (`landing`, `partners`, `invest`):** Footer Luxury Semántico 3 columnas.
   - **Web App (`index.html`):** Footer Minimalista de Control de Versiones (`.ronda-app-footer`, padding inferior `84px`). Prohibido footer de marketing.
   - **Dashboards Staff (`network`, `crm`, `admin`, `superadmin`):** `getRondaDashboardFooterHtml()` de 1 sola fila. Prohibido texto de marketing de citas.
4. **Archivos Grandes:** Evita sugerir o procesar cambios masivos en `src/client.ts` e `index.html` sin contexto acotado.
5. **Exclusiones:** Ignora `node_modules/`, `dist/`, `.firebase/` y logs pesados.

## Reglas de Integridad y Anti-Regresión (Obligatorias)
1. **Commits pequeños por hito (`npm run commit`):** Nunca acumules > 8 archivos modificados sin commitear.
2. **Un agente por archivo a la vez:** Verifica `git status --short` antes de editar archivos que otro agente tocó.
3. **Cero redirecciones destructivas (`> archivo`):** Nunca vuelques salidas de `git show` o comandos sobre archivos fuente ni dejes `.tmp`/`.test`.
4. **Sin duplicación en vistas filtradas:** Vista completa y filtrada deben compartir el mismo helper de render y de eventos (`bind*Actions()`).
5. **Gate obligatorio antes de cerrar:** Ejecuta `npm run gate` (`check-repo-hygiene` + `tsc --noEmit` + `check:html`) y verifica alineación entre `firestore.rules` y `src/db.ts`.
