# Plantilla Estándar de Tarea para Agentes IA — RONDA

> Copiar esta plantilla para cada unidad de trabajo (1 tarea = 1 rama dedicada = 1 PR independiente). No iniciar implementación si faltan el objetivo, el alcance o los criterios de aceptación verificables.

---

## Metadatos de la Tarea

- **ID de tarea:** `S<sprint>-<número>` (ej. `S1-01`)
- **Título:** `<verbo imperativo + alcance concreto>`
- **Frente:** `A0 (Arquitectura)` | `A1 (Seguridad)` | `A2 (Backend)` | `A3 (Frontend)` | `A4 (QA)` | `A5 (Algoritmo)` | `A6 (Producto/Ops)`
- **Responsable asignado:** `Antigravity` | `Cline` | `DeepSeek Harness` | `Perplexity`
- **Revisor independiente:** `A0 (Antigravity)` + `<A1 Seguridad / A4 QA si aplica>`
- **Prioridad:** `P0 (Bloqueante)` | `P1 (Alta)` | `P2 (Media)` | `P3 (Baja)`
- **Rama sugerida:** `<tipo>/<slug-corto>` (ej. `fix/superadmin-syntax-build`)
- **Issue / PR relacionado:** `#<número>` (o `N/A`)
- **Dependencias previas:** `<IDs de tareas o PRs requeridos antes de iniciar>`

---

## 1. Problema que Resuelve

> Describe el defecto, riesgo o brecha actual con evidencia concreta (archivo:línea, comando que falla o issue).

- **Evidencia actual:** `<ruta/archivo.ts:línea o salida de comando>`
- **Impacto:** `<qué falla o qué riesgo genera hoy>`

---

## 2. Objetivo

> Una o dos oraciones que definan el resultado esperado al cerrar el PR.

---

## 3. Alcance Permitido

### Archivos / Módulos incluidos
- `<ruta/archivo-1>`
- `<ruta/archivo-2>`

### Fuera de alcance (NO tocar)
- `<archivos, módulos o refactors excluidos para mantener el PR pequeño>`

---

## 4. Restricciones y Guardarraíles

- [ ] No hacer commits directos en `main`, no hacer merge ni desplegar a producción.
- [ ] No modificar datos reales de usuarios ni ejecutar transacciones reales.
- [ ] No exponer secretos, credenciales ni PINs hardcodeados.
- [ ] No leer completos los archivos XL (`src/client.ts`, `index.html`); usar `grep` y lectura por rangos.
- [ ] No cambiar stack, proveedores ni arquitectura sin aprobación explícita.
- [ ] No marcar pruebas como `PASS` sin salida real de ejecución.

---

## 5. Criterios de Aceptación Verificables

> Cada criterio debe poder comprobarse objetivamente con un comando, una prueba o una inspección puntual de código/UI.

- [ ] **CA-1:** `<condición verificable concreta>`
- [ ] **CA-2:** `<condición verificable concreta>`
- [ ] **CA-3:** `<condición verificable concreta>`

---

## 6. Pruebas y Verificaciones Requeridas

| Verificación | Comando exacto | Obligatoria |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Sí / No |
| Build Vite | `npx vite build` | Sí / No |
| Integridad HTML | `npm run check:html` | Sí / No |
| Pruebas KYC | `npm test` | Sí / No |
| Pruebas B2B | `npm run test:b2b` | Sí / No |
| Benchmark algoritmo | `node src/mem-rr-v2/bench.ts` | Sí / No |
| Prueba específica nueva | `<comando>` | Sí / No |

---

## 7. Riesgo de Implementación y Plan de Rollback

- **Nivel de riesgo:** `Bajo` | `Medio` | `Alto`
- **Riesgos identificados:** `<posibles regresiones o efectos colaterales>`
- **Rollback:** `git revert <commit>` (o pasos específicos si afecta reglas/configuración)

---

## 8. Registro de Evidencias de Entrega (Completar al finalizar)

> Esta sección es obligatoria antes de solicitar revisión. Si una prueba no pudo ejecutarse, marcarla como `NO EJECUTADO` y explicar el motivo.

- **Commit SHA en rama:** `<sha>`
- **Archivos modificados (`git diff --stat`):**
  - `<lista>`
- **Comandos ejecutados y resultados reales:**

| Comando | Código de salida | Resumen de salida |
|---|---|---|
| `<comando>` | `0` / `1` | `<resumen literal>` |

- **Bloqueos o deuda residual:** `<ninguno o detalle concreto>`
- **Veredicto del revisor independiente:** `APROBADO` | `CAMBIOS REQUERIDOS` | `BLOQUEADO`
