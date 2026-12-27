# RONDA — Manual de Operación del Equipo de Agentes IA (`AI_AGENT_PLAYBOOK.md`)

> Este manual operacionaliza el stack multi-agente definido en `AGENTS.md` usando exclusivamente herramientas, scripts y flujos realmente existentes en el repositorio de RONDA.

---

## 1. Roles y Responsabilidades Reales

| Agente / Rol | Especialidad | Responsabilidades principales | Restricciones |
|---|---|---|---|
| **Antigravity (A0 — Arquitecto y Orquestador)** | Arquitectura, auditoría, coordinación y documentación | Leer el bloque estático, definir planes y tareas en unidades pequeñas de PR, coordinar frentes `A0–A6`, auditar evidencias, actualizar documentación y revisar entregas antes de merge. | No hace commits directos a `main`, no despliega a producción ni aprueba merges sin evidencia de QA. |
| **Cline (A1, A2, A3, A4 — Ejecutor Autónomo)** | Seguridad, Backend, Frontend y QA local | Implementar cambios acotados según plantilla de tarea, corregir reglas Firestore, endpoints `functions-vercel/api/`, vistas TS/HTML y ejecutar la batería de pruebas locales de `package.json`. | No cambia arquitectura, proveedores ni esquemas críticos sin aprobación de A0/usuario. |
| **DeepSeek Harness (A5 — Algoritmista Matemático)** | Matemáticas discretas y optimización | Analizar y mejorar `src/mem-rr-v2/` (pesos, flujo min-cost, DP exacto, heurística general, mesas de 4 y grafo local) y su integración en `src/host-admin.ts`. | Toda propuesta debe validarse con `node src/mem-rr-v2/bench.ts` sin degradar cobertura ni rendimiento. |
| **Perplexity (A6 — Investigador Externo vía OmniRoute/MCP)** | Investigación técnica y regulatoria actualizada | Consultar documentación vigente de terceros (Wompi, Firebase, Vite, Vercel, Polygon, normativa colombiana Ley 1581/1480) antes de implementar integraciones externas. | Solo se invoca cuando falta evidencia externa actualizada; toda fuente debe quedar citada. |

---

## 2. Protocolo Obligatorio de Arranque (Prompt Caching)

Al iniciar cualquier sesión o tarea, todo agente debe:
1. Leer en este orden exacto:
   1. `AGENTS.md`
   2. `docs/index.md`
   3. `docs/HISTORIAL_INTERACCIONES.md`
2. Consultar `graphify-out/` (`graphify query` / `GRAPH_REPORT.md`) antes de abrir múltiples archivos fuente.
3. Respetar la prohibición de lectura completa de archivos XL (`src/client.ts`, `index.html`): usar `grep`/`rg` y lectura por rangos.
4. Verificar rama y estado de Git (`git status --short --branch`) antes de editar cualquier archivo.

---

## 3. Herramientas Realmente Disponibles en el Proyecto

| Categoría | Herramienta / Comando | Disponibilidad verificada |
|---|---|---|
| **Control de versiones / PRs** | `git`, `gh` CLI | Disponible localmente |
| **Typecheck** | `npx tsc --noEmit` | Disponible (`typescript` 7.0.2) |
| **Build producción** | `npm run build` / `npx vite build` | Disponible (`vite` 8.2.2) |
| **Integridad HTML/assets** | `npm run check:html` (`scripts/check-html-integrity.cjs`) | Disponible |
| **Pruebas KYC (unit + contrato)** | `npm test` (`test:face` + `test:kyc-review`) | Disponible |
| **Pruebas KYC en Emulador** | `npm run test:kyc-emulator` (requiere `firebase emulators`) | Script disponible; `firebase` CLI `15.38.1` instalada |
| **Pruebas B2B y CRM** | `npm run test:b2b`, `node test/test-crm-commission.cjs`, `node test/test-night-menu-approval.cjs` | Disponibles |
| **Benchmark algoritmo** | `node src/mem-rr-v2/bench.ts` | Disponible (Node puro) |
| **Grafo de conocimiento** | `graphify update .` | Configurado en `.agents/rules/graphify.md` |
| **MCP externo** | OmniRoute (`http://localhost:20128/api/mcp/stream`) | Configurado a nivel usuario (sujeto a servicio local activo) |
| **E2E Navegador (Playwright)** | — | **NO configurado en `package.json`** (pendiente Issue #8) |

---

## 4. Ciclo de Vida de una Tarea (Asignación → Ejecución → Revisión → Entrega)

### Fase 1: Asignación (A0 — Antigravity)
1. Crear o actualizar la especificación usando `docs/agent-task-template.md`.
2. Definir alcance acotado (1 tarea = 1 PR independiente), archivos exactos permitidos, dependencias y criterios de aceptación medibles.
3. Si la tarea involucra APIs externas o normativa, solicitar primero un brief con fuentes a **Perplexity (A6)**.

### Fase 2: Ejecución (Cline / DeepSeek Harness)
1. Crear rama dedicada desde `main` limpio (`fix/...`, `feat/...`, `security/...`, `chore/...`). **Prohibido trabajar o commitear directamente en `main`.**
2. Implementar únicamente lo especificado en la plantilla sin tocar archivos fuera de alcance.
3. Ejecutar todos los comandos de verificación aplicables (ver Sección 5).
4. Actualizar el grafo AST con `graphify update .` si se modificaron archivos de código.

### Fase 3: Revisión Independiente (A0 + QA/Seguridad)
1. Verificar `git diff` completo contra los criterios de aceptación.
2. Confirmar que **no hay pruebas declaradas PASS sin salida real** y que ningún hallazgo de seguridad fue introducido (revisión obligatoria de `firestore.rules`, `firebase.json` y `functions-vercel/api/` en cambios sensibles).
3. Confirmar cumplimiento del estándar de footers (`.agents/rules/ronda-footer-standard.md`) cuando se toquen páginas HTML.

### Fase 4: Entrega y Cierre
1. Presentar PR con descripción basada en evidencias (archivos tocados, comandos exactos, código de salida y riesgos residuales).
2. Registrar el hito en `docs/HISTORIAL_INTERACCIONES.md` únicamente cuando el cambio esté verificado.
3. Esperar aprobación explícita del usuario para merge o despliegue a producción.

---

## 5. Puertas de Calidad (Quality Gates) Obligatorias

Antes de declarar cualquier tarea lista para PR, debe reportarse el resultado real de:

| Cambio realizado | Comandos mínimos obligatorios |
|---|---|
| **Cualquier cambio TypeScript / UI** | `npx tsc --noEmit`, `npx vite build`, `npm run check:html` |
| **Cambios en Auth / KYC / `firestore.rules`** | `npm test` (`test:face` + `test:kyc-review`) y `npm run test:kyc-emulator` (con emulador activo) |
| **Cambios en CRM / B2B / Tesorería** | `npm run test:b2b`, `node test/test-crm-commission.cjs` |
| **Cambios en Carta de Cortesía** | `node test/test-night-menu-approval.cjs` |
| **Cambios en `src/mem-rr-v2/` o rotación** | `node src/mem-rr-v2/bench.ts` |
| **Cambios en `functions-vercel/api/`** | Pruebas unitarias/contrato del endpoint modificado (o declarar explícitamente ausencia de suite y añadirla antes de producción) |

---

## 6. Reglas de Seguridad Innegociables

1. **Cero secretos en el repo:** Nunca escribir llaves privadas, tokens de Wompi, service accounts ni PINs hardcodeados en código o documentación.
2. **Cero acciones destructivas o en producción:** No ejecutar cobros reales, no modificar datos reales de usuarios, no hacer push/merge a `main` ni desplegar a Firebase/Vercel sin aprobación explícita.
3. **Honestidad verificable:** Si una prueba no pudo ejecutarse o un dato no se puede reconstruir, reportarlo explícitamente como **NO EJECUTADO** o **SIN EVIDENCIA**.
