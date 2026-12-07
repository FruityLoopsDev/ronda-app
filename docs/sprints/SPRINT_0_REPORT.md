# Informe Verificable — Sprint 0 (`SPRINT_0_REPORT.md`)

**Fecha de verificación:** 2026-12-06  
**Rama de trabajo:** `main` (`main...origin/main`)  
**Último commit en HEAD:** `66f6ed0` — `feat(legal,ops): harden Ley 1581 consent/deletion, legal pack, and NightMenu approval` (2026-12-06)  
**Estado de despliegue / producción:** Sin cambios en producción, sin merge y sin deploy.

---

## 1. Estado Actual del Repositorio y Rama de Trabajo

- **Rama activa:** `main` (sincronizada con `origin/main` en `66f6ed0`).
- **Cambios en el árbol de trabajo:** 14 archivos **staged** en el índice (`git diff --cached --stat`: `3916 insertions(+), 2077 deletions(-)`), 0 cambios sin stage.
  - **Nuevos (`A`):**
    - `IMPLEMENTATION_SUMMARY.md` (57 líneas)
    - `ruta.txt` (0 bytes, vacío)
  - **Modificados (`M`):**
    - `docs/HISTORIAL_INTERACCIONES.md` (+32 líneas)
    - `firestore.rules` (+2 / -1 líneas)
    - `graphify-out/cache/stat-index.json`, `graphify-out/graph.json`, `graphify-out/manifest.json`
    - `landing.html` (-20 líneas netas)
    - `src/auth.ts` (-4 líneas netas)
    - `src/db.ts` (+300 líneas)
    - `src/dialog.ts` (+113 líneas)
    - `src/host-admin.ts` (+199 / -... líneas)
    - `src/superadmin.ts` (+222 / -... líneas)
    - `src/version.ts` (+5 / -5 líneas)

> **Observación de higiene Git:** El índice staged mezcla dos frentes distintos: (1) cambios B2C y Club Fundador 100 (`IMPLEMENTATION_SUMMARY.md`, `landing.html`, `src/auth.ts`, `assignFounderNumber` en `src/db.ts`) y (2) cambios de cancelación/eliminación de eventos y auditoría de paneles (`src/dialog.ts`, `src/host-admin.ts`, `src/superadmin.ts`, `firestore.rules`, `docs/HISTORIAL_INTERACCIONES.md`, `src/version.ts`), además de un archivo residual vacío `ruta.txt`.

---

## 2. Trazabilidad de Actividades `A0–A6`

En el repositorio (incluyendo `docs/`, `scripts/`, `test/` y `.agents/`) **no existe** ningún documento o registro que defina qué actividad corresponde a cada código `A0`, `A1`, `A2`, `A3`, `A4`, `A5` y `A6`, ni existe un directorio previo `docs/sprints/`. Por lo tanto, el mapeo nominal por código se reporta como **«sin evidencia»** para no inventar definiciones.

| Código | Definición en repo | Estado | Evidencia reconstructible |
|---|---|---|---|
| **A0** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A0`. |
| **A1** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A1`. |
| **A2** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A2`. |
| **A3** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A3`. |
| **A4** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A4`. |
| **A5** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A5`. |
| **A6** | Sin evidencia | **Sin evidencia** | No hay registro en el repo de la definición de `A6`. |

A continuación se documentan **todas las acciones y resultados efectivamente verificables** en el repositorio (lo registrado en `IMPLEMENTATION_SUMMARY.md` y lo observado en `git diff --cached`).

---

## 3. Acciones Realizadas y Resultados Verificables por Frente

### 3.1. Landing B2C (`landing.html`) — **Parcial**
- **Archivos modificados:** `landing.html` (staged).
- **Cambios verificados en `git diff --cached -- landing.html`:**
  - Eliminado el banner rotativo B2B (`hero-rotator-wrapper`: *"Solteros Alto Valor / Club Fundador 100"*).
  - Simplificado el subtítulo `.hero-sub`: se reemplazó `"solteros profesionales verificados con LinkedIn"` por `"personas reales verificadas"`.
  - Eliminado el contador visual de visitas (`142 personas viendo esto`, `#visit-count`).
- **Pendiente / inconsistencia detectada:**
  - En los badges del hero de `landing.html` (línea 1422 tras el diff) aún permanece `<span>💼 Solteros Profesionales Verificados (LinkedIn)</span>`, lo que contradice parcialmente la remoción de obligatoriedad de LinkedIn en el copy.
  - No hay evidencia de pruebas responsive móvil/desktop ni de validación visual en navegador.

### 3.2. Club Fundador 100 y Auth (`src/auth.ts`, `src/db.ts`) — **Parcial**
- **Archivos modificados:** `src/auth.ts`, `src/db.ts` (staged).
- **Cambios verificados:**
  - En `src/auth.ts`: eliminada la asignación client-side de `isFoundingMember` y `founderNumber` basada en `DB.countUsers()`. Se dejó comentario indicando delegación a transacción en servidor.
  - En `src/db.ts`: agregados `executeTransaction()` y `assignFounderNumber(uid, eventId)` usando transacción de Firestore y colección `founderNumbers`.
- **Pendientes declarados en `IMPLEMENTATION_SUMMARY.md` (marcados `⏳`):**
  - Validaciones exactas de formulario (nombre, correo, teléfono requeridos; LinkedIn opcional).
  - Confirmación tras guardado en Firestore.
  - Manejo de errores (red, validación, persistencia).
  - Prevención de registros duplicados.
- **Hallazgos críticos en `assignFounderNumber` (`src/db.ts`):**
  - La función vive en el cliente (`src/db.ts`), no en un endpoint/función serverless.
  - No se agregaron reglas en `firestore.rules` para la colección `founderNumbers`.
  - La lógica interna consulta `users` con `where('activeReservation.eventId', '==', eventId)` y evalúa `reservation.status === 'checked_in'` sobre el documento `User` raíz en lugar de `activeReservation.status`.

### 3.3. Paneles Operativos y Cancelación/Borrado de Eventos (`src/dialog.ts`, `src/host-admin.ts`, `src/superadmin.ts`, `firestore.rules`, `src/db.ts`) — **Parcial / Con bloqueo de compilación**
- **Archivos modificados:** `src/dialog.ts`, `src/host-admin.ts`, `src/superadmin.ts`, `src/db.ts`, `firestore.rules`, `docs/HISTORIAL_INTERACCIONES.md`, `src/version.ts` (staged).
- **Cambios verificados:**
  - `src/dialog.ts`: añadida función `promptCancelEventReason()` con motivos predefinidos y opción libre (5–240 caracteres).
  - `src/db.ts`: añadidos campos de cancelación en `RondaEvent` y métodos `cancelEvent` / `deleteEvents`.
  - `src/host-admin.ts`: añadida selección múltiple, cancelación en lote y eliminación permanente de noches.
  - `firestore.rules`: ampliada regla de `likes` para `isSuperAdmin()` y permitido `create` en `audit_logs` para `isAdmin()` cuando `action == 'event_cancelled'`.
  - `src/superadmin.ts`: integración de cancelación y eliminación múltiple de eventos, **pero quedó un fragmento sintáctico huérfano en las líneas 616–629** (justo después de `buildEventsListHtml`), rompiendo el parser de TypeScript y Vite.

### 3.4. Calidad, Compilación y Pruebas — **Ejecutado parcialmente en esta auditoría (con fallos)**

> Nota: `IMPLEMENTATION_SUMMARY.md` marcaba toda la sección E (`Quality & tests`) como pendiente. `docs/HISTORIAL_INTERACCIONES.md` afirmaba `tsc --noEmit: 0 errores` y `npm run build` limpio, pero **la verificación real sobre el estado actual del índice falla**.

| Comando ejecutado | Resultado real observado | Alcance / Evidencia |
|---|---|---|
| `npx tsc --noEmit` | **FALLÓ (exit 1)** | `src/superadmin.ts(616,133): error TS1442: Expected '=' for property initializer` y errores en cascada hasta la línea 1776 por bloque huérfano en líneas 616–629. |
| `npx vite build` | **FALLÓ (exit 1, 2.68s)** | `[builtin:vite-transform] Expected ';' but found ','` en `src/superadmin.ts:616:133`. |
| `npm run check:html` | **PASÓ (exit 0)** | `11 páginas, 26 assets locales` verificados (`admin.html`, `crm.html`, `index.html`, `invest.html`, `landing.html`, `network.html`, `partners.html`, `ronda-artifact.html`, `superadmin.html`, `whatsapp-qr.html`, `test\face-verify.html`). |
| `npm test` (`test:face` + `test:kyc-review`) | **PASÓ (exit 0)** | `test:face`: 15/15 pruebas unitarias pasadas. `test:kyc-review`: 32/32 aserciones de contrato KYC pasadas. |
| `node src/mem-rr-v2/bench.ts` | **PASÓ (exit 0)** | `✅ BENCH OK — todas las aserciones pasaron` (bipartito 1.0 ms, general 10.0 ms, M4 mesas de 4 y grafo local). |
| `npm run test:b2b` / `npm run test:kyc-emulator` / E2E UI | **No ejecutado / Sin evidencia** | No hay evidencia de ejecución para el formulario B2C, `assignFounderNumber`, ni flujos de cancelación/eliminación en emulador o navegador. |

---

## 4. Bloqueos, Riesgos y Decisiones Pendientes

### Bloqueos
1. **Build y TypeScript rotos en `src/superadmin.ts` (líneas 616–629):** Impide compilar (`vite build`) y validar tipos (`tsc --noEmit`). Debe limpiarse antes de cualquier commit, merge o siguiente sprint.
2. **Ausencia de definición de `A0–A6` en el repo:** Sin el checklist original de Sprint 0, no es posible cerrar nominalmente cada ítem `A0–A6` con certeza más allá del código staged.

### Riesgos
1. **Reglas de Firestore y arquitectura de `assignFounderNumber`:** La colección `founderNumbers` no tiene reglas declaradas en `firestore.rules`, y la transacción corre desde `src/db.ts` (cliente) con una lectura potencialmente errónea de `reservation.status` en documentos de `users`.
2. **Mezcla de cambios en el staging de `main`:** El índice mezcla trabajo B2C/Club Fundador, refactor de paneles/cancelación de eventos y un archivo vacío `ruta.txt`.
3. **Flujo de registro/waitlist B2C incompleto:** Faltan validaciones de formulario, confirmación post-Firestore, manejo de errores y prevención de duplicados (`IMPLEMENTATION_SUMMARY.md`, sección B).
4. **Inconsistencia menor de copy en `landing.html`:** Permanece el badge `"💼 Solteros Profesionales Verificados (LinkedIn)"` pese al ajuste del subtítulo del hero.

### Decisiones Pendientes
1. Confirmar la definición exacta de `A0–A6` para cerrar la trazabilidad del Sprint 0.
2. Definir si `assignFounderNumber` se moverá a una función serverless (Vercel API) o si se blindará `founderNumbers` en `firestore.rules` (y corregir la lectura de `activeReservation.status`).
3. Definir el trigger oficial de asignación del Club Fundador 100 (check-in vs cierre de evento) y su comportamiento en `DEMO_MODE`.
4. Definir las validaciones exactas del formulario B2C y el diseño UI de la insignia Club Fundador 100.
5. Decidir si los cambios actualmente staged en `main` se separan en commits/ramas por alcance (B2C vs paneles operativos) tras reparar `src/superadmin.ts` y eliminar `ruta.txt`.
