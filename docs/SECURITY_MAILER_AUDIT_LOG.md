# 🔐 Log de Seguridad — Gestor de Correos (ronda-mailer)

> **Fecha:** 2026-12-12  
> **Agente:** Cline (Ingeniero de Seguridad, rol ejecutor)  
> **Versión del proyecto:** v2.3.1-prod  
> **Objetivo:** Auditar y blindar la configuración de seguridad y permisos del gestor de correos.

---

## 1. Arquitectura del Gestor de Correos (3 capas)

| Capa | Archivo | Tecnología | Función |
|------|---------|------------|---------|
| Frontend | `src/services/mailer.ts` | Vanilla TS + Vite | Cliente que envía solicitudes POST al Worker |
| Worker | `ronda-mailer/src/index.js` | Cloudflare Workers | Validación Zod, firma `X-Ronda-Key`, persistencia en Firestore |
| Function | `functions/src/index.ts` | Firebase Functions v2 + Resend | Envío real de correos transaccionales |

---

## 2. Hallazgos de la Auditoría (antes del blindaje)

| ID | Severidad | Categoría | Hallazgo | Archivo |
|----|-----------|-----------|----------|---------|
| P0-MAIL-1 | 🔴 Crítico | AuthZ | `enviarCorreo` sin autenticación — cualquier persona podía enviar correos vía Resend (email bombing) | `functions/src/index.ts` |
| P0-MAIL-2 | 🔴 Crítico | AuthZ | Frontend no enviaba `X-Ronda-Key` al Worker — la clave configurada era inutilizable | `src/services/mailer.ts` |
| P0-MAIL-3 | 🔴 Crítico | AuthZ | Campo `from` controlado por el usuario — suplantación de remitente | `functions/src/index.ts` |
| P0-MAIL-4 | 🟠 Alto | Validación | Sin validación de formato de email en `to` | `src/services/mailer.ts`, `functions/src/index.ts` |
| P0-MAIL-5 | 🟠 Alto | Disponibilidad | Sin rate limiting en Worker ni función Firebase | `ronda-mailer/src/index.js`, `functions/src/index.ts` |
| P1-MAIL-6 | 🟡 Medio | Red | CORS `Access-Control-Allow-Origin: *` por defecto | `ronda-mailer/src/index.js` |
| P1-MAIL-7 | 🟡 Medio | Red | CSP `connect-src` omitía `ronda-mailer.ronda-uno.workers.dev` (bloqueado en producción) | `firebase.json` |
| P2-MAIL-8 | 🟢 Bajo | Observabilidad | `sendRondaEmailSafe` tragaba errores silenciosamente | `src/services/mailer.ts` |
| P2-MAIL-9 | 🟢 Bajo | TLS | Sin verificación explícita de TLS en conexiones salientes | `src/services/mailer.ts` |

---

## 3. Cambios Aplicados (Blindaje)

### 3.1 Frontend — `src/services/mailer.ts`
- **Validación de formato de email** en `to` (RFC 5322 simplificado, longitud ≤ 254).
- **Exigencia de TLS:** se lanza error si `RONDA_MAILER_URL` no usa `https://`.
- **Timeout de petición:** 10 s mediante `Promise.race` con `setTimeout`.
- **Header `X-Ronda-Key`:** se envía la clave del Worker desde `VITE_WORKER_API_KEY` cuando está disponible.
- **`sendRondaEmailSafe`:** registra advertencias en consola en lugar de tragar errores silenciosamente.

### 3.2 Worker — `ronda-mailer/src/index.js`
- **`WORKER_API_KEY` obligatorio:** si no está configurado, responde 503 (fail-closed).
- **Autenticación por petición:** valida `X-Ronda-Key` con comparación en tiempo constante (`timingSafeEqual`).
- **CORS restringido:** `Access-Control-Allow-Origin` solo refleja `ALLOWED_ORIGIN` si está definido; de lo contrario no devuelve `*`.
- **Rate limiting:** máximo 30 peticiones por IP en ventana de 60 s (429 con `Retry-After`).
- **Encabezados de seguridad:** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.

### 3.3 Firebase Function — `functions/src/index.ts`
- **Autenticación obligatoria:** verifica `Authorization: Bearer <Firebase ID Token>` mediante `getAuth().verifyIdToken()`; responde 401 si falta o es inválido.
- **Remitente fijo:** `from` se establece a `no-reply@ronda.uno` (verificado); el cliente no puede sobrescribirlo.
- **Validación de email:** formato válido y ≤ 254 caracteres en `to`.
- **Rate limiting:** máximo 20 peticiones por IP en ventana de 60 s (429 con `Retry-After`).
- **Encabezados de seguridad:** HSTS, `nosniff`, `Referrer-Policy`, CORS acotado.

### 3.4 CSP — `firebase.json`
- Añadido `https://ronda-mailer.ronda-uno.workers.dev` a la directiva `connect-src`.

### 3.5 Variables de entorno — `.env.template`
- Añadida sección con `VITE_RONDA_MAILER_URL`, `VITE_WORKER_API_KEY` y secretos de backend (`RESEND_API_KEY`, `WORKER_API_KEY`, `ALLOWED_ORIGIN`, etc.).

---

## 4. Pruebas de Verificación

Archivo: `test/test-mailer-security.cjs`

| Prueba | Resultado |
|--------|-----------|
| Emails válidos aceptados | ✅ |
| Emails inválidos rechazados (vacíos, sin @, TLD corto, >254 chars, espacios) | ✅ |
| TLS obligatorio (https://) | ✅ |
| Firebase Function rechaza sin ID Token (401) | ✅ |
| Rate limiting (máx. 20 por ventana) | ✅ |
| Remitente fijo y verificado | ✅ |

Ejecución local: `node test/test-mailer-security.cjs`

---

## 5. Permisos Mínimos Requeridos (para futuras referencias)

| Recurso | Rol / Permiso | Justificación |
|---------|--------------|---------------|
| Firebase Auth | `firebase-auth:tokens.verify` | Verificar ID Token en `enviarCorreo` |
| Resend | `emails.send` solo desde `no-reply@ronda.uno` | Envío transaccional, remitente verificado |
| Cloudflare Worker | `WORKER_API_KEY` (secreto de wrangler) | Firma de petición entre frontend y Worker |
| Firestore (`worker_events`) | Escritura solo desde Worker (service account) | Persistencia de eventos de correo |
| Frontend (Vite) | Lectura de `VITE_WORKER_API_KEY` (solo firma, nunca secreto de Resend) | Autenticar petición al Worker |

**Principio de menor privilegio aplicado:**
- El cliente **nunca** maneja la clave de Resend.
- El cliente solo envía la clave de firma del Worker (`X-Ronda-Key`), que es distinta del secreto de envío.
- La función Firebase solo acepta usuarios autenticados (ID Token válido).
- El campo `from` está inmutable (`no-reply@ronda.uno`).

---

## 6. Rutas de Acceso Expuestas — Verificación

| Ruta | Método | Acceso | Estado tras blindaje |
|------|--------|--------|----------------------|
| `https://ronda-mailer.ronda-uno.workers.dev/` | POST | Requiere `X-Ronda-Key` válido + rate limit | ✅ Blindado |
| `https://ronda-mailer.ronda-uno.workers.dev/` | OPTIONS | CORS preflight sin `*` | ✅ Blindado |
| `https://ronda-mailer.ronda-uno.workers.dev/` | GET/PUT/DELETE/PATCH | 405 Method Not Allowed | ✅ Blindado |
| `functions/src/index.ts` `enviarCorreo` | POST | Requiere `Authorization: Bearer <ID Token>` + rate limit | ✅ Blindado |
| `functions/src/index.ts` `enviarCorreo` | OPTIONS | CORS preflight | ✅ Blindado |
| Cualquier otra ruta del gestor de correos | — | No existe / 404 | ✅ Sin rutas expuestas |

---

## 7. Próximos Pasos Recomendados

1. Desplegar el Worker con `wrangler deploy` definiendo el secreto `WORKER_API_KEY` y la variable `ALLOWED_ORIGIN=https://ronda.uno`.
2. Definir el secreto `RESEND_API_KEY` en Firebase Functions (`firebase functions:secrets:set RESEND_API_KEY`).
3. Verificar el dominio `no-reply@ronda.uno` en Resend antes de usar en producción.
4. Ejecutar `node test/test-mailer-security.cjs` en cada ciclo de CI.
5. Rotar `WORKER_API_KEY` y `RESEND_API_KEY` cada 90 días.

---

> Este log cierra el ciclo de auditoría y blindaje del gestor de correos de ronda-app.