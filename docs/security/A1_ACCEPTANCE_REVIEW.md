# RONDA — A0: Revisión Independiente y Aceptación de Correcciones A1

**Fecha de revisión inicial:** 2026-12-06  
**Fecha de re-verificación post-remediación:** 2026-12-06  
**Revisor:** A0 — Arquitecto técnico y orquestador (Antigravity)  
**Rama evaluada:** `feat/a1-security-fixes` (base `4aa7525a4fd7fb19a7c8db63462f9c81d0c0c398` + correcciones verificadas en working tree)  
**Veredicto oficial:** **APTO PARA MERGE CON PENDIENTES DOCUMENTADOS** *(pendiente únicamente de `git commit` en `feat/a1-security-fixes` y autorización expresa del usuario para merge)*

---

## 1. Estado del Repositorio y Trazabilidad Git

- **Rama actual:** `feat/a1-security-fixes` (`4aa7525a4fd7fb19a7c8db63462f9c81d0c0c398`).
- **Archivos modificados/añadidos en working tree tras remediación:**
  - `M firestore.rules` (P0-SEC-1 con `'email_verified' in request.auth.token`, S-7 `/chats`, P0-SEC-2 `/invest_tokens_private`)
  - `M src/portal-auth.ts` (NEW-01 en L120 y L417)
  - `M src/auth.ts` (alineación `emailVerified === true` en L71)
  - `M src/host-admin.ts` (eliminación de fallback por email en L159)
  - `M src/superadmin.ts` (corrección de error de sintaxis en L609-681; tokens aleatorios + separación de `phone`/`notes` a `invest_tokens_private` en `emitToken()`)
  - `M src/db.ts` (corrección de tipado TS `Transaction`, `QueryDocumentSnapshot`, `RondaEvent.hostUid`)
  - `M functions-vercel/api/mint-nft.js` (P1-SEC-7: `authCtx.user.role`, aislamiento por `venueId`/`venueIds` y `fail(res, err)`)
  - `M functions-vercel/api/wompi-webhook.js` (P1-SEC-7: idempotencia atómica en `db.runTransaction` sobre `transactions/{tx.id}`)
  - `M test/test-kyc-review-emulator.mjs` (idempotente y compatible con `emailVerified: true`)
  - `A test/test-security-fixes-emulator.mjs` (regresión en emulador para P0-SEC-1, P0-SEC-2, S-7, P0-SEC-3)
  - `A test/test-serverless-security.cjs` (pruebas unitarias/mock para `wompi-webhook.js` y `mint-nft.js`)
  - `M package.json`, `A scripts/seed-emulator-users.cjs`, `A docs/security/A1_SECURITY_AUDIT.md`, `A docs/security/A1_ACCEPTANCE_REVIEW.md`

---

## 2. Resultado por Hallazgo

| ID | Área / Archivo | Clasificación | Verificación real en código |
|---|---|---|---|
| **P0-SEC-1** | `isMasterAdmin()` y `email_verified` (`firestore.rules:11-21`, `src/auth.ts:71`, `src/portal-auth.ts:417`, `src/host-admin.ts:159`) | **ACEPTADO** | `firestore.rules` exige `'email_verified' in request.auth.token && request.auth.token.email_verified == true && request.auth.token.email == 'cesar@ronda.uno'`. `src/auth.ts`, `src/portal-auth.ts` y `src/host-admin.ts` alineados. Verificado en emulador (`test-security-fixes-emulator.mjs` y `test-kyc-review-emulator.mjs`). |
| **S-7** | Participantes y expiración de chats (`firestore.rules:230-248`) | **ACEPTADO CON OBSERVACIONES** | Exige `participants is list && size() == 2`, `expiresAt > request.time && expiresAt <= request.time + duration.value(72, 'h')`, e inmutabilidad de `['participants', 'id', 'eventId', 'createdAt']`. Verificado en emulador. *Observación:* no valida aún match mutuo en `events/{eventId}/likes` (backlog post-piloto). |
| **NEW-01** | Email hardcodeado en `src/portal-auth.ts` | **ACEPTADO CON OBSERVACIONES** | Eliminado de `src/portal-auth.ts:120,417` y `src/host-admin.ts:159`. Permanece en `firestore.rules:18` y `src/auth.ts:73,113` respaldado por `email_verified == true`. |
| **P0-SEC-2** | `/invest_tokens` (`firestore.rules:451-458`, `src/superadmin.ts:1718-1748`) | **ACEPTADO CON OBSERVACIONES** | `list` restringido a `isSuperAdmin()`. Los tokens auto-generados usan `crypto.getRandomValues` (12 hex chars) y `phone`/`notes` se almacenan en `/invest_tokens_private` (`isSuperAdmin()` únicamente). Verificado en emulador. *Observación:* mover `invest.html` a gate serverless completo (PRs #3/#4) queda como mejora de arquitectura. |
| **P0-SEC-3** | Whitelist de ingesta B2B (`firestore.rules:334-345`, `partners.html`) | **ACEPTADO** | Whitelist de 11 campos, `status == 'lead'`, `sales_uid == 'unassigned'`, `source` acotado. Verificado en emulador. |
| **P0-SEC-4** | Contrato KYC (`src/verification.ts`, `src/db.ts`, `firestore.rules`) | **ACEPTADO** | Alineado `uid`, `userId`, `status: 'pending'` e `imageUrls`. Verificado por 32/32 checks de contrato y emulador. |
| **P1-SEC-5** | Sanitización `escapeHtml()` (`src/superadmin.ts`, `src/network.ts`, `src/entry-network.ts`, `src/portal-auth.ts`) | **ACEPTADO** | `escapeHtml()` aplicado y bloque sintáctico huérfano de `src/superadmin.ts` reparado (`tsc --noEmit` 0 errores, `vite build` limpio). |
| **P1-SEC-6** | Orden de asignación en registro (`src/auth.ts:192-209`, `src/db.ts:674-680`) | **ACEPTADO** | `...profileData` precede a `uid`, `role: 'client'`, `email`, `isVerified: false`; `countUsers()` protegido con `try/catch`. |
| **P1-SEC-7** | Wompi, idempotencia, `VOIDED`, `venueId` en mint y `txHash` (`functions-vercel/api/wompi-webhook.js`, `mint-nft.js`) | **ACEPTADO** | Corregido `authCtx.user.role` y validación `venueId`/`venueIds` en `mint-nft.js`, `fail(res, err)` con `res`, e idempotencia atómica en `db.runTransaction` sobre `transactions/{tx.id}` en `wompi-webhook.js`. Verificado con 8/8 pruebas unitarias/mock (`test-serverless-security.cjs`). |

---

## 3. Evidencia de Pruebas Ejecutadas Post-Remediación

Todas las pruebas se ejecutaron después de la última edición sobre el código real en `feat/a1-security-fixes` + working tree, con el Firebase Local Emulator Suite activo en `127.0.0.1` (`8081`, `9099`, `5002`):

| Comando | Tipo | Resultado | Detalle observado |
|---|---|---|---|
| `npx tsc --noEmit` | Compilación TS | **PASS (0 errores)** | Compilación completa limpia. |
| `npm run build` | Build producción (Vite) | **PASS** | 155 módulos transformados; `dist/` generado limpiamente. |
| `npm run check:html` | Estática / Assets | **PASS** | 11 páginas HTML, 26 assets locales OK. |
| `node test/test-kyc-review-contract.cjs` | Contrato / Estática | **PASS (32/32)** | Contrato KYC, consentimiento y reglas. |
| `node test/test-admin-isolation.cjs` | Unitaria / Lógica | **PASS (6/6)** | Aislamiento por `venueId`. |
| `node test/test-b2b-scouts-hosters.cjs` | Unitaria / Lógica | **PASS (19/19)** | Reglas B2B y RBAC. |
| `node test/test-crm-commission.cjs` | Unitaria / Lógica | **PASS (6/6)** | Comisiones CRM y anti-XSS. |
| `node test/test-face-verify-pure.ts` | Unitaria | **PASS (20/20)** | Biometría, OCR y liveness. |
| `node test/test-face-verification-suite.cjs` | Unitaria | **PASS (15/15)** | Suite biométrica pura. |
| `node test/test-serverless-security.cjs` | Unitaria / Mock | **PASS (8/8)** | Wompi (firma, monto, `VOIDED`, idempotencia) y `mint-nft` (400/403/200). |
| `node test/test-kyc-review-emulator.mjs` | Emulador local | **PASS (100%)** | Reglas `kycReviews`, transacciones KYC y `emailVerified: true`. |
| `node test/test-security-fixes-emulator.mjs` | Emulador local | **PASS (100%)** | Regresión `P0-SEC-1`, `P0-SEC-2`, `S-7`, `P0-SEC-3`. |

---

## 4. Pendientes Documentados (No Bloqueantes)

| ID | Descripción | Estado | Justificación |
|---|---|---|---|
| **NEW-02** | Código muerto `src/kyc-review.ts` | Cerrado | El archivo no existe en el repositorio. |
| **NEW-04** | Rate limiting adicional en auth | Backlog post-piloto | Mitigado parcialmente por Firebase Auth (`auth/too-many-requests`); recomendable App Check / cooldown en Sprint posterior. |
| **P2-SEC-8** | Incremento atómico en `/stats/visits` y límites de campos | Implementado en `firestore.rules:461-466` | Regla de incremento `+1` y whitelist `/waitlist` activas; pendiente únicamente test dedicado en emulador. |
| **S-7 (match mutuo)** | Validar like mutuo al crear `/chats` | Backlog post-piloto | Reglas ya acotan a 2 participantes, `<= 72h` y metadatos inmutables. |

---

## 5. Recomendación Final

Veredicto: **APTO PARA MERGE CON PENDIENTES DOCUMENTADOS**.  
Siguiente paso operativo: confirmar commit en `feat/a1-security-fixes` y esperar autorización expresa del usuario para ejecutar el merge a `main`.
