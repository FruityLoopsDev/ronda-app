# CLINE LOOP — Módulo de Verificación Manual de Pagos Nequi vs. Comprobante (`/superadmin` y `/admin`)

> **Protocolo obligatorio de arranque (Prompt Caching):**
> 1. Lee en este orden exacto: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`.
> 2. **PROHIBIDO** leer completos `src/client.ts` o `index.html` (usa `rg -n` y rangos).
> 3. **NO** hagas `git push`, no despliegues a producción y no debilites `firestore.rules`. Trabaja contra el emulador local (`127.0.0.1:8081/9099/5002`).

---

## 1. Diagnóstico Actual

- `DB.submitNequiPaymentReview()` (`src/db.ts:784`) ya crea documentos en `paymentReviews/{reviewId}` con `proofImage` (JPEG base64), `reference`, `amountCop`, `venueName`, `eventId`, `userName`, `userEmail`, `userPhone`, `status: 'pending'`.
- `DB.resolveNequiPaymentReview(reviewId, decision, reviewerUid, notes)` (`src/db.ts:833`) ya resuelve de forma atómica (`writeBatch`) actualizando `paymentReviews/{reviewId}` y `users/{uid}` (`hasTicket: true` si aprueba, o `paymentStatus: 'rejected'` si rechaza).
- `firestore.rules` ya autoriza lectura y actualización de `paymentReviews/{reviewId}` a `isSuperAdmin()` e `isAdmin()`.
- **Brecha:** No existe método de listado/suscripción en `src/db.ts` ni interfaz en `/superadmin` (`superadmin.html` + `src/superadmin.ts`) ni en `/admin` (`src/host-admin.ts`) para visualizar el comprobante adjunto (`proofImage`), compararlo contra la referencia/monto Nequi y aprobar o rechazar el pago.

---

## 2. LOOP DE EJECUCIÓN AUTÓNOMA (Máx. 5 iteraciones)

```text
PARA cada iteración i = 1..5:
  1. Verificar emulador: `node scripts/firebase-emulator.cjs status`
  2. Ejecutar la siguiente TAREA PENDIENTE (T0 → T4) sin marcar.
  3. Validar tras cada cambio:
     - `npx tsc --noEmit`
     - `npm run check:html`
  4. Al completar T0..T3:
     - `npx vite build`
     - `node test/test-nequi-admin-emulator.mjs` (prueba de conciliación en emulador)
  5. Si T0..T4 están en [x] y todas las validaciones retornan EXIT 0 → SALIR y reportar evidencia.
```

---

## 3. TAREAS PENDIENTES

- [ ] **T0 · Helpers de lectura en `src/db.ts`**
  1. Exportar interfaz `NequiPaymentReview` en `src/db.ts` con todos los campos de `paymentReviews/{reviewId}` (`reviewId`, `uid`, `userName`, `userEmail`, `userPhone`, `eventId`, `venueName`, `amountCop`, `reference`, `proofImage`, `status`, `createdAt`, `resolvedAt?`, `resolvedBy?`, `rejectionReason?`, `ocrSummary?`).
  2. Añadir en `DatabaseInterface` (`src/db.ts`):
     - `getPaymentReviews(statusFilter?: 'pending' | 'approved' | 'rejected'): Promise<NequiPaymentReview[]>`
     - `getPaymentReviewById(reviewId: string): Promise<NequiPaymentReview | null>`
     - `subscribeToPaymentReviews(callback: (reviews: NequiPaymentReview[]) => void, onError?: (err: Error) => void): Unsubscribe`

- [ ] **T1 · Módulo modular `src/panels/nequi-payments-panel.ts` + conexión en `/superadmin`**
  1. Crear `src/panels/nequi-payments-panel.ts` implementando `SuperAdminPanel` (siguiendo el patrón de `src/panels/kyc-panel.ts`):
     - Micro-KPIs: *Pendientes por verificar*, *Monto pendiente (COP)*, *Aprobados*, *Rechazados*.
     - Pestañas: `⏳ Pendientes` | `✅ Aprobados` | `✕ Rechazados` + buscador por referencia, nombre o correo.
     - Tabla/tarjetas con: Usuario, Evento/Local, Monto esperado (`$XX.XXX COP`), Referencia reportada (`NEQ-...` / `M...`), Fecha de envío y miniatura clicable del comprobante (`proofImage`).
     - Lightbox/modal de inspección lado a lado: imagen ampliada del comprobante (con zoom/rotación simple) + datos esperados (número Nequi `316 974 9677`, monto del evento, referencia) + botones **✅ Aprobar pago (Emitir Ticket)** y **✕ Rechazar con motivo** llamando a `DB.resolveNequiPaymentReview(...)`.
     - Sanitizar **todo** texto dinámico con `escapeHtml()` y validar que `proofImage` comience por `data:image/jpeg;base64,` antes de inyectarlo en `src`.
  2. Registrar la sección `payments` (**Pagos Nequi**) en `superadmin.html` (grupo **Finanzas**, debajo de Liquidaciones B2B), `src/panels/context.ts` y `src/superadmin.ts`.

- [ ] **T2 · Acceso rápido en `/admin` (`src/host-admin.ts` — `renderBookingsSection`)**
  1. En `src/host-admin.ts` (`renderBookingsSection`), cuando un asistente tenga `paymentPending === true` y `paymentReviewId`:
     - Mostrar botón **👁️ Verificar Comprobante Nequi** en su fila.
     - Al hacer clic, cargar `DB.getPaymentReviewById(u.paymentReviewId)` y abrir modal con la imagen del comprobante, referencia y monto, permitiendo al anfitrión de puerta **✅ Confirmar Pago en Puerta / Nequi** (`DB.resolveNequiPaymentReview(..., 'approved', hostUid)`) o **✕ Rechazar** (`'rejected'`).

- [ ] **T3 · Prueba automatizada en Emulador (`test/test-nequi-admin-emulator.mjs`)**
  1. Cargar `firestore.rules` en `127.0.0.1:8081`.
  2. Simular cliente creando `paymentReviews/{id}` + `users/{uid}` (`paymentPending: true`, `hasTicket: false`).
  3. Verificar que:
     - Otro cliente NO puede leer ni aprobar `paymentReviews/{id}` (`PERMISSION_DENIED`).
     - SuperAdmin (`superadmin@ronda.uno`) SÍ puede leer `paymentReviews/{id}`, aprobarlo (`status: 'approved'`, `users/{uid}.hasTicket: true`, `paymentPending: false`) y también probar el flujo de rechazo (`status: 'rejected'`, `hasTicket: false`, `paymentRejectionReason`).

- [ ] **T4 · Compilación, Calidad y Cierre**
  1. Correr `npx tsc --noEmit`, `npm run check:html`, `npx vite build`, `node test/test-nequi-admin-emulator.mjs` y `graphify update .`.
  2. Documentar en `docs/HISTORIAL_INTERACCIONES.md` y entregar tabla de evidencias (sin `git push` ni deploy).
