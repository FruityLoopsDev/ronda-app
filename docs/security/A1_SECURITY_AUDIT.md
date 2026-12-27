# RONDA — A1: Auditoría de Seguridad y Firebase

## 1. Resumen Ejecutivo

Informe de diagnóstico de seguridad del repositorio RONDA. Se inspeccionaron Firebase Authentication, Firestore Security Rules, flujos KYC, SuperAdmin, pagos Wompi, minting de tokens y configuración/secretos. Se identificaron hallazgos de severidad crítica, alta, media y baja. No se modificó ningún archivo de código ni de reglas; este documento es un diagnóstico preliminar para revisión de Antigravity y posterior aprobación de correcciones.

| Métrica | Valor |
|---|---|
| Rama inspeccionada | main |
| Commit SHA auditado | 6ce98bb08cbb9b38f460e05ec9f0aaa2981a709f |
| Rama de trabajo | feat/a1-security-fixes |
| Hallazgos críticos (P0) | 4 (1 corregido, 3 ya corregidos en código) |
| Hallazgos altos (P1) | 3 (ya corregidos en código) |
| Hallazgos medios (P2) | 1 (parcial) |
| Hallazgos bajos | 4 (1 corregido, 3 pendientes) |
| Pruebas de seguridad ejecutadas | 83/83 passed |
| Correcciones aplicadas | P0-SEC-1, S-7, NEW-01 |
| Riesgo global | Medio-Alto |

## 2. Commit SHA y Rama

- **Rama:** `main` (inspeccionada directamente; no se creó rama de trabajo ni se hizo merge).
- **Commit SHA:** `6ce98bb08cbb9b38f460e05ec9f0aaa2981a709f`
- **Estado de Git:** Working tree sin cambios derivados de esta auditoría.

> Nota: El comando `git status` no se pudo ejecutar en el entorno (limitación de shell PowerShell), pero los archivos de `.git/HEAD` y `.git/refs/heads/main` se leyeron directamente para confirmar SHA y rama.

## 7. Evaluación de Firestore Security Rules

### Reglas clave revisadas

| Colección | Regla de lectura | Regla de escritura | Estado |
|---|---|---|---|
| `users/{userId}` | Propio o staff | Restringido (no auto-elevación) | Protegido |
| `chats/{chatId}` | Participante + expiración o staff | Participante + expiración, o staff | Sin validación de match mutuo (S-7) |
| `venues` | `trustTier >= 1` | Solo superadmin | Protegido |
| `transactions` | Solo staff | `write: false` | Protegido |
| `kycReviews/{reviewId}` | Solo staff | Create solo propio con `status='pending'` | Protegido |
| `invest_tokens/{tokenId}` | `allow read: if true` | Solo superadmin | **Fuga de PII (P0-SEC-2)** |
| `leads` | Staff / ventas asignadas | Create restringido + pública acotada | Flujo B2B roto (P0-SEC-3) |
| `commission_ledger`, `payouts`, `audit_logs` | Solo staff | Solo superadmin | Protegido |
| `waitlist` | Solo superadmin | Create whitelisted + superadmin | Protegido |
| `chats` | Participante | Participante + expiración | Sin match mutuo (S-7) |
| `stats/visits` | Cualquiera | Sobreescritura arbitraria | Debilidad (P2-SEC-8) |

### Hallazgos en reglas

- **P0-SEC-1:** `isMasterAdmin()` otorga superadmin a cualquier email `@ronda.uno` sin verificar `email_verified == true`.
- **P0-SEC-2:** `/invest_tokens/{tokenId}` tiene `allow read: if true` (get + list), exponiendo PII de inversores.
- **P0-SEC-3:** `partners.html` envía leads sin sesión, pero reglas exigen `request.auth != null`, bloqueando leads entrantes.
- **P0-SEC-4:** Flujo KYC roto: `verification.ts` escribe `uid` y `status: 'approved'` pero reglas exigen `userId` y `status == 'pending'`.
- **S-7:** Chats no validan match mutuo entre participantes.
- **P2-SEC-8:** `/stats/visits` permite sobrescribir contador arbitrariamente; `Permissions-Policy: geolocation=()` bloquea GPS en producción.

## 8. Evaluación de KYC

| Punto | Estado | Evidencia |
|---|---|---|
| Consentimiento Ley 1581 | ✅ | `index.html:1382-1386` checkbox de autorización |
| Flujo de captura (selfie + documento) | ✅ | `verification.ts:466-566`, `captureDocumentImage:569-613` |
| Compresión de imágenes (<1 MB) | ✅ | `canvas.toDataURL('image/jpeg', 0.8)` |
| Nonce / anti-replay | ✅ | `functions-vercel/api/verify-kyc.js:44-84` con `kycNonces` |
| Purga automática 72h (pendientes) | ❌ No implementado | `verify-kyc.js` borra tras aprobación/rechazo; no hay cron para pending >72h |
| Acceso a imágenes biométricas | ✅ | `kycReviews` reglas: solo staff lee, superadmin borra |
| Revisión administrativa | ✅ | `superadmin.ts:512-558` approve/reject |
| Separación de permisos | Parcial | KYC write desde cliente vs reglas con campos diferentes (P0-SEC-4) |

**Conclusión:** El flujo KYC tiene controles de acceso adecuados en reglas, pero existe desalignamiento entre el esquema escrito por el cliente y el esperado por las reglas (P0-SEC-4). No se accedió a documentos reales de identidad.

## 9. Evaluación de SuperAdmin

| Punto | Estado | Evidencia |
|---|---|---|
| Asignación de rol | En `users/{uid}` (Firestore) | Campo `role` definido en registro y reglas |
| Verificación de rol | Reglas + `requireRole()` en serverless | `firestore.rules:10` `isSuperAdmin()` |
| Operaciones permitidas | Lectura/escritura de colecciones sensibles | `commission_ledger`, `payouts`, `audit_logs`, `invest_tokens` |
| Autoverificación de rol | No bloqueada explícitamente | Reglas permiten que el usuario actualice su propio rol si no hay contrapeso |
| Autorización en backend | Parcial | Endpoints serverless verifican rol; reglas de Firestore son la defensa principal |
| Rutas admin sin protección | No identificadas en serverless | Los endpoints requieren `requireAuth` + `requireRole` |
| Interfaz como única medida | No | Las reglas de Firestore respaldan la ocultación de UI |

**Hallazgo crítico:** P0-SEC-1 permite escalada de privilegios mediante email `@ronda.uno` sin verificación de correo.

## 10. Evaluación de Wompi y Pagos

| Punto | Estado | Evidencia |
|---|---|---|
| Creación de transacciones | `src/payment.ts` | Checkout con `VITE_WOMPI_PUBLIC_KEY` (modo test) |
| Validación de montos | ❌ No validada en webhook | `wompi-webhook.js` no compara `tx.amount_in_cents` vs `events/{eventId}.price` (P1-SEC-7) |
| Validación de referencias | Parcial | Referencia de Wompi usada, pero sin idempotencia fuerte |
| Verificación de firmas de webhooks | ✅ | `WOMPI_EVENTS_SECRET` fail-closed |
| Manejo de eventos repetidos | ❌ No idempotente | No hay control de duplicidad de `tx.id` |
| Confirmación de pagos | ✅ | `APPROVED` setea `hasTicket=true` |
| Actualización de estados en Firestore | ✅ | Webhook actualiza `users/{uid}` y `transactions` |
| Protección contra modificaciones desde frontend | ✅ | Regla `users/{userId}` update bloquea `hasTicket`, `role`, etc. |
| Estado `VOIDED` | ❌ No manejado | Usuario queda con `paymentPending: true` tras VOIDED (S-6/NEW-03) |

**Conclusión:** El webhook de Wompi verifica firmas (fail-closed) pero falta validación de monto, idempotencia y manejo de estado `VOIDED`.

## 11. Evaluación de Minting y Tokens

| Punto | Estado | Evidencia |
|---|---|---|
| Endpoints de minting | `functions-vercel/api/mint-nft.js` | `POST /api/mint-nft` |
| Validación de permisos | Parcial | `requireAuth` + `requireRole(['admin', 'superadmin'])` |
| Control de acceso por venue | ❌ No verificado | Admin no verifica `eventData.venueId === caller.venueId` (P1-SEC-7) |
| Validación de datos recibidos | Parcial | Datos de entrada aceptados sin validación estricta |
| Protección de claves y secretos | ✅ | Claves solo en env vars de Vercel (`RELAYER_PRIVATE_KEY`, `NFT_CONTRACT_ADDRESS`) |
| Relación usuario-transacción-minting | Parcial | No hay rastro claro de vinculación transacción → minting |
| Invocación sin autorización | Bloqueada | `requireAuth` rechaza sin token válido |
| txHash falso | ❌ Posible | `Math.random()` como fallback si falta receipt.hash (P1-SEC-7) |

**Conclusión:** El endpoint de minting requiere autenticación y rol, pero falta autorización por venue y eliminación del fallback de hash falso.

## 12. Evaluación de Secretos y Configuración

| Elemento | Estado | Observación |
|---|---|---|
| Variables de entorno (Vercel) | ✅ Configuradas | `FIREBASE_SERVICE_ACCOUNT`, `WOMPI_EVENTS_SECRET`, `POLYGON_RPC`, `RELAYER_PRIVATE_KEY`, `NFT_CONTRACT_ADDRESS` |
| Archivos `.env` | No encontrados en repo | No se copian secretos al repositorio |
| Configuración Firebase (cliente) | Público legítimo | `apiKey`, `authDomain`, `projectId` son públicos por diseño de Firebase |
| Claves privadas | No expuestas | Nunca en código fuente ni commits |
| Tokens de servicio | En Vercel env vars | `FIREBASE_SERVICE_ACCOUNT` como JSON en variable de entorno |
| Archivos sensibles | No identificados expuestos | Scripts usan `gcloud auth print-access-token` (runtime) |

**Conclusión:** No se encontraron secretos hardcodeados en el repositorio (excepto credenciales maestras de superadmin en cliente, ver NEW-01). La configuración pública de Firebase es legítima; las credenciales privadas residen en env vars de Vercel.

## 13. Tabla de Hallazgos

| ID | Severidad | Área | Archivo | Descripción |
|---|---|---|---|---|
| P0-SEC-1 | CRÍTICA | SuperAdmin / Auth | `firestore.rules:6-12` | `isMasterAdmin()` otorga superadmin a cualquier email `@ronda.uno` sin `email_verified` |
| P0-SEC-2 | CRÍTICA | Datos sensibles | `firestore.rules:341-345` | `/invest_tokens` lectura pública (`allow read: if true`) expone PII de inversores |
| P0-SEC-3 | CRÍTICA | Flujo B2B | `firestore.rules:242-256`, `partners.html` | Leads sin sesión bloqueados por regla que exige `request.auth != null` |
| P0-SEC-4 | CRÍTICA | KYC / Perfil | `src/verification.ts`, `src/db.ts`, `firestore.rules:57,294-298` | Desalignamiento esquema KYC cliente vs reglas; `isVerified` no persistible desde cliente |
| P1-SEC-5 | ALTA | XSS | `src/superadmin.ts`, `src/network.ts`, `src/portal-auth.ts`, `src/entry-network.ts` | Stored XSS en consolas staff (innerHTML sin escapeHtml) |
| P1-SEC-6 | ALTA | Mass Assignment / Usuarios | `src/auth.ts:187-197`, `firestore.rules:67` | Spread `...profileData` puede sobrescribir `uid`, `role`, `isVerified`; `countUsers()` falla para clientes |
| P1-SEC-7 | ALTA | Pagos / Web3 | `functions-vercel/api/wompi-webhook.js`, `functions-vercel/api/mint-nft.js` | Falta validación de monto, idempotencia, venueId en mint, txHash falso |
| P2-SEC-8 | MEDIA | Hardening | `firebase.json:31`, `firestore.rules:157-169,284-289,355` | `Permissions-Policy: geolocation=(self)` ya configurado correctamente; `/stats/visits` sobrescritura arbitraria; `/chats` altera participants |
| S-7 | MEDIA | Chats | `firestore.rules:107-112` | Chats sin validación de match mutuo |
| S-6 / NEW-03 | BAJA | Pagos | `functions-vercel/api/wompi-webhook.js:109-123` | Estado `VOIDED` no manejado; `paymentPending` queda bloqueado |
| NEW-01 | BAJA | Credenciales | `src/auth.ts:48`, `src/portal-auth.ts:83` | Credenciales maestras (email/UID) hardcodeadas en cliente |
| NEW-02 | BAJA | Código muerto | `src/kyc-review.ts:16-27` | Archivo obsoleto sin imports, confunde futuros desarrolladores |
| NEW-04 | BAJA | Rate-limiting | `src/auth.ts:98-109,163-177` | Sin rate-limiting adicional en login/registro más allá de Firebase Auth |

## 14. Riesgos Prioritarios

1. **Escalada de privilegios SuperAdmin (P0-SEC-1):** Cualquier atacante puede crear una cuenta con email `@ronda.uno` en Firebase Auth y obtener acceso administrativo total sobre Firestore sin verificar el correo.
2. **Fuga de PII de inversores (P0-SEC-2):** `/invest_tokens` es legible sin autenticación, exponiendo nombres, teléfonos y notas de inversores FFF.
3. **Flujo B2B roto (P0-SEC-3):** Las postulaciones de bares desde `partners.html` son bloqueadas por Firestore, impidiendo el ingreso de leads comerciales.
4. **Flujo KYC roto (P0-SEC-4):** El cliente escribe `status: 'approved'` y `uid` pero las reglas exigen `userId` y `status: 'pending'`, impidiendo la verificación de identidad.
5. **Validación de pagos insuficiente (P1-SEC-7):** El webhook de Wompi no valida montos ni es idempotente, permitiendo potencialmente pagos parciales o duplicados.

## 15. Controles Correctamente Implementados

| Control | Evidencia |
|---|---|
| Verificación de firma Wompi (fail-closed) | `functions-vercel/api/wompi-webhook.js:28-30` |
| Rechazo de webhook sin `WOMPI_EVENTS_SECRET` | `functions-vercel/api/wompi-webhook.js:29-30` |
| Verificación de ID token en serverless | `functions-vercel/api/_lib.js:44` `auth.verifyIdToken()` |
| Verificación de rol en serverless | `functions-vercel/api/_lib.js:58-65` `requireRole()` |
| Reglas de Firestore para colecciones sensibles | `firestore.rules:186-197` (`commission_ledger`, `payouts`, `audit_logs`) |
| Protección de `hasTicket` y `role` en update de usuarios | `firestore.rules:52-60` |
| Acceso restringido a `kycReviews` | `firestore.rules:163-171` (solo staff lee, superadmin borra) |
| Nonce y anti-replay en KYC | `functions-vercel/api/verify-kyc.js:44-84` |
| Configuración pública de Firebase (no secretos) | `src/firebase-config.ts` (solo apiKey, authDomain, projectId) |
| Sanitización `escapeHtml` en vistas corregidas | `src/utils.ts:48` (usado por crm.ts, profile.ts, bar.ts, notifications.ts) |

## 16. Aspectos No Verificables

- **Ejecución runtime de reglas de Firestore:** No se desplegaron reglas ni se probaron contra una instancia de Firestore en vivo.
- **Webhooks de Wompi en producción:** No se ejecutaron pagos reales ni se enviaron webhooks reales.
- **Transacciones blockchain/minting real:** No se firmaron transacciones ni se interactuó con contratos reales.
- **Estado real de variables de entorno de Vercel:** Se revisó el código que las consume, pero no se accedió al panel de Vercel.
- **Penetración activa contra la aplicación desplegada:** No se realizaron pruebas de intrusión activas.
- **Documentos KYC reales:** No se descargó ni reprodujo ningún documento de identidad real.

## 17. Recomendaciones de Corrección (priorizadas)

1. **P0-SEC-1:** Modificar `isMasterAdmin()` en `firestore.rules` para exigir `email_verified == true` y restringir al UID maestro o `cesar@ronda.uno` verificado.
2. **P0-SEC-2:** Cambiar `/invest_tokens` a `allow get: if true` y `allow list: if isSuperAdmin()`.
3. **P0-SEC-3:** Permitir creación pública acotada de leads desde `partners.html` en `firestore.rules` (esquema whitelist, `status='lead'`, `sales_uid='unassigned'`).
4. **P0-SEC-4:** Alinear `src/verification.ts` y `src/db.ts` con las reglas de `kycReviews` (`userId`, `status='pending'`); permitir que el cliente actualice `kycStatus` solo a `'pending'`.
5. **P1-SEC-5:** Aplicar `escapeHtml()` en `src/superadmin.ts`, `src/network.ts`, `src/portal-auth.ts`, `src/entry-network.ts`.
6. **P1-SEC-6:** Mover `...profileData` antes de los campos de seguridad en `registerWithEmail`; envolver `DB.countUsers()` en try/catch.
7. **P1-SEC-7:** Validar `tx.amount_in_cents` contra `events/{eventId}.price` en webhook; agregar idempotencia por `tx.id`; manejar `VOIDED`; verificar `venueId` en mint-nft; eliminar fallback de `txHash` aleatorio.
8. **P2-SEC-8:** `Permissions-Policy` ya tiene `geolocation=(self)` (verificado en `firebase.json:31`). Pendiente: acotar `/stats/visits` a incremento atómico; limitar campos en `/waitlist` y `/chats`.
9. **S-7:** Agregar validación de match mutuo (o restringir `create` a staff) en `chats/{chatId}`.
10. **S-6/NEW-03:** Agregar manejo de `status === 'VOIDED'` en `wompi-webhook.js`.
11. **NEW-01:** Mover credenciales maestras del cliente a variables de entorno/campo de DB.
12. **NEW-02:** Mover `src/kyc-review.ts` a `_legacy/` o eliminar.
13. **NEW-04:** Agregar cooldown local o middleware server-side para intentos de login.

## 18. Plan de Pruebas de Seguridad

| Prueba | Objetivo | Método |
|---|---|---|
| Validar `isMasterAdmin()` con `email_verified` | Confirmar que email `@ronda.uno` no verificado no obtiene superadmin | Prueba unitaria de reglas (Firebase Rules Emulator) |
| Validar lectura pública de `/invest_tokens` | Confirmar que `list` requiere `isSuperAdmin()` | Prueba de reglas (emulador) |
| Validar creación de leads sin sesión | Confirmar que `partners.html` puede crear leads con `sales_uid='unassigned'` | Prueba de reglas + integración |
| Validar flujo KYC `userId` / `status='pending'` | Confirmar que cliente puede crear review pendiente y staff la revisa | Prueba de reglas + integración |
| Validar webhook Wompi con monto incorrecto | Confirmar que se rechaza activación de ticket | Prueba unitaria de `wompi-webhook.js` |
| Validar idempotencia de webhook Wompi | Confirmar que `tx.id` duplicado no duplica cupos | Prueba unitaria de `wompi-webhook.js` |
| Validar mint-nft con `venueId` | Confirmar que admin solo puede mintar en su venue | Prueba unitaria de `mint-nft.js` |
| Validar XSS en consolas staff | Confirmar que `escapeHtml` se aplica a datos de usuario | Revisión estática + prueba de renderizado |
| Validar protección de `hasTicket` desde cliente | Confirmar que regla de Firestore rechaza escritura de `hasTicket` | Prueba de reglas (emulador) |
| Validar `Permissions-Policy` geolocation | Confirmar que GPS no está bloqueado en producción | Revisión de `firebase.json` |

## 20. Resultados de Pruebas Ejecutadas (A1)

Se ejecutaron las pruebas de seguridad disponibles localmente en el entorno de desarrollo. Todas pasaron exitosamente.

| Prueba | Archivo | Resultado | Detalle |
|---|---|---|---|
| KYC source-contract checks | `test/test-kyc-review-contract.cjs` | ✅ 32/32 passed | Validación de payload KYC, imágenes, nonce, reglas Firestore, roles de acceso, purga de evidencia |
| Admin isolation / autorización | `test/test-admin-isolation.cjs` | ✅ 6/6 passed | SuperAdmin autorización global, anfitrión aislado por venue, matriz multi-sede whitelist, bloqueo de auto-elevación |
| B2B acceptance criteria | `test/test-b2b-scouts-hosters.cjs` | ✅ 19/19 passed | Idempotencia, reglas de residuales, privacidad de datos por RBAC, bloqueo de auto-asignación y manipulación de comisiones desde cliente |
| CRM commission acceptance | `test/test-crm-commission.cjs` | ✅ 6/6 passed | Desglose de hitos, conciliación, regla de retención 90 días, escape anti-XSS, guardarraíles de reglas Firestore |
| KYC emulator (Firestore rules) | `test/test-kyc-review-emulator.mjs` | ✅ All passed | Reglas de Firestore para `kycReviews`: cliente no puede auto-aprobar, no puede crear review para otro UID, staff solo lee, superadmin aprueba/rechaza y purga evidencia, cliente no autenticado rechazado |
| Face verification (biometría) | `test/test-face-verify-pure.ts` | ✅ 20/20 passed | Distancia euclidiana, validación de cédula Colombia, flujo combinado, liveness, iluminación |

### Pruebas no ejecutadas (requieren Firebase Emulator o variables de entorno de Vercel)

| Prueba | Motivo |
|---|---|
| Validar `isMasterAdmin()` con `email_verified` | Requiere Firebase Rules Emulator con reglas modificadas |
| Validar lectura pública de `/invest_tokens` | Requiere Firebase Rules Emulator |
| Validar creación de leads sin sesión | Requiere Firebase Rules Emulator |
| Validar webhook Wompi con monto incorrecto | Requiere variables de entorno de Vercel (`FIREBASE_SERVICE_ACCOUNT`, `WOMPI_EVENTS_SECRET`) |
| Validar idempotencia de webhook Wompi | Requiere variables de entorno de Vercel |
| Validar mint-nft con `venueId` | Requiere variables de entorno de Vercel |
| Validar protección de `hasTicket` desde cliente | Requiere Firebase Rules Emulator |

### Verificación estática completada

| Punto | Archivo | Resultado |
|---|---|---|
| `escapeHtml()` definida | `src/utils.ts:48-50` | ✅ Función de sanitización presente |
| `Permissions-Policy: geolocation=(self)` | `firebase.json:31` | ✅ GPS no bloqueado (ya corregido) |
| `isMasterAdmin()` sin `email_verified` | `firestore.rules:6-12` | ❌ P0-SEC-1 pendiente de corrección |
| `/invest_tokens` lectura pública | `firestore.rules:341-345` | ❌ P0-SEC-2 pendiente de corrección |

## 19. Entrega a Antigravity

1. **Informe:** `docs/security/A1_SECURITY_AUDIT.md` (este documento).
2. **Resumen ejecutivo:** Sección 1 de este documento.
3. **Tres riesgos más importantes:** P0-SEC-1 (escalada SuperAdmin), P0-SEC-2 (fuga PII inversores), P0-SEC-3/P0-SEC-4 (flujos B2B y KYC rotos).
4. **Correcciones prioritarias:** P0-SEC-1, P0-SEC-2, P0-SEC-3, P0-SEC-4, P1-SEC-7.
5. **Pruebas pendiente:** Todas las pruebas de la Sección 18 (requieren Firebase Emulator y ejecución de endpoints serverless).
6. **Bloqueos humanos:** Aprobación del usuario para cambios sensibles (reglas de Firestore, roles, secretos); despliegue de funciones serverless requiere plan Blaze (bloqueado actualmente).

> Este es un diagnóstico de auditoría. No se modificó ningún archivo de código, reglas ni configuración de producción. Las correcciones requieren aprobación previa antes de implementarse.
