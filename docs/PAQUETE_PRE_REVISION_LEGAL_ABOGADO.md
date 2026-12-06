# Paquete de Pre-Revisión Legal para Abogado Colombiano — RONDA System

> **Propósito:** Documento de trabajo preparado para revisión jurídica puntual (1–2 horas) bajo **Ley 1581 de 2012**, **Decreto 1377 de 2013** (Decreto 1074 de 2015), **Ley 2300 de 2023**, **Ley 1480 de 2011** y doctrina de la **SIC**.  
> **Estado Técnico Actual:** `kycEnabledForRealUsers: false` en [`src/firebase-config.ts`](../src/firebase-config.ts). La captura biométrica en producción permanece bloqueada para usuarios reales hasta contar con visto bueno jurídico firmado.  
> **Versión de Documentos y Consentimientos:** `2026-12-v2.4` (vigencia propuesta: `02/12/2026`).

---

## 1. Resumen Ejecutivo (1 Página)

- **Qué hace RONDA:** Plataforma web (SPA) y eventos presenciales curados de conversación rotativa (*speed dating*) en gastrobares aliados de Bogotá D.C. para mayores de 18 años.
- **Infraestructura y Costo Cero Storage:** Opera sobre Firebase Spark (Authentication, Cloud Firestore y Firebase Hosting) + funciones *serverless* en Vercel + pasarela Wompi S.A.S. / Nequi. **No utiliza Cloud Storage**.
- **Cómo funciona la verificación biométrica (cuando sea habilitada):**
  1. **Facultativa y separada:** El registro de cuenta usa una casilla independiente (`#reg-terms-consent`). La verificación facial usa otra casilla desmarcada por defecto (`#kyc-biometric-consent`) que explica el carácter facultativo (Art. 6 Ley 1581) y la alternativa presencial en puerta. El código bloquea la cámara si no está marcada.
  2. **Procesamiento local en RAM:** La comparación entre selfie (con prueba de vida por parpadeo) y foto frontal del documento de identidad se ejecuta en el navegador del dispositivo del titular. **No se guardan vectores/descriptores biométricos en servidores.** Si la validación local aprueba, no se sube ninguna fotografía ni dato OCR a Firestore.
  3. **Escalación excepcional y purga:** Solo tras 2 intentos locales fallidos se remite a `kycReviews` en Firestore un paquete JPEG acotado (≤ 350 KB por imagen, ≤ 700 KB total) y OCR ≤ 500 caracteres. Únicamente el rol `superadmin` puede leer y resolver el caso (`sales`, `admin` de bares y `network` están bloqueados por reglas y en `verify-kyc.js`). Al aprobar o rechazar, una transacción atómica ejecuta `deleteField()` sobre imágenes, OCR, métricas faciales y PII del caso, conservando solo auditoría mínima sin biometría (`status`, `reviewedBy`, `reviewedAt`, `consentAcceptedAt`, `consentVersion`). Casos pendientes > 30 días se purgan en barrido automático al cargar la consola SuperAdmin.
- **Autoservicio de Supresión:** En Perfil → «Darse de baja y suprimir mis datos», se eliminan `users/{uid}`, sus subcolecciones (`encounters`, `notifications`, `pushTokens`), cachés locales del navegador y la credencial en Firebase Auth (`deleteUser`), permitiendo además purgar eventuales `kycReviews` huérfanos.

---

## 2. Mapa Real de Datos, Consentimientos y Documentos Auditados

| Elemento | Ubicación en Repositorio | Qué Quedó Verificado |
|---|---|---|
| **Política de Tratamiento de Datos (Texto Íntegro)** | [`docs/POLITICA_TRATAMIENTO_DATOS_LEY_1581.md`](./POLITICA_TRATAMIENTO_DATOS_LEY_1581.md) | Principios Art. 4, datos generales y sensibles, alternativa presencial, prueba de autorización Art. 8, encargados/transmisión internacional Art. 26, área PQRS, Consultas (10+5d, Art. 14), Reclamos/Supresión (5d subsanación, 2d leyenda, 2d traslado, 15+8d, Art. 15), vigencia `02/12/2026`. |
| **Términos y Condiciones** | [`docs/TERMINOS_Y_CONDICIONES.md`](./TERMINOS_Y_CONDICIONES.md) | Mayoría de edad, carácter facultativo de biometría, alternativa en puerta, no-show vs Ley 1480/reversión de pago Art. 51, baja de cuenta y PQRS. |
| **Textos in-app y Casillas Opt-In** | [`index.html`](../index.html), [`landing.html`](../landing.html), [`partners.html`](../partners.html), [`invest.html`](../invest.html), [`src/footer.ts`](../src/footer.ts) | Casillas desmarcadas por defecto en registro, lista de espera (app y landing), leads B2B (`partners.html` y `landing.html`), biometría (`#kyc-biometric-consent`) y switches de privacidad/WhatsApp en Ajustes (`index.html`, `src/profile.ts`). Enlaces legales apuntan a `/app#legal-terminos` y `/app#legal-privacidad`. |
| **Registro de Prueba de Autorización** | [`src/db.ts`](../src/db.ts), [`src/app.ts`](../src/app.ts), [`src/views/auth-view.ts`](../src/views/auth-view.ts), [`src/verification.ts`](../src/verification.ts), [`src/views/profile-modal.ts`](../src/views/profile-modal.ts) | Persiste `legalConsents` (`termsAcceptedAt`, `termsVersion`, `biometricAcceptedAt`, `biometricVersion`) en `users/{uid}` y `consentAcceptedAt`/`consentVersion` en `waitlist`, `leads` y `kycReviews` (`2026-12-v2.4`). |
| **Reglas de Seguridad y Purga** | [`firestore.rules`](../firestore.rules), [`src/kyc-review-decision.js`](../src/kyc-review-decision.js), [`src/panels/kyc-panel.ts`](../src/panels/kyc-panel.ts), [`functions-vercel/api/verify-kyc.js`](../functions-vercel/api/verify-kyc.js) | `kycReviews` legible/editable solo por `superadmin`; purga transaccional de fotos/PII al decidir (incluyendo huérfanos tras baja de cuenta) + barrido > 30 días en consola SuperAdmin. |
| **Exclusión de Herramienta de Prueba** | [`vite.config.ts`](../vite.config.ts) | `test/face-verify.html` queda excluido del build de producción (`dist/`). |

---

## 3. Preguntas Puntuales para Decisión y Firma del Abogado (Checklist de Sesión)

1. **Identificación del Responsable (Art. 13 num. 1 Decreto 1377):** Completar en Política y Términos la razón social (o persona natural comerciante), NIT/C.C. y dirección física de notificación judicial en Bogotá D.C.
2. **RNBD ante la SIC (Decreto 090 de 2018):** Confirmar si por umbral de activos (< 100.000 UVT) el Responsable está exento de inscripción en el Registro Nacional de Bases de Datos y documentar esa constancia.
3. **Proporcionalidad Biométrica y Alternativa Presencial (Art. 6 Ley 1581 / Art. 6 Decreto 1377):** Validar que la exhibición visual del documento en puerta del bar aliado constituye una alternativa real, equivalente y no discriminatoria para quien decline la biometría digital, antes de cambiar `kycEnabledForRealUsers` a `true`.
4. **Transmisión Internacional de Datos (Art. 26 Ley 1581 / Art. 25 Decreto 1377):** Validar suficiencia de los DPAs estándar de **Google LLC** (Firebase), **Vercel Inc.** y **Meta Platforms, Inc.** (WhatsApp Cloud API), o si conviene reforzar cláusulas de transmisión.
5. **Política Anti No-Show, Retracto y Reversión de Pago (Ley 1480 de 2011):** Revisar la redacción de la Sección 4 de Términos (pérdida de cupo con < 24h vs reprogramación ≥ 24h, excepción al derecho de retracto para eventos con fecha determinada y procedimiento de reversión de pago Art. 51 / Decreto 587 de 2016).
6. **Retención Tributaria / Contable vs Supresión (Art. 11 Decreto 1377):** Definir el plazo exacto de retención bloqueada para registros transaccionales (`transactions`, `night_closings`, soportes DIAN/comerciales) cuando un cliente solicite supresión de su cuenta.
7. **Manual Interno de Seguridad y Oficial de Protección de Datos (Art. 17 lit. k Ley 1581):** Emitir o aprobar el Manual Interno de Políticas de Seguridad (incluyendo protocolo de reporte de incidentes ante la SIC dentro de los 15 días hábiles) y formalizar la designación del responsable interno antes de emitir el concepto de habilitación.

---

## 4. Registro de Hallazgos Corregidos en el Loop de Pre-Auditoría

Durante las iteraciones previas con auditor independiente se detectaron y corrigieron **11 brechas técnicas y documentales**:
1. Flujo real activo de `src/app.ts` ahora valida `#reg-terms-consent` y persiste `legalConsents` (habilitado en `CLIENT_ALLOWED_USER_FIELDS`).
2. `DB.deleteUserAccount` ahora llama realmente a `deleteUser(RondaServices.auth.currentUser)`, limpia subcolecciones (`encounters`, `notifications`, `pushTokens`) y cachés locales/IndexedDB, manejando explícitamente `auth/requires-recent-login`.
3. `applyKycDecision` permite rechazar y purgar casos `kycReviews` huérfanos cuando `users/{uid}` ya fue eliminado.
4. Eliminado el intento de escritura cliente de `isVerified: true` / `kycStatus: 'approved'` al guardar perfil (que chocaba con `firestore.rules`).
5. Eliminada la asignación sintética de cargos falsos y de `this.isVerified = true` al validar URL de LinkedIn.
6. Agregado barrido de expiración > 30 días en `KycPanel`, restringido `functions-vercel/api/verify-kyc.js` exclusivamente a `superadmin` con purga de campos sin borrar traza de consentimiento, y eliminado el archivo huérfano `src/kyc-review.ts`.
7. Añadidas casillas opt-in Ley 1581 en formularios de waitlist y leads B2B (`index.html`, `landing.html`, `partners.html`, `firestore.rules`), corregido teléfono placeholder `573000000000`, hecho LinkedIn opcional en `landing.html`, y desmarcados por defecto los switches de estadísticas y avisos WhatsApp en Ajustes (`index.html`, `src/profile.ts`).
8. `#btn-save-profile` ya no inicia bloqueado si el usuario declina biometría, y `test/face-verify.html` quedó excluido del build de producción (`vite.config.ts`).
9. Enlaces legales corregidos de `/#legal-...` a `/app#legal-...` en landings/footer, retiradas llamadas innecesarias a `api.github.com` y `flagcdn.com`, y alineada la descripción del chat temporal (48h en UI / máx. 72h en reglas).
10. Completados requisitos formales del Art. 13 Decreto 1377 y Arts. 14–15 Ley 1581 en Política, Términos y modales (área responsable, fecha exacta de vigencia, traslado en 2 días hábiles, subsanación en 5 días, leyenda en 2 días).
11. Documentada tabla completa de encargados, terceros tecnológicos y transmisiones internacionales en Política §5.
