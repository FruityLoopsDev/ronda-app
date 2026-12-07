# RONDA — Informe Oficial del Sprint 0 (Auditoría y Línea Base Verificada)

**Fecha de auditoría:** 2026-12-06  
**Responsable de consolidación:** A0 — Arquitecto técnico, Tech Lead y orquestador (Antigravity)  
**Issue de referencia:** [#14 — `[AI TEAM] Sprint 0 — establish verified technical baseline`](https://github.com/FruityLoopsDev/ronda-app/issues/14)  
**Veredicto oficial:** **SPRINT 0 BLOQUEADO** (para iniciar implementación de Sprint 1; línea base auditada y documentada, pero el árbol de trabajo actual en `main` no compila y existen bloqueos críticos de seguridad/contrato sin cerrar).

---

## 1. Resumen Ejecutivo

Esta auditoría reconstruye el estado técnico real de **RONDA** a partir del repositorio local, el historial de Git, los PRs/Issues abiertos en GitHub y la ejecución directa de las pruebas configuradas en `package.json`.

**Hallazgos centrales:**
1. **Estado del árbol de trabajo (Bloqueo inmediato):** La rama `main` está en `66f6ed069ebe497cd2e7ee2efb35c8a0fa5c6267`, pero el índice local contiene **14 archivos staged sin confirmar** que mezclan trabajo B2C/Club Fundador 100 (`IMPLEMENTATION_SUMMARY.md`, `landing.html`, `src/auth.ts`, `src/db.ts`) con cambios de paneles operativos y cancelación de eventos (`src/superadmin.ts`, `src/host-admin.ts`, `src/dialog.ts`, `firestore.rules`) más un archivo vacío `ruta.txt`. Un bloque sintáctico huérfano en `src/superadmin.ts:616-629` **rompe `npx tsc --noEmit` y `npx vite build`** (ambos fallan con exit code 1).
2. **Pruebas unitarias y motor matemático:** Las suites locales ejecutadas pasan al 100% (`npm run check:html`, `npm test` [47/47], `npm run test:b2b` [19 criterios + 56 verificaciones], `test-crm-commission.cjs`, `test-night-menu-approval.cjs`, `node src/mem-rr-v2/bench.ts`). Sin embargo, **ninguno de los 5 endpoints serverless de `functions-vercel/api/` tiene pruebas de ejecución (runtime)**, y Playwright no está instalado en `package.json`.
3. **Vulnerabilidades críticas y brechas de contrato:** Se confirmaron **2 hallazgos críticos** y **5 altos** en seguridad/backend, incluyendo bypass de autorización por `venueId` y crashes 500 (`fail(err)` sin `res`) en `mint-nft.js` y `process-matches.js`, bloqueo total del flujo de pago Wompi por conflicto entre `firebase.json` (CSP) y `firestore.rules` (`paymentMethod: 'wompi'`), truncamiento de `eventId` con guiones en `wompi-webhook.js`, y desconexión post-evento entre `process-matches.js` y `client.ts` (`postEventState` nunca se puebla).
4. **Brecha entre documentación y código:** `AGENTS.md` y `docs/index.md` aún referencian `src/bar.ts` como consola del host, pero `admin.html` → `src/entry-admin.ts` monta `src/host-admin.ts` (`src/bar.ts`, `src/views/auth-view.ts` y `src/views/profile-modal.ts` son código huérfano). Además, `docs/HISTORIAL_INTERACCIONES.md` (staged) afirma `tsc --noEmit: 0 errores` y `npm run build` limpio, lo cual **no se cumple** en el estado actual del índice.

---

## 2. Objetivo y Alcance

- **Objetivo:** Establecer una línea base técnica verificada con evidencia reproducible en los siete frentes (`A0–A6`), conciliar lo documentado frente al código real, auditar seguridad/backend/frontend/QA/algoritmo/operaciones y proponer un backlog priorizado en unidades pequeñas aptas para PRs independientes.
- **Alcance ejecutado:** Inspección de código, reglas de Firestore, configuración de Firebase Hosting, 5 funciones serverless en `functions-vercel/api/`, 7 flujos frontend, motor `src/mem-rr-v2/`, documentación operativa y ejecución de pruebas locales no destructivas.
- **Restricciones cumplidas:** No se realizó merge de PRs, no se hicieron commits en `main`, no se desplegó a producción, no se ejecutaron transacciones reales ni se modificaron datos de usuarios.

---

## 3. Commit SHA y Estado del Repositorio

### 3.1. Estado de Git Local
- **Rama actual:** `main` (`## main...origin/main`)
- **Commit SHA en HEAD:** `66f6ed069ebe497cd2e7ee2efb35c8a0fa5c6267` (`66f6ed0`, 2026-12-06 — `feat(legal,ops): harden Ley 1581 consent/deletion, legal pack, and NightMenu approval`)
- **Últimos commits relevantes en `main`:**
  - `66f6ed0` — `feat(legal,ops): harden Ley 1581 consent/deletion, legal pack, and NightMenu approval`
  - `6066850` — `Merge pull request #7 from FruityLoopsDev/test/kyc-ci-automation`
  - `fa3fd90` — `chore(kyc): add TypeScript declaration for decision helper and branch hygiene workflow`
  - `3fe3685` / `ca66a3a` — `Block KYC entry in every user flow`
  - `d401966` — `Distinguish missing profile from Firestore read failure`
- **Cambios sin confirmar (14 archivos staged en el índice de `main`, `3916 insertions(+), 2077 deletions(-)`):**
  - `A IMPLEMENTATION_SUMMARY.md` (57 líneas)
  - `A ruta.txt` (0 bytes, archivo vacío residual)
  - `M docs/HISTORIAL_INTERACCIONES.md` (+32 líneas)
  - `M firestore.rules` (+2 / -1)
  - `M graphify-out/cache/stat-index.json`, `graphify-out/graph.json`, `graphify-out/manifest.json`
  - `M landing.html` (-20 líneas netas)
  - `M src/auth.ts` (-4 líneas netas)
  - `M src/db.ts` (+300 líneas)
  - `M src/dialog.ts` (+113 líneas)
  - `M src/host-admin.ts` (+199 / -...)
  - `M src/superadmin.ts` (+222 / -... — **contiene error de sintaxis en L616-629**)
  - `M src/version.ts` (bump a `195` commits / `439` h / `2026-12-06`)
- **Nota sobre trabajo en rama para documentación:** Al existir 14 archivos previos staged en `main`, los 3 documentos de Sprint 0 se escriben sin tocar ni confirmar el índice de `main`. Antes de abrir PR documental, debe limpiarse/separarse el índice actual.

### 3.2. Pull Requests en GitHub (`gh pr list --state all`)

| PR | Estado | Rama | Mergeability | Checks CI | Notas de dependencia / alcance |
|---|---|---|---|---|---|
| **#13** | OPEN | `chore/ai-agent-team-foundation` | `UNKNOWN` | `build_and_preview` ✅, `kyc-checks` ✅, `Deploy Preview` ✅ | Añade `docs/AI_AGENT_TEAM.md` (106 líneas). Relacionado con Sprint 0. |
| **#12** | OPEN | `security/kyc-superadmin-20261201` | `UNKNOWN` | `build_and_preview` ✅, `kyc-checks` ✅ | Atiende Issue #11 (restringir decisiones KYC a SuperAdmin). Verificar solapamiento con `66f6ed0`. |
| **#7** | MERGED | `test/kyc-ci-automation` | N/A | Merged en `6066850` | Añadió CI de checks KYC y `branch-hygiene.yml`. |
| **#6** | OPEN (Draft) | `feat/firebase-ronda-staging-2026` | `MERGEABLE` | `build-staging` ❌, `build_and_preview` ⏭️ | Configuración aislada de Firebase staging. Falló `build-staging`. |
| **#5** | OPEN (Draft) | `feat/client-first-booking-pilot` | `MERGEABLE` | Firebase Preview ✅; Vercel (3 proyectos) ❌ (rate-limit) | Piloto de primera reserva sin gate biométrico + paneles en vivo. |
| **#4** | OPEN | `fix/private-invest-portal-server-gate` | `MERGEABLE` | Firebase Preview ✅; Vercel ❌ | Atiende parcialmente `A1-09` (mover portal inversor tras gate serverless). |
| **#3** | OPEN | `fix/invest-token-emission-security` | `UNKNOWN` | Firebase Preview ✅; Vercel ❌ | Emisión y protección de metadatos en `invest_tokens`. Relacionado con #4. |
| **#2** | OPEN (Draft) | `fix/kyc-review-sync` | `UNKNOWN` | Firebase Preview ✅; Vercel ❌ | Estabilización cola manual KYC. Revisar solapamiento con `66f6ed0` y #12. |
| **#1** | OPEN (Draft) | `fix/auth-registration-listener-race` | `UNKNOWN` | Firebase Preview ✅; Vercel ❌ | Race condition de listener Auth durante registro. |

### 3.3. Issues Abiertos en GitHub (`gh issue list --state all`)

| Issue | Estado | Título | Labels | Relación con esta auditoría |
|---|---|---|---|---|
| **#14** | OPEN | `[AI TEAM] Sprint 0 — establish verified technical baseline` | `documentation`, `triage` | Issue rector de este informe. |
| **#11** | OPEN | `Restringir decisiones KYC en main exclusivamente a SuperAdmin` | — | Vinculado a PR #12 y `A1-12`. |
| **#10** | OPEN | `Diseñar almacenamiento KYC privado con Firebase Storage y retención` | — | Migración desde Base64 en Firestore (`docs/kyc-storage-migration-preproduction.md`). |
| **#9** | OPEN | `Conectar calendario público a eventos publicados en Firestore` | — | Vinculado a `A3` (landing/cliente). |
| **#8** | OPEN | `Implementar pruebas E2E y gate real de producción` | — | Vinculado a `A4` (Playwright no instalado). |

---

## 4. Arquitectura Técnica Real

- **Frontend (Multi-Page App / SPA híbrida en Vanilla TypeScript + Vite 8.2.2):**
  - `index.html` → `src/app.ts` + `src/client.ts` + `src/profile.ts` + `src/verification.ts` (App cliente B2C).
  - `admin.html` → `src/entry-admin.ts` → `src/host-admin.ts` (Consola Host / Sala; usa `src/mem-rr-v2/`).
  - `superadmin.html` → `src/entry-superadmin.ts` → `src/superadmin.ts` + `src/panels/{venues-panel,kyc-panel,treasury-panel}.ts`.
  - `network.html` → `src/entry-network.ts` → `src/network.ts` + `src/territorial.ts`.
  - `crm.html` → `src/entry-crm.ts` → `src/crm.ts` + `src/commissions.ts`.
  - `landing.html`, `partners.html`, `invest.html` (páginas públicas/semipúblicas con scripts inline y llamadas REST directas a Firestore).
- **Datos y Auth:** Firebase Auth + Firestore (`firebase` v12.18.0 modular SDK) + `localforage` para caché offline; Hosting configurado en `firebase.json`.
- **Backend Serverless (`functions-vercel/api/`):** 5 endpoints Node.js en Vercel (`wompi-webhook.js`, `mint-nft.js`, `process-matches.js`, `verify-kyc.js`, `whatsapp-webhook.js`) + helper `_lib.js`.
- **Motor Matemático Puro (`src/mem-rr-v2/`):** Zero-dependency TypeScript (`types.ts`, `weights.ts`, `engine.ts`, `flow.ts`, `exact.ts`, `general.ts`, `bench.ts`).
- **Inconsistencias arquitectura vs documentación detectadas:**
  1. `AGENTS.md` y `docs/index.md` indican `src/bar.ts` como consola del anfitrión; en el código activo `src/entry-admin.ts` importa `src/host-admin.ts` y `src/bar.ts` **no es importado en ningún archivo**.
  2. `src/views/auth-view.ts` y `src/views/profile-modal.ts` existen en `src/views/` pero **no se importan** desde `src/app.ts` (lógica duplicada).
  3. `functions-vercel/package.json:7` declara `"main": "api/index.js"`, archivo que **no existe**.
  4. `src/b2b-engine.ts` (`RondaB2BEngine`) solo se importa en `src/b2b-simulation.ts`, no en `superadmin.ts` ni en `functions-vercel/api/`.

---

## 5. Resultado por Frente (`A0–A6`)

> **Nota sobre la primera tarea previa de Sprint 0:** Antes de esta auditoría no existía ningún informe de Sprint 0 (`docs/sprints/` no existía). Solo existía `IMPLEMENTATION_SUMMARY.md` (cambios B2C/Club Fundador sin pruebas ejecutadas) y el registro en `docs/HISTORIAL_INTERACCIONES.md` sobre auditoría de paneles. Toda evidencia previa sin trazabilidad se marca como **SIN EVIDENCIA**; los resultados siguientes corresponden a la verificación real ejecutada en esta sesión por A0 (Antigravity) y subagentes de lectura/auditoría.

| Frente | Responsable nominal | Estado en tarea previa | Estado tras esta auditoría | Resumen verificable |
|---|---|---|---|---|
| **A0 — Arquitectura y coordinación** | Antigravity | **SIN EVIDENCIA** | **Completado** | Reconstruido estado de `main` (`66f6ed0`), 9 PRs, 5 Issues, 14 archivos staged, divergencias doc-vs-código y mapa de dependencias. |
| **A1 — Seguridad y Firebase** | Cline (auditado por A0) | **Parcial** (`firestore.rules` tocado sin auditoría cerrada) | **Auditado (13 hallazgos)** | 2 Críticos, 5 Altos, 5 Medios, 1 Bajo confirmados con archivo y línea. |
| **A2 — Backend y serverless** | Cline (auditado por A0) | **SIN EVIDENCIA** | **Auditado (5 endpoints)** | Inventario completo de `functions-vercel/api/`, env vars, colecciones y desajustes de contrato; 0 pruebas runtime. |
| **A3 — Frontend y UX** | Cline (auditado por A0) | **Parcial** (`landing.html`, `superadmin.ts`, `host-admin.ts` staged; `superadmin.ts` roto) | **Auditado (7 flujos)** | Clasificados flujos reales vs mocks/stubs; detectado error de sintaxis bloqueante en `superadmin.ts:616` y bug DOM en `landing.html:1873`. |
| **A4 — QA y release** | Cline (auditado por A0) | **No ejecutado / Contradictorio** (`HISTORIAL` declaró verde pero `tsc`/`build` fallan) | **Ejecutado (con fallos)** | Ejecutados 8 comandos reales: 6 PASS (`check:html`, `test:face`, `test:kyc-review`, `test:b2b`, `test-crm-commission`, `test-night-menu-approval`, `bench.ts`), 2 FAIL (`tsc --noEmit`, `vite build`). |
| **A5 — Algoritmo de matching** | DeepSeek Harness + Cline (auditado por A0) | **SIN EVIDENCIA** | **Auditado + Bench PASS** | `mem-rr-v2/bench.ts` pasa al 100%, pero integración en `host-admin.ts` tiene partición A/B ciega (`slice`) y post-evento (`process-matches.js` → `client.ts`) está desconectado. |
| **A6 — Producto y operaciones** | Antigravity + Perplexity | **Parcial** (`IMPLEMENTATION_SUMMARY.md` con 5 decisiones pendientes) | **Auditado (10 áreas)** | Separado estrictamente qué existe en código vs propuesta documental; detectados vacíos críticos para evento piloto. |

---

## 6. Matriz Obligatoria de Funcionalidades

| Módulo | Funcionalidad | Estado | Evidencia | Pendiente |
|---|---|---|---|---|
| **Auth / Cliente** | Registro, login y recuperación de contraseña (Firebase Auth + consentimiento Ley 1581) | **IMPLEMENTADO SIN VERIFICACIÓN** | `src/app.ts:575,621`, `src/auth.ts`, `test/test-kyc-review-contract.cjs` (solo estático) | Ejecutar pruebas E2E de registro/login y resolver PR #1 (race condition). |
| **Auth / Cliente** | Baja de cuenta ARCO / Ley 1581 (`deleteUserAccount`) | **IMPLEMENTADO SIN VERIFICACIÓN** | `src/profile.ts:354-389`, `src/db.ts`, contrato estático en `test-kyc-review-contract.cjs` | Ejecutar prueba en Firebase Emulator (`test:kyc-emulator`). |
| **KYC Biométrico** | Flujo biométrico cliente + cola manual `kycReviews` + purga SuperAdmin | **PARCIALMENTE IMPLEMENTADO** | `test:face` (15/15 PASS), `test:kyc-review` (32/32 PASS); deshabilitado para usuarios reales (`src/firebase-config.ts:8` `kycEnabledForRealUsers: false`) | Aprobación legal (`PAQUETE_PRE_REVISION_LEGAL_ABOGADO.md`), migración a Firebase Storage (Issue #10) y conectar `KycPanel` a `/api/verify-kyc`. |
| **Landing B2C** | Captura de waitlist en Firestore REST + UTMs + consentimiento | **IMPLEMENTADO SIN VERIFICACIÓN** | `landing.html:1983-2081` | Corregir cierre `</div>` de `#waitlist-modal` (L1873), alinear badge LinkedIn (L1422), corregir handles/links de comunidad (L1703-1788) y probar E2E. |
| **Club Fundador 100** | Asignación transaccional de números 001–100 por asistencia efectiva | **PARCIALMENTE IMPLEMENTADO** | `src/auth.ts:212-217` (removido del cliente), `src/db.ts:695-803` (`assignFounderNumber`) | Código roto en SDK v12 (`fs.runTransaction` inexistente), sin reglas para `founderNumbers`, nunca invocado en check-in; mover a serverless. |
| **Pagos (Wompi)** | Checkout web Wompi + webhook SHA-256 | **PARCIALMENTE IMPLEMENTADO** | `src/payment.ts`, `functions-vercel/api/wompi-webhook.js` | Bloqueado por CSP (`firebase.json:35`), `firestore.rules:69` (`paymentMethod: 'wompi'`), truncamiento de `eventId` con guiones y falta de pruebas runtime. |
| **Pagos (Nequi)** | Fallback QR manual y confirmación en puerta | **PARCIALMENTE IMPLEMENTADO** | `src/payment.ts:15`, `src/host-admin.ts` | Falta asset `public/nequi-qr.png` (referenciado por defecto en `payment.ts:15`). |
| **Motor `mem-rr-v2`** | Rotación bipartita, constrained, mesas de 4, general y replanificación | **IMPLEMENTADO Y VERIFICADO** | Módulo puro `src/mem-rr-v2/`, `node src/mem-rr-v2/bench.ts` (PASS, 1.0 ms bipartito / 10.0 ms general) | Integración en `host-admin.ts:1604-1619` solo usa bipartito con `slice` ciego sin género/orientación ni filtro `checkedIn`; corregir edge cases `table4`/`general` impar. |
| **Matching Post-Evento** | Cálculo de matches mutuos + revelación "Day After" + chat 72h | **PARCIALMENTE IMPLEMENTADO** | `functions-vercel/api/process-matches.js`, `src/db.ts:1111-1169`, `src/client.ts:1595-1620` | `process-matches.js` no devuelve `matchedPairsCount`, no puebla `postEventState` que lee `client.ts`, y el chat en `client.ts:1595` solo guarda localmente en el perfil del emisor. |
| **Consola Host (`/admin`)** | Check-in QR/manual, rondas en vivo, menú de noche, cancelación/borrado en lote | **IMPLEMENTADO SIN VERIFICACIÓN** | `src/host-admin.ts`, `test/test-night-menu-approval.cjs` (PASS) | `checkinAttendee` manual debe igualar validaciones de QR; probar flujo completo en emulador/navegador; retirar `src/bar.ts` muerto. |
| **Panel SuperAdmin (`/superadmin`)** | Gestión de venues, cola KYC, tesorería RUT/PILA, eventos | **PARCIALMENTE IMPLEMENTADO** | `src/panels/{venues,kyc,treasury}-panel.ts`, `src/superadmin.ts` (actualmente roto en compilación por L616-696) | Corregir error de sintaxis bloqueante en `src/superadmin.ts:616-629`; reemplazar KPIs/waitlist hardcodeados y guardado falso en `renderSettingsSection` (L1361). |
| **CRM Scouts (`/crm`)** | Pipeline de leads, duplicados, comisiones Hitos A/B/C, exportación CSV | **IMPLEMENTADO Y VERIFICADO** | `src/crm.ts`, `src/commissions.ts`, `test/test-crm-commission.cjs` (100% PASS en lógica y reglas) | Alinear roles permitidos entre `portal-auth.ts:48` y `crm.ts:62`; probar UI E2E. |
| **Network Bares (`/network`)** | Directorio de bares y exclusividad territorial 500 m | **PARCIALMENTE IMPLEMENTADO** | `src/network.ts`, `src/territorial.ts` | Reemplazar coordenadas aleatorias en alta rápida (`network.ts:218-222`) por geocodificación/input real; agregar manejo de error en toggle de estado. |
| **Partners B2B (`/partners`)** | Calculadora de ingresos + formulario de leads a Firestore | **IMPLEMENTADO SIN VERIFICACIÓN** | `partners.html:2148-2290` | Hacer `await` al `POST` a Firestore antes de mostrar éxito (hoy es fire-and-forget); reemplazar `alert()` nativos. |
| **Portal Inversores (`/invest`)** | Simulador FFF, pagaré, validación `invest_tokens` | **PARCIALMENTE IMPLEMENTADO** | `invest.html:2092-2826`, PR #3 y PR #4 abiertos | Eliminar PINs hardcodeados (`'1234'`, `'2026'`, etc.), mover gate a servidor (PR #4), conectar progreso de ronda y formularios a Firestore. |
| **Liquidaciones B2B (`RondaB2BEngine`)** | Cálculo de hitos A/B/C, residuales, bloqueo RUT/PILA y reversos | **PARCIALMENTE IMPLEMENTADO** | Motor simulado validado: `src/b2b-engine.ts`, `npm run test:b2b` (19 criterios + 56 checks PASS), pero no integrado a producción | Conectar `RondaB2BEngine` a producción (`superadmin.ts` / backend serverless); hoy solo lo importa `src/b2b-simulation.ts`. |
| **Web3 / NFT Minting** | Acuñación ERC-721 en Polygon vía `/api/mint-nft` | **PARCIALMENTE IMPLEMENTADO** | `functions-vercel/api/mint-nft.js`, `src/nft-utils.ts:36` | Payload incompatible (`userAddress` vs `walletAddress` + falta `targetUid`), bypass de `venueId`, `fail(err)` sin `res`, timeout de 4 s en `api-client.ts:34`. |
| **WhatsApp Inbound** | Webhook Meta (`whatsapp-webhook.js`) | **PARCIALMENTE IMPLEMENTADO** | `functions-vercel/api/whatsapp-webhook.js` (recepción inbound implementada sin pruebas runtime) | Corregir HMAC sobre raw body y `timingSafeEqual`; `sendWhatsAppMessage` es código muerto no exportado. |
| **WhatsApp Outbound** | Secuencias automatizadas 1:1 (waitlist, T-48h, T-24h) | **NO IMPLEMENTADO** | Documentado solo en `docs/PROTOCOLO_CIERRE_WAITLIST_Y_ONBOARDING_FUNDADORES.md`; sin flujo activo en código | Implementar orquestación outbound tras aprobación de plantilla Meta y credenciales. |

---

## 7. Auditoría de Seguridad (Frente A1)

> Diferenciación explícita: todos los hallazgos `A1-01` a `A1-13` abajo listados son **vulnerabilidades o defectos de seguridad confirmados** mediante inspección estática directa de código y reglas. Los riesgos potenciales que dependen de configuración externa (secrets de Vercel/Wompi, estado de Firebase App Check en consola) se listan aparte en la Sección 13.

| ID | Severidad | Área | Archivo | Evidencia | Impacto | Acción recomendada |
|---|---|---|---|---|---|---|
| **A1-01** | **Crítico** | Serverless AuthZ Bypass & Crash | `functions-vercel/api/mint-nft.js:29,39,48-57`; `_lib.js:51,72`; `process-matches.js:20` | `requireAuth()` retorna `{ token, user }`, no `{ role, venueId }`. `mint-nft.js:48` evalúa `authCtx.role === 'admin'` (siempre `undefined`), saltándose la validación de `venueId`. Además, `fail(err)` se llama sin `res` en `mint-nft.js` y `process-matches.js`. | Cualquier `admin` puede acuñar NFTs en Polygon para eventos de otros bares; errores de auth/validación rompen con HTTP 500. | Validar `authCtx.user.role === 'admin'` contra `authCtx.user.venueId`/`venueIds` y corregir todas las llamadas a `fail(res, err)`. |
| **A1-02** | **Crítico** | Serverless Cross-Venue AuthZ | `functions-vercel/api/process-matches.js:15-26,57-72` | `requireRole(authCtx, ['admin', 'superadmin'])` sin verificar propiedad de `eventData.venueId`; usa un único `db.batch()` sin chunking (>500 ops falla). | Cualquier `admin` puede ejecutar el cierre/cálculo de matches de eventos de otro bar. | Exigir coincidencia de `venueId` para `admin` y dividir `db.batch()` en bloques ≤ 400 operaciones. |
| **A1-03** | **Alto** | Reglas Firestore / Pagos Wompi | `firestore.rules:68-69`; `src/payment.ts:74-75`; `src/client.ts:1064-1069` | `firestore.rules:69` solo permite `paymentMethod == 'nequi'` en updates de cliente; `payment.ts:75` escribe `paymentMethod = 'wompi'`. | Bloqueo `PERMISSION_DENIED` en el 100% de los checkouts Wompi al persistir la reserva desde cliente. | Permitir `paymentMethod in ['nequi', 'wompi']` con `paymentPending == true` o eliminar `paymentMethod` del patch cliente y delegarlo al webhook. |
| **A1-04** | **Alto** | Hosting CSP & Permissions-Policy | `firebase.json:30-36`; `src/payment.ts:35` | `Content-Security-Policy` omite `https://checkout.wompi.co` en `script-src` y carece de `frame-src`; `Permissions-Policy: payment=()`; permite `'unsafe-inline'`. | Widget de Wompi bloqueado en Firebase Hosting; `'unsafe-inline'` debilita defensa XSS. | Añadir `https://checkout.wompi.co` a `script-src` y `frame-src`; revisar `payment=()`; planificar migración fuera de `'unsafe-inline'`. |
| **A1-05** | **Alto** | Firestore Rules: Integridad de Chats | `firestore.rules:212-239` | `chats/{chatId}` permite crear chats con `participants` y `expiresAt` arbitrarios sin verificar match previo ni límite de 72 h; `allow update` no congela `participants` ni `expiresAt`. | Spam de chats no solicitados, alteración de participantes y extensión indefinida de chats efímeros. | Limitar `expiresAt <= request.time + duration.value(72, 'h')` en create, inmutabilizar `participants` y `expiresAt` en update y validar tipos. |
| **A1-06** | **Alto** | Firestore Rules: `isMasterAdmin` y `isAdmin` | `firestore.rules:11-16,154-168`; `src/db.ts:1159` | `isMasterAdmin()` (L14) valida `email == 'cesar@ronda.uno'` sin exigir `email_verified == true`. `isAdmin()` en `users/{userId}` no está acotado a asistentes de su venue ni bloquea `isVerified`. Bloquear `matches` rompe el fallback cliente de `processEventMatches()`. | Escalamiento de privilegios potencial en `isMasterAdmin` y modificación arbitraria de `isVerified`/`hasTicket` por cualquier `admin`. | Exigir `email_verified == true` en `isMasterAdmin()`; añadir `isVerified` a claves bloqueadas de `isAdmin()`; mover check-in y matching a servidor. |
| **A1-07** | **Alto** | Webhook Wompi: Bypass de monto e idempotencia | `functions-vercel/api/wompi-webhook.js:48-53,58-61,74-100` | `reference.split('-')` trunca `eventId` con guiones (ej. `rnd-vintrash-oct-real` → `rnd`), causando `!eventDoc.exists` y saltándose la validación de monto mínimo. Idempotencia consulta `reservations[].wompiTransactionId` (nunca escrito). Comparación de firma con `!==`. | Transacciones subpagadas o con referencia con guiones pueden activar `hasTicket: true`; webhooks repetidos reescriben datos. | Persistir orden pendiente por `reference` o parsear sin split frágil; fallar cerrado si `!eventDoc.exists`; idempotencia transaccional sobre `transactions/{tx.id}`; usar `crypto.timingSafeEqual`. |
| **A1-08** | **Medio** | Webhook WhatsApp HMAC | `functions-vercel/api/whatsapp-webhook.js:35-50` | Calcula HMAC sobre `JSON.stringify(req.body)` en lugar del buffer crudo y compara con `!==`. | Rechazos 401 falsos en webhooks legítimos de Meta y exposición a timing side-channel. | Leer el raw body buffer (`bodyParser: false`) para HMAC y comparar con `crypto.timingSafeEqual`. |
| **A1-09** | **Medio** | Portal Inversores: PINs y PII | `invest.html:2099-2110,2198`; `firestore.rules:442-446` | PINs estáticos en texto plano (`'1234'`, `'2026'`, `'7777'`, `'8888'`, `'ronda'`, `'rnd-a1-ces'`) y `#dataroom-content-screen` presente en DOM. `invest_tokens` tiene `allow get: if true` exponiendo `name`, `phone`, `role`, `ring`. | Bypass trivial del data room y exposición de PII sin autenticación por token adivinado. | Evaluar e integrar PR #3 y PR #4: mover validación de tokens al servidor y eliminar PINs embebidos. |
| **A1-10** | **Medio** | `founderNumbers` sin reglas y transacción rota | `src/db.ts:1-19,695-803`; `firestore.rules` | Colección `founderNumbers` carece de reglas (default deny); `executeTransaction()` llama `fs.runTransaction()` (no existe en SDK modular v12) y usa `transaction.get(query)`. | Funcionalidad Club Fundador 100 inoperante si se invoca. | Implementar asignación de `founderNumbers` en endpoint serverless con Admin SDK y retirar código cliente muerto. |
| **A1-11** | **Medio** | CORS permisivo y métodos HTTP | `functions-vercel/api/_lib.js:80-89`; `mint-nft.js:17`; `process-matches.js:9` | `Access-Control-Allow-Origin: *`; `mint-nft.js` y `process-matches.js` no restringen `req.method === 'POST'`. | Superficie expuesta innecesariamente a orígenes arbitrarios y verbos HTTP no esperados. | Restringir CORS a dominios autorizados (`ronda.uno`, `ronda-uno.web.app`, localhost) y responder 405 fuera de `POST`/`OPTIONS`. |
| **A1-12** | **Medio** | KYC auto-pass no persiste y `/api/verify-kyc` sin uso | `src/verification.ts:900-913`; `src/panels/kyc-panel.ts:398,429`; `functions-vercel/api/verify-kyc.js` | El pass local solo actualiza `this.isVerified` en memoria (`firestore.rules:66` bloquea escritura cliente); `KycPanel` resuelve en cliente sin invocar `/api/verify-kyc` (omite anti-replay por nonce). | Si se activa KYC automático, el estado no persiste; el endpoint seguro de servidor queda sin uso. | Conectar `KycPanel` a `/api/verify-kyc` y diseñar atestación en servidor antes de habilitar `kycEnabledForRealUsers`. |
| **A1-13** | **Bajo** | Spam en escrituras públicas y puerto emulador | `firestore.rules:328-338,369-394,437-441,454-459`; `firebase.json:213`; `src/firebase-config.ts:29`; `src/auth.ts:35` | `create` público en `waitlist`/`leads`/`stats/visits` sin App Check; `churn_surveys` sin límite de esquema/tamaño; Hosting emulator en puerto `5001` vs `5002` en código. | Riesgo de abuso de cuota/almacenamiento y fallo de auto-detección local del emulador. | Añadir límites de esquema en `churn_surveys`, activar App Check en producción y unificar puerto `5001`. |

---

## 8. Auditoría Backend (Frente A2)

### 8.1. Inventario de Endpoints (`functions-vercel/api/`)

| Endpoint | Métodos | Auth / Rol | Variables de entorno requeridas | Colecciones Firestore | Llamador Frontend | Estado de pruebas |
|---|---|---|---|---|---|---|
| `/api/wompi-webhook` | `POST` | Firma SHA-256 (`WOMPI_EVENTS_SECRET`) | `WOMPI_EVENTS_SECRET`, `FIREBASE_SERVICE_ACCOUNT` | `users`, `events`, `transactions`, `payment_alerts` | S2S Wompi (iniciado desde `src/payment.ts`) | **Sin pruebas runtime** |
| `/api/mint-nft` | Cualquiera + `OPTIONS` (falta check `POST`) | Bearer + `['admin', 'superadmin']` | `FIREBASE_SERVICE_ACCOUNT`, `POLYGON_RPC`, `RELAYER_PRIVATE_KEY`, `NFT_CONTRACT_ADDRESS`, `NO_WAIT_TX` (opc.) | `events`, `users` | `src/nft-utils.ts:36` | **Sin pruebas runtime** |
| `/api/process-matches` | Cualquiera + `OPTIONS` (falta check `POST`) | Bearer + `['admin', 'superadmin']` | `FIREBASE_SERVICE_ACCOUNT` | `events/{id}/likes`, `users` | `src/db.ts:1120` | **Sin pruebas runtime** |
| `/api/verify-kyc` | `POST` + `OPTIONS` | Bearer + `['superadmin']` | `FIREBASE_SERVICE_ACCOUNT` | `kycNonces`, `kycReviews`, `users` | **Ninguno** (código no conectado) | Solo 1 regex estático en `test-kyc-review-contract.cjs` |
| `/api/whatsapp-webhook` | `GET`, `POST` | `WHATSAPP_VERIFY_TOKEN` / HMAC `WHATSAPP_APP_SECRET` | `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `FIREBASE_SERVICE_ACCOUNT` (`WHATSAPP_PHONE_ID`, `WHATSAPP_TOKEN` en código muerto) | `whatsapp_inbound` | S2S Meta | **Sin pruebas runtime** |

### 8.2. Desajustes Críticos de Contrato Frontend ↔ Backend
1. **`src/nft-utils.ts:36` ↔ `mint-nft.js`:** El cliente envía `{ userAddress, eventId, ipfsHash }`, pero el backend exige `{ eventId, targetUid, walletAddress, ipfsHash }`. Además, `src/api-client.ts:34` impone `AbortSignal.timeout(4000)`, insuficiente para `tx.wait()` en Polygon.
2. **`src/db.ts:1120` ↔ `process-matches.js:74-77`:** El cliente lee `result.matchedPairsCount`, pero el backend devuelve `{ success: true, message: "... Pairs: N." }` sin `matchedPairsCount`.
3. **`src/db.ts:819-913` (`cancelEvent`):** Declara `MAX_CHUNK = 400` pero mete todas las escrituras en un solo `writeBatch` (falla con ≥ 500 ops). `deleteEvents` (`db.ts:919-996`) sí realiza chunking correcto de 400.

---

## 9. Auditoría Frontend (Frente A3)

| Flujo / Portal | Conectado a datos reales | Estático / Mock / Stubs detectados | Defectos / Inconsistencias clave |
|---|---|---|---|
| **1. Clientes (`index.html`, `src/app.ts`, `src/client.ts`, `src/profile.ts`)** | Auth, waitlist, perfil/ARCO, gate KYC, carta de bebidas, votación de likes | `fallbackOptions` de bebidas (`client.ts:439`), placeholders en `#modal-event-detail` (`index.html:804-832`), PIN staff/test hardcodeado (`'2026'`, `'1234'` en `app.ts:942`) | `src/views/auth-view.ts` y `src/views/profile-modal.ts` no se importan (código muerto/duplicado). `client.ts:1209` hardcodea `mesa 12`; `client.ts:1618` depende de `postEventState` nunca poblado; chat en `client.ts:1595` es local al emisor. |
| **2. Hosts / Sala (`admin.html`, `src/host-admin.ts`)** | `HostAdmin` conectado a Firestore, `buildNightPlan`, QR manual, cancelación/borrado en lote, consumos, tickets | Fallback de contador local (`host-admin.ts:1728`); `src/bar.ts` tiene gráfico mock (`bar.ts:517`) | `src/bar.ts` es código muerto (no importado por `entry-admin.ts`). `host-admin.ts:1604` parte `sideA`/`sideB` a ciegas sin género/orientación. |
| **3. SuperAdmin (`superadmin.html`, `src/superadmin.ts`, `src/panels/*.ts`)** | `venues-panel`, `kyc-panel`, `treasury-panel`, métricas `getCountFromServer`, `invest_tokens`, eventos | KPIs hardcodeados (`$12.450.000`, `$3.800.000`, `$2.100.000` en L374-410), Waitlist 100% estática (`389 Usuarios` en L1025+), Finanzas estáticas (`$1.650.000` en L1277), stubs `alert()` en export reservas/reporte y **guardado falso** en Configuración (L1361) | **BLOQUEANTE:** Error de sintaxis en `src/superadmin.ts:616-696` (código huérfano fuera de método) rompe `tsc` y `vite build`. |
| **4. Network (`/network`, `src/network.ts`)** | Suscripción real a `venues`, exclusividad 500 m (`territorial.ts`), pausa/alta | Coordenadas aleatorias simuladas al afiliar bar (`network.ts:218-222`) | Las coordenadas aleatorias invalidan la exclusividad 500 m en el alta rápida; error en `DB.saveVenue` no revierte estado en memoria ni avisa al usuario. |
| **5. CRM (`/crm`, `src/crm.ts`, `src/commissions.ts`)** | Pipeline `leads`, duplicados, soft-delete, reconciliación `commission_ledger`, CSV real | Sin mocks de producción | Inconsistencia menor de roles: `crm.ts:62` contempla `network`/`admin`, pero `portal-auth.ts:48` solo autoriza `['sales', 'superadmin']`. |
| **6. Landing B2C (`landing.html`)** | `POST` real a Firestore REST `waitlist` y `commit` en `stats/visits` | `#modal-founder-welcome` con `27 / 100` hardcodeado (L1930); `baseVisits = 1240` inflado (L2297); formulario B2B solo abre WhatsApp (L2095) | **Bug DOM (L1873):** falta `</div>` de cierre en `#waitlist-modal`, dejando `#modal-founder-welcome` atrapado dentro del modal oculto. Badge LinkedIn (L1422) contradice hero/waitlist; links sociales rotos (`href="#"`) y handles inconsistentes (`@ronda.bogota` vs `ronda.uno`). |
| **7. Partners & Invest (`partners.html`, `invest.html`)** | `partners.html`: calculadora + `POST` a `leads`. `invest.html`: consulta `invest_tokens`, simulador, pagaré, CSV | `invest.html`: PINs hardcodeados (L2099), progreso de ronda estático (`RONDA_INVEST_CONFIG`, L2092), formularios solo guardan en `localStorage` y abren WhatsApp | `partners.html:2265` hace `fetch` fire-and-forget (muestra éxito aunque Firestore falle) y usa `alert()`. `invest.html` tiene gate únicamente en cliente. |

---

## 10. Resultados de QA y Pruebas (Frente A4)

### 10.1. Herramientas Configuradas vs No Configuradas
- **Configuradas en `package.json`:** `typescript` (7.0.2), `vite` (8.2.2), scripts Node nativos en `test/` y `scripts/`.
- **Instaladas en entorno local:** `firebase` CLI `15.38.1`.
- **NO configuradas en `package.json`:** **Playwright no está instalado** (`npx playwright --version` tuvo que intentar descarga efímera con `npm warn exec`). No existe suite E2E configurada en el proyecto (Issue #8 abierto).

### 10.2. Tabla de Ejecución Real de Pruebas

| Prueba | Comando exacto | Resultado | Evidencia | Observaciones |
|---|---|---|---|---|
| **TypeScript Typecheck** | `npx tsc --noEmit` | **FAIL (exit 1)** | `src/superadmin.ts(616,133): error TS1442` + cascada hasta L1776 | **Bloqueante.** Contradice lo registrado en `docs/HISTORIAL_INTERACCIONES.md` (staged). |
| **Build de producción Vite** | `npx vite build` | **FAIL (exit 1)** | `[builtin:vite-transform] Expected ';' but found ','` en `src/superadmin.ts:616:133` (`Build failed in 2.68s`) | **Bloqueante.** También advierte asset sin resolver `assets/img/acto-5-matches.jpg`. |
| **Integridad HTML y assets** | `npm run check:html` | **PASS (exit 0)** | `Todo limpio: 11 páginas, 26 assets locales.` | No detecta assets referenciados dinámicamente en TS (como `public/nequi-qr.png` faltante). |
| **Suite Biométrica KYC** | `npm test` (`test:face`) | **PASS (exit 0)** | `15 / 15 pruebas pasadas con éxito.` | Lógica matemática y OCR unitaria. |
| **Contrato Estático KYC** | `npm test` (`test:kyc-review`) | **PASS (exit 0)** | `KYC source-contract checks: 32/32 passed` | Verificación estática por patrones en código/reglas; no ejecuta servidor. |
| **Pruebas B2B Scouts/Hosters** | `npm run test:b2b` | **PASS (exit 0)** | `19 criterios superados` + `56 verificaciones OK, 0 fallos` | Valida `src/b2b-engine.ts` en simulación; motor aún no conectado a producción. |
| **Pruebas CRM Comisiones** | `node test/test-crm-commission.cjs` | **PASS (exit 0)** | `TODAS LAS PRUEBAS DE ACEPTACIÓN DEL CRM PASARON EXITOSAMENTE (100%)` (6/6) | Valida desglose Hitos A/B/C, retención 90d, `toWaPhone` y anti-XSS. |
| **Contrato Carta de Cortesía** | `node test/test-night-menu-approval.cjs` | **PASS (exit 0)** | `OK: contrato de Carta de Cortesía + autorización Superadmin verificado.` | Contrato estático de `night-menu.ts`. |
| **Benchmark `mem-rr-v2`** | `node src/mem-rr-v2/bench.ts` | **PASS (exit 0)** | `✅ BENCH OK — todas las aserciones pasaron` (bipartito 1.0 ms; general 10.0 ms) | Prueba módulo puro, no la integración en `host-admin.ts` ni Firestore. |
| **Emulator KYC Tests** | `npm run test:kyc-emulator` | **NO EJECUTADO** | Requiere emulador Firestore levantado (`npm run emulator:start`) y Java Runtime | No se levantó daemon de emulador en esta auditoría; pendiente como gate CI/local. |
| **Pruebas Endpoints Vercel** | N/A | **NO EJECUTADO** | No existe ningún script de prueba para `functions-vercel/api/*.js` | Requiere crear suite unitaria/integración con mocks de `firebase-admin` y HTTP. |
| **Pruebas E2E UI (Playwright)** | N/A | **NO EJECUTADO** | Playwright no está en `devDependencies` (Issue #8) | Requiere instalar Playwright y definir flujos críticos (waitlist, reserva, check-in, rondas). |

---

## 11. Evaluación del Algoritmo de Matching (Frente A5)

- **Módulo puro (`src/mem-rr-v2/`):** Matemáticamente sólido y rápido (`bench.ts` PASS: 0 discrepancias contra fuerza bruta en 400 casos bipartitos y 200 casos DP exactos; 1.0 ms en 12+12×9; 10.0 ms en general 20×6).
- **Problemas encontrados (sin modificar código, solo documentados):**
  1. **Integración en `src/host-admin.ts:1604-1619`:** Divide `profiles` por la mitad (`slice(0, n)` y `slice(n)`) sin agrupar por género/orientación; en eventos heterosexuales, el orden de llegada puede provocar parejas incompatibles o infactibilidad prematura. Además, toma todos los `event.participants` sin filtrar `checkedIn === true` y hardcodea `delta: 0` (ignorando `tableSize: 4`, `general: true` y `room`).
  2. **Código muerto engañoso (`src/bar.ts`):** `bar.ts:418-423` no persiste `currentRound` en Firestore (a diferencia de `host-admin.ts:1688` que sí lo persiste). Mantener `bar.ts` en el repo induce a errores de mantenimiento.
  3. **Edge cases del motor (`src/mem-rr-v2/engine.ts`):**
     - `buildTable4Night` (`L59-148`) ignora `alreadyMet`, `blockedPair` y `compatibilityOk`.
     - `buildGeneralNight` (`L291-332`) no maneja $n$ impar (`dpPerfectMatching` retorna `feasible: false` y 0 mesas en toda la noche).
     - `consumptionPropensity` (`types.ts:19`) y `NightParams.seed` (`types.ts:132`) no se utilizan en `weights.ts`/`general.ts`.
  4. **Historial (`src/mem-rr-history.ts`):** `loadFor()` ejecuta $O(N^2)$ `getDoc()` secuenciales (380 lecturas para 20 personas); `recordPairs()` escribe solo unidireccional; `match: true` nunca se actualiza tras el matching mutuo (dejando muerto el descuento `×0.3` de `weights.ts:64`).
  5. **Entrega post-evento rota:** `process-matches.js` y `DB.processEventMatches()` escriben `users/{uid}.matches`, pero `src/client.ts:1618-1620` renderiza la vista "Day After" desde `user.postEventState` (que nunca se genera), y el chat (`client.ts:1595`) solo guarda en el propio documento del remitente.

---

## 12. Evaluación Operativa y de Producto (Frente A6)

| Área Operativa | Existe en Código Hoy | Solo Propuesta Operativa / Vacío para Piloto |
|---|---|---|
| **1. Eventos piloto & Club Fundador 100** | Waitlist en `landing.html`; `DB.assignFounderNumber()` (roto y sin llamadores). | Corte automático en 100, secuencias WhatsApp 1:1, revelación secreta T-48h, kit físico (`KIT_BIENVENIDA_CLUB_FUNDADOR_100.md`). |
| **2. Lugares y anfitriones** | `HostAdmin` (`host-admin.ts`), `venues-panel.ts`, `network.ts`, `night-menu.ts`. | Coordenadas reales en `network.ts`, unificación de costos de barra (`$22.000` vs `$22.500`), playbook 90d de Scouts (manual). |
| **3. Capacidad y paridad** | Edición manual de `event.tables`. | Sin límite duro de aforo ni control de paridad 50/50 género/cohorte en `DB.joinEvent()` ni en `wompi-webhook.js`. |
| **4. Reservas** | `joinEvent()`, `getBookingsForEvent()`, `subscribeToBookings()`. | Sin vencimiento de 48 h, sin promoción automática de waitlist, sin reprogramación T-24h anti-no-show. |
| **5. Pagos** | Widget Wompi + webhook SHA-256 + fallback Nequi. | Wompi bloqueado por CSP + `firestore.rules` + bug de `eventId` con guiones; falta `public/nequi-qr.png`; precios inconsistentes (`$45k` / `$65k` / `$75k`). |
| **6. Check-in** | QR (`CHECKIN:${uid}`) + ingreso manual en `host-admin.ts`. | No dispara `assignFounderNumber()`; no filtra rotación por `checkedIn === true`. |
| **7. Seguridad de participantes** | KYC gated (`kycEnabledForRealUsers: false`), `emergencyContact` en perfil, `PrivacyPolicy.detectProhibitedContact()`. | Sin botón SOS ni visibilidad de contacto de emergencia para el Host; filtro anti-leak solo cliente; 7 ítems legales pendientes de revisión por abogado (`PAQUETE_PRE_REVISION_LEGAL_ABOGADO.md`). |
| **8. Liquidaciones B2B** | `RondaB2BEngine` validado en simulación + `treasury-panel.ts` (RUT/PILA). | `RondaB2BEngine` no conectado a producción ni a APIs; liquidación sigue en modo prueba manual. |
| **9. Experiencia del cliente** | Vista de evento, votación secreta, pasaporte QR, baja ARCO. | `mesa 12` hardcodeada (`client.ts:1209`), entrega "Day After" desconectada (`postEventState`), chat bidireccional real inexistente, cupón -25% sin uso. |
| **10. Experiencia del anfitrión** | Consola `HostAdmin` con check-in, rondas v2, carta de cortesía, cancelación en lote. | Riesgo de emparejamiento inválido por `slice` ciego en `buildV2Plan()` y conteo de matches en `0` tras `process-matches.js`. |

---

## 13. Riesgos y Bloqueos Priorizados

### Bloqueos (impiden avanzar a Sprint 1 / Piloto)
1. **[P0] Build y TypeScript rotos en `src/superadmin.ts:616-696`:** Impide compilar o pasar CI.
2. **[P0] Índice staged sucio en `main` (14 archivos mezclados + `ruta.txt`):** Riesgo de commits contaminados o pérdida de trazabilidad entre B2C y paneles.
3. **[P0] AuthZ bypass + crash 500 en `mint-nft.js` y `process-matches.js` (`A1-01`, `A1-02`):** Vulnerabilidad crítica en endpoints privilegiados.
4. **[P0] Bloqueo end-to-end de pagos Wompi (`A1-03`, `A1-04`, `A1-07`) y falta de `public/nequi-qr.png`:** Impide cobrar boletos reales en producción.
5. **[P0] Pipeline de rotación y post-evento incompleto (`host-admin.ts:1604`, `process-matches.js` ↔ `client.ts:1618`):** Impide operar una noche real con entrega automática de matches.

### Riesgos Potenciales (requieren verificación externa/entorno)
- Estado real de variables de entorno en Vercel (`WOMPI_EVENTS_SECRET`, `FIREBASE_SERVICE_ACCOUNT`, `POLYGON_RPC`, `RELAYER_PRIVATE_KEY`, `WHATSAPP_APP_SECRET`).
- Estado de facturación Firebase Blaze y cuotas de Vercel (PRs #1–#5 muestran fallos de Vercel por `build-rate-limit`).
- Cumplimiento legal pendiente de firma de abogado externo (7 puntos de `docs/PAQUETE_PRE_REVISION_LEGAL_ABOGADO.md`).

---

## 14. Dependencias entre Tareas

```mermaid
flowchart TD
  S101["S1-01: Reparar superadmin.ts:616 + limpiar staging main"] --> S102["S1-02: Blindar mint-nft.js y process-matches.js (A1-01/02)"]
  S101 --> S103["S1-03: Desbloquear pagos Wompi (CSP + Rules + Webhook + Nequi QR)"]
  S101 --> S104["S1-04: Endurecer Firestore Rules (isMasterAdmin, isAdmin, chats)"]
  S102 --> S106["S1-06: Conectar entrega post-evento (process-matches -> client.ts)"]
  S101 --> S105["S1-05: Corregir partición A/B y filtro checkedIn en host-admin.ts"]
  S104 --> S107["S1-07: Mover Club Fundador 100 a serverless + corregir landing.html"]
  S101 --> S108["S1-08: Reemplazar stubs superadmin, partners y network"]
  S104 --> S109["S1-09: Seguridad /invest y KYC SuperAdmin (PRs #3/#4/#12)"]
  S102 --> S110["S1-10: WhatsApp HMAC, CORS, tests serverless y Playwright (Issue #8)"]
  S103 --> S110
```

---

## 15. Backlog Priorizado (PRs Independientes)

| ID | Título | Problema que resuelve | Objetivo | Archivos / Módulos | Responsable | Dependencias | Prioridad | Criterios de aceptación verificables | Pruebas requeridas | Riesgo |
|---|---|---|---|---|---|---|---|---|---|---|
| **S1-01** | Reparar sintaxis en `superadmin.ts` y sanear staging de `main` | `tsc --noEmit` y `vite build` fallan por bloque huérfano en L616-696; `ruta.txt` vacío y cambios mezclados en `main`. | Restaurar build verde en rama limpia y separar trabajo B2C vs paneles. | `src/superadmin.ts`, `ruta.txt` | Cline | Ninguna | **P0** | `npx tsc --noEmit` exit 0; `npx vite build` exit 0; `git status` sin archivos residuales. | `tsc --noEmit`, `vite build`, `check:html` | Bajo |
| **S1-02** | Corregir AuthZ `venueId`, `fail(res, err)` y contratos en `mint-nft.js` y `process-matches.js` | `A1-01`, `A1-02`: bypass de `venueId`, crash 500 en `fail(err)`, payload roto en `nft-utils.ts` y falta de `matchedPairsCount`. | Blindar autorización por venue, corregir respuestas HTTP y alinear contratos frontend/backend. | `functions-vercel/api/{mint-nft,process-matches,_lib}.js`, `src/nft-utils.ts`, `src/api-client.ts` | Cline | S1-01 | **P0** | `admin` de otro venue recibe 403; `process-matches` retorna `{ success, matchedPairsCount }`; `mint-nft` acepta payload de `nft-utils.ts`; `POST` obligatorio (405 en GET). | Nuevos unit tests Node para ambos endpoints | Medio |
| **S1-03** | Desbloquear pagos Wompi y completar fallback Nequi | `A1-03`, `A1-04`, `A1-07`: CSP bloquea widget, rules bloquean `paymentMethod: 'wompi'`, webhook trunca `eventId` con guiones y falta `public/nequi-qr.png`. | Permitir checkout Wompi y webhook seguro de extremo a extremo + QR Nequi válido. | `firebase.json`, `firestore.rules`, `functions-vercel/api/wompi-webhook.js`, `src/payment.ts`, `public/nequi-qr.png` | Cline | S1-01 | **P0** | CSP incluye `checkout.wompi.co` en `script-src`/`frame-src`; webhook valida `eventId` con guiones y falla cerrado si `!eventDoc.exists`; idempotencia sobre `transactions/{tx.id}` con `timingSafeEqual`; `public/nequi-qr.png` existe. | Unit tests webhook (idempotencia, underpayment, guiones) + `check:html` | Alto |
| **S1-04** | Endurecer `firestore.rules` (`isMasterAdmin`, `isAdmin`, `chats`, `churn_surveys`) | `A1-05`, `A1-06`, `A1-13`: `email_verified` faltante en `isMasterAdmin`, `isAdmin` sin bloqueo de `isVerified`, chats sin límite 72 h ni inmutabilidad. | Cerrar brechas de escalamiento y abuso en reglas Firestore. | `firestore.rules`, `src/firebase-config.ts`, `src/auth.ts` | Cline | S1-01 | **P0** | `isMasterAdmin()` exige `email_verified == true`; `isAdmin()` no puede mutar `isVerified`; `chats` limita `expiresAt <= 72h` e inmutabiliza `participants`/`expiresAt`; puerto emulador unificado a `5001`. | `npm run test:kyc-emulator` + nuevos casos de reglas en emulador | Medio |
| **S1-05** | Corregir integración `mem-rr-v2` en `host-admin.ts` y retirar `src/bar.ts` muerto | `host-admin.ts:1604` divide `sideA`/`sideB` sin género/orientación ni filtro `checkedIn`; `bar.ts` confunde docs/agentes. | Garantizar rotaciones válidas en sala real y eliminar código huérfano. | `src/host-admin.ts`, `src/bar.ts`, `docs/index.md`, `AGENTS.md` | DeepSeek Harness + Cline | S1-01 | **P1** | `buildV2Plan()` filtra `checkedIn === true` y particiona por género/orientación (o usa `general: true`); `src/bar.ts` archivado/eliminado tras confirmar 0 imports. | `node src/mem-rr-v2/bench.ts` + unit test de partición en `host-admin` | Medio |
| **S1-06** | Conectar entrega post-evento (`process-matches` → `client.ts`) y corregir `mesa 12` | `client.ts:1618` lee `postEventState` que nadie puebla; `client.ts:1209` hardcodea `mesa 12`; `match: true` no se graba en `encounters`. | Entregar matches mutuos reales al cliente y sincronizar mesa real desde Firestore. | `functions-vercel/api/process-matches.js`, `src/client.ts`, `src/mem-rr-history.ts` | Cline | S1-02 | **P1** | Al cerrar sala, `client.ts` muestra matches mutuos reales desde Firestore y mesa asignada real (no `mesa 12` fija). | Test de integración post-evento + verificación en navegador | Medio |
| **S1-07** | Mover Club Fundador 100 a endpoint serverless y alinear `landing.html` | `assignFounderNumber` en `src/db.ts` está roto en SDK v12, sin reglas ni llamador; `landing.html` tiene bug DOM (`#waitlist-modal` L1873) y links/badges inconsistentes. | Garantizar asignación atómica 001–100 en servidor al check-in y landing B2C sin bugs. | `functions-vercel/api/` (nuevo endpoint o hook), `src/db.ts`, `landing.html` | Cline | S1-04 | **P1** | Transacción Admin SDK asigna 001–100 sin duplicados; `#modal-founder-welcome` fuera de `#waitlist-modal`; links y copy LinkedIn consistentes. | Unit test concurrencia 001–100 + `check:html` + inspección DOM | Medio |
| **S1-08** | Reemplazar stubs y fallbacks engañosos en `superadmin.ts`, `partners.html` y `network.ts` | Guardado falso en `superadmin.ts:1361`, waitlist/KPIs estáticos, `partners.html` fire-and-forget, coordenadas aleatorias en `network.ts:218`. | Eliminar falsos positivos de éxito y datos ficticios en paneles operativos. | `src/superadmin.ts`, `partners.html`, `src/network.ts` | Cline | S1-01 | **P1** | `partners.html` hace `await` y muestra error si falla Firestore; `superadmin.ts` persiste o deshabilita explícitamente settings sin mentir; `network.ts` requiere coordenadas válidas. | `tsc --noEmit`, `vite build`, pruebas manuales/E2E | Bajo |
| **S1-09** | Consolidar seguridad de portal `/invest` y KYC SuperAdmin (triage PRs #3, #4, #12) | `A1-09`, `A1-12`: PINs hardcodeados en `invest.html` y `/api/verify-kyc` sin usar por `KycPanel`. | Cerrar PRs de seguridad abiertos sin conflictos y conectar `KycPanel` a `/api/verify-kyc`. | `invest.html`, `src/panels/kyc-panel.ts`, `functions-vercel/api/verify-kyc.js`, `firestore.rules` | Cline + A0 | S1-04 | **P1** | Cero PINs hardcodeados en `invest.html`; `KycPanel` consume `/api/verify-kyc`; PRs #3/#4/#12 resueltos o cerrados. | `test:kyc-review`, `test:kyc-emulator`, test HTTP `verify-kyc` | Medio |
| **S1-10** | Endurecer `whatsapp-webhook.js`, CORS y crear suite de tests serverless + Playwright (Issue #8) | `A1-08`, `A1-11`: HMAC sobre `JSON.stringify`, CORS `*`, 0 tests serverless y Playwright ausente. | Cubrir endpoints Vercel con tests automatizados y establecer gate E2E mínimo. | `functions-vercel/api/*.js`, `package.json`, `test/` | Cline | S1-02, S1-03 | **P2** | HMAC sobre raw body + `timingSafeEqual`; CORS restringido; `npm run test:api` en verde; Playwright configurado tras aprobación de dependencia. | Suite API + smoke E2E | Bajo |

---

## 16. Recomendación para el Siguiente Sprint

**Veredicto oficial: `SPRINT 0 BLOQUEADO`.**

**Justificación basada en evidencias:**
1. El árbol de trabajo actual en `main` **no compila** (`npx tsc --noEmit` y `npx vite build` fallan en `src/superadmin.ts:616:133`).
2. Existen **14 archivos staged mezclados** en `main` (incluyendo `ruta.txt` vacío y `assignFounderNumber` con API inexistente en Firebase v12).
3. Existen **2 vulnerabilidades críticas confirmadas** (`A1-01`, `A1-02`) y **5 altas** (`A1-03` a `A1-07`) que bloquean pagos Wompi y exponen operaciones cross-venue.
4. Hay **8 PRs abiertos** (varios con checks de Vercel fallidos por `build-rate-limit`) cuya prioridad y solapamiento con `66f6ed0` requieren decisión antes de abrir desarrollo paralelo.

**Secuencia recomendada de desbloqueo inmediato (Pre-Sprint 1):**
1. Aprobar la limpieza del índice staged de `main` y ejecutar **`S1-01`** en rama dedicada para restaurar `tsc` y `vite build` en verde.
2. Ejecutar en paralelo **`S1-02`**, **`S1-03`** y **`S1-04`** (seguridad crítica, contratos serverless y desbloqueo de pagos).
3. Continuar con **`S1-05`** y **`S1-06`** (operación real de sala y entrega post-evento) antes del primer evento piloto.

---

## 17. Evidencias y Referencias

- **Repositorio y Git:** `HEAD = 66f6ed069ebe497cd2e7ee2efb35c8a0fa5c6267` en rama `main`; `git status --porcelain` (14 staged); `git diff --cached --stat`.
- **GitHub:** Issues `#8`, `#9`, `#10`, `#11`, `#14`; PRs `#1`, `#2`, `#3`, `#4`, `#5`, `#6`, `#7` (merged), `#12`, `#13`.
- **Archivos clave auditados:**
  - `AGENTS.md`, `docs/index.md`, `docs/HISTORIAL_INTERACCIONES.md`, `IMPLEMENTATION_SUMMARY.md`, `package.json`, `firebase.json`, `firestore.rules`.
  - `functions-vercel/api/{_lib,wompi-webhook,mint-nft,process-matches,verify-kyc,whatsapp-webhook}.js`.
  - `src/{app,auth,db,dialog,payment,api-client,nft-utils,host-admin,bar,superadmin,network,territorial,crm,commissions,verification,firebase-config,mem-rr-history,b2b-engine}.ts`, `src/panels/{venues-panel,kyc-panel,treasury-panel}.ts`, `src/mem-rr-v2/*`.
  - `landing.html`, `partners.html`, `invest.html`, `index.html` (grep), `src/client.ts` (grep).
- **Comandos ejecutados y verificados en esta auditoría:** `npx tsc --noEmit` (FAIL), `npx vite build` (FAIL), `npm run check:html` (PASS), `npm test` (PASS), `npm run test:b2b` (PASS), `node test/test-crm-commission.cjs` (PASS), `node test/test-night-menu-approval.cjs` (PASS), `node src/mem-rr-v2/bench.ts` (PASS), `gh pr list`, `gh issue list`, `firebase --version` (`15.38.1`).
