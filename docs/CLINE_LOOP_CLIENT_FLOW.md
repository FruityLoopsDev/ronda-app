# CLINE LOOP — Cierre de la reingeniería del flujo cliente (RONDA)

> Lee en orden: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`. Nunca leas `src/client.ts` ni `index.html` completos (usa `rg -n` + rangos).
> No hagas `git push`, no despliegues, no toques producción. Solo emulador (`127.0.0.1:8081/9099/5002`).

## Estado de partida (ya hecho por Antigravity, verificado)
- `tsc --noEmit` 0 errores · `npm test` 15/15 + 32/32 · `npm run check:html` 11 páginas OK.
- `node test/test-client-flow-reengineering.mjs` 19/19 (catálogo anónimo, registro único, diff, política operador, needs_info/approved/rejected, sin auto-aprobación, regresión `Null value error` en `users/{uid}` inexistente).
- Regresión: kyc-emulator, admin-isolation, b2b, crm, serverless 8/8, security-fixes-emulator, bench, face 20/20 → todo PASS.
- Panel SuperAdmin KYC (`src/panels/kyc-panel.ts`): tarjeta "Política de verificación", método + info en tarjetas, botón "📝 Pedir info".
- Seed emulador (`npm run emulator:seed`) crea 3 eventos: `emu-evt-zona-g` (at_door), `emu-evt-chapinero` (required_before_booking), `emu-evt-quinta` (not_required).

## LOOP (repite hasta que todas las casillas estén en ✅; máx. 6 iteraciones)

```
PARA cada iteración i = 1..6:
  1. npx tsc --noEmit                         → si falla, corrige y vuelve a 1
  2. npm test && npm run check:html           → si falla, corrige y vuelve a 1
  3. npm run test:client-flow                 → debe imprimir 19/19
  4. node test/test-kyc-review-emulator.mjs   → EXIT 0
  5. npm run build                            → sin errores
  6. node test/test-security-fixes-emulator.mjs  (BORRA cuentas Auth del emulador)
     luego: npm run emulator:seed
  7. Ejecuta la TAREA PENDIENTE siguiente sin marcar (abajo)
  8. Si todas las casillas están ✅ y 1–6 pasan → SALIR y escribir el reporte
```

## TAREAS PENDIENTES

- [ ] **T0 · Blindaje permanente anti `Null value error` en toda `firestore.rules` y `src/`** — Antigravity ya corrigió `users/{userId}` (`resource != null`, `'email' in request.auth.token`, `validClientManualReviewState()` con operador ternario seguro cuando `reviewId` es vacío/null) y `DB.updateUserProfile()` en `src/db.ts` (recuperación `create` vía `setDoc` si `users/{uid}` no existía). Falta blindar preventivamente el resto del repo:
  1. Auditar TODAS las reglas `allow update:` en `firestore.rules` (`events`, `chats`, `venues`, `night_closings`, `leads`, `stats`) para garantizar `resource != null` antes de leer `resource.data` o `diff(resource.data)`, y que toda interpolación de path (`$(...)`) esté protegida por `is string && .size() > 0`.
  2. Auditar llamadas `updateDoc(...)` en `src/` (`rg -n "updateDoc\(" src`) para verificar que si un documento puede no existir aún (ej. sesiones persistidas tras reinicio), maneje existencia o fallback seguro.
  3. Añadir un test automatizado (p. ej. en `test/test-client-flow-reengineering.mjs` o `test/test-rules-null-safety.mjs`) que: (a) verifique estáticamente que ningún `allow update:` en `firestore.rules` use `resource.data` sin `resource != null`, y (b) ejecute `updateDoc` contra el emulador con documento inexistente y campos `null` en cada colección crítica confirmando 0 `Null value error`.

- [ ] **T1 · E2E de navegador (Playwright, `scripts/e2e-client-flow.py` o `.mjs`)** contra `http://127.0.0.1:5002/app` (emulador; si la app usa `?emulator=true`, añádelo). Viewports 390×844 y 1440×900. Verificar:
  1. Carga directa en `#view-lobby` con los 3 eventos sembrados, sin pedir datos.
  2. Filtros: pill "Chapinero Alto" deja 1 tarjeta; buscador "quinta" deja 1.
  3. Abrir detalle de evento sin sesión → `#modal-event-detail` visible con `#modal-event-verification-box`.
  4. Pulsar reservar → `#view-auth` con `#auth-context-banner` visible.
  5. Registrar usuario nuevo (`e2e-<ts>@ronda.test`) una sola vez → vuelve automáticamente al MISMO modal de evento.
  6. Recargar (F5) → no aparece formulario de registro ni `#modal-profile` de alta; URL no cambia a `/` (landing).
  7. Perfil: 6 tarjetas visibles; "Editar" precarga nombre/email (readonly)/fecha.
  8. Abrir verificación → `#kyc-methods-list` muestra solo métodos habilitados en `platform_settings/verification`; enviar LinkedIn → estado "Pendiente de revisión".
  9. Login `superadmin@ronda.uno / Ronda2026*` en `/superadmin.html` → sección KYC muestra la solicitud con método LinkedIn y botón "📝 Pedir info"; aprobar → el cliente ve "Aprobado ✓".
  10. Cargar `/admin.html`, `/crm.html`, `/network.html`, `/landing.html`, `/partners.html`, `/invest.html` sin errores de consola (`page.on('console')` nivel error = 0, ignorar avisos de emulador).
  Guarda capturas en `docs/bench-results/e2e-client-flow/` y log con PASS/FAIL por paso.

- [ ] **T2 · Política por evento en SuperAdmin/Host** — en el formulario de crear/editar evento (`rg -n "createEvent|proposeEvent|scheduledAt" src/superadmin.ts src/host-admin.ts`), añadir select `requirement` (heredar global / not_required / at_door / required_before_booking) y checkboxes `allowedMethods` (de `ALL_VERIFICATION_METHODS` en `src/verification-config.ts`), persistiendo `verificationPolicy` en `events/{id}`. "Heredar global" = no escribir el campo. No romper el flujo de propuesta Host→SuperAdmin.

- [ ] **T3 · Huérfanos** — `src/views/auth-view.ts`, `src/views/profile-modal.ts`, `src/router.ts` no se importan en runtime. Confirmar con `rg -n "auth-view|profile-modal|router" src scripts vite.config.*`. Si solo los usan `scripts/check-*.cjs`, actualizar esos scripts para apuntar a `index.html`/`src/app.ts` o marcar los archivos como `@deprecated` (no borrar sin confirmar).

- [ ] **T4 · Documentación** — crear `docs/CLIENT_FLOW_REENGINEERING.md` con: mapa anterior/nuevo (mermaid), archivos tocados, cambios en `firestore.rules`, modelo de verificación (5 estados, 5 métodos, 3 requisitos), resultados de pruebas con comandos exactos, riesgos. Añadir entrada en `docs/HISTORIAL_INTERACCIONES.md`.

- [ ] **T5 · Cierre** — `graphify update .`; `git status --short`; commit en rama nueva `feat/client-flow-reengineering` con skill `git-lean-commit` (excluir `tsc_output.txt`; borrar ese archivo). NO merge, NO push.

## Reglas inquebrantables
- Nunca debilitar `firestore.rules` para que pase un test. Si un test falla por reglas, el test o el cliente están mal.
- El cliente jamás escribe `isVerified`, `trustTier`, `verifications`, `kycStatus:'approved'`, `verificationReviewed*`, `verificationNotes`.
- Sin eventos falsos en código de producción: solo en el seed del emulador.
- Footer estándar (`AGENTS.md` §6) intacto.

## Reporte final (formato)
| # | Criterio | Estado | Evidencia (comando/captura) |
|---|----------|--------|-----------------------------|
Cubrir los 17 criterios de aceptación del prompt original.
