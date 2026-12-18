# 📧 RONDA Mail Studio & Gestor de Correos (`ronda-mail-studio` + `ronda-mailer`)

> **Última actualización:** 2026-12-18  
> **Estado:** Panel independiente operativo en `ronda-mail-studio/` · Servicio transaccional conectado en `src/services/mailer.ts` · Pendiente unificar contrato del Worker y despliegue en producción.  
> **Documento de seguridad relacionado:** [SECURITY_MAILER_AUDIT_LOG.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/SECURITY_MAILER_AUDIT_LOG.md)

---

## 1. Visión General del Ecosistema de Correos

El sistema de correos de RONDA se compone de **dos piezas complementarias**:

1. **RONDA Mail Studio (`ronda-mail-studio/`):** Panel administrativo independiente (React 19 + Vite + Tailwind CSS) para redactar correos, gestionar plantillas HTML, administrar alias/remitentes, organizar contactos, revisar la cola de envío masivo por lotes y consultar el historial local de envíos.
2. **Infraestructura Transaccional (`ronda-mailer` + Firebase + Resend):**
   - **Cliente Web App:** `src/services/mailer.ts` (`sendRondaEmail`, `sendRondaEmailSafe`, `buildRondaEmailHtml`).
   - **Cloudflare Worker:** `ronda-mailer/src/index.js` (autenticación con `X-Ronda-Key`, rate limiting 30 req/60 s, CORS restringido, validación Zod y persistencia en Firestore).
   - **Firebase Function v2:** `functions/src/index.ts` (`enviarCorreo`, autenticación Bearer ID Token, remitente fijo `no-reply@ronda.uno`, envío vía Resend).

---

## 2. RONDA Mail Studio (`ronda-mail-studio/`)

### 2.1 Stack y Comandos
- **Stack:** React 19 (`react`, `react-dom`), `lucide-react`, Tailwind CSS v4 (`@tailwindcss/vite`), Vite 6.
- **Puertos:**
  - Desarrollo: `http://localhost:5175` (`npm run dev` dentro de `ronda-mail-studio/`)
  - Preview de producción: `http://localhost:4175` (`npm run preview`)
  - Build: `npm run build` (genera `ronda-mail-studio/dist/`)

### 2.2 Estructura de Archivos
| Archivo | Responsabilidad |
| :--- | :--- |
| [index.html](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/ronda-mail-studio/index.html) | Shell HTML oscuro (`#0A0A0A`), fuentes `Inter` y `JetBrains Mono`. |
| [App.jsx](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/ronda-mail-studio/src/App.jsx) | Orquestador de vistas, filtros de búsqueda/estado, toast de notificaciones y modales. |
| [useMailStore.js](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/ronda-mail-studio/src/store/useMailStore.js) | Estado persistido en `localStorage` (`ronda_mail_studio_v1_*`): enviados, borradores, plantillas, alias, contactos, notificaciones y configuración. |
| [mailerApi.js](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/ronda-mail-studio/src/services/mailerApi.js) | Cliente HTTP hacia el Worker (`sendSingleEmail`, `sendBatchEmails`), reemplazo de variables y throttling de `700 ms` entre envíos para respetar límites de Resend. |
| [defaultTemplates.js](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/ronda-mail-studio/src/data/defaultTemplates.js) | 3 plantillas HTML base con estética oscura/dorada (`#0A0A0A` / `#D4AF37`). |

### 2.3 Módulos de UI (`ronda-mail-studio/src/components/`)
- **`Sidebar.jsx` & `TopBar.jsx`:** Navegación entre *Enviados*, *Borradores*, *Plantillas*, *Alias*, *Contactos*, *Cola* y *Notificaciones*, más barra de búsqueda y filtro por estado.
- **`MailDetailPane.jsx`:** Vista previa y metadatos (`to`, `subject`, `resendId`, estado) de un correo enviado, con opción de duplicar a borrador.
- **`ComposerModal.jsx`:** Redactor HTML con selección de destinatarios, alias, plantilla y sustitución de variables dinámicas:
  - `{{nombre}}` (fallback: `Invitado/a`)
  - `{{fecha}}` (fallback: `Próximo jueves · 7:30 PM`)
  - `{{gastrobar}}` (fallback: `Gastrobar Aliado RONDA`)
- **`TemplatesView.jsx`:** Catálogo e instanciación de plantillas. Plantillas incluidas por defecto:
  1. `tpl-confirmacion-cupo` — *Confirmación de Cupo* (Categoría: Operación)
  2. `tpl-recordatorio-evento` — *Recordatorio de Evento* (Categoría: Recordatorio)
  3. `tpl-resultados-matches` — *Resultados de Matches* (Categoría: Post-Evento)
- **`AliasesView.jsx`:** Alias preconfigurados por defecto:
  - `hola@ronda.uno` (*RONDA*, Principal, por defecto)
  - `eventos@ronda.uno` (*RONDA Eventos*, Eventos)
  - `soporte@ronda.uno` (*Soporte RONDA*, Soporte)
- **`ContactsView.jsx`:** Libreta de contactos local para envíos individuales o por lotes.
- **`QueueView.jsx`:** Monitor de cola y envío secuencial por lotes (`sendBatchEmails`) con pausa de `700 ms` (`RESEND_RATE_DELAY_MS`).
- **`NotificationsView.jsx`:** Bitácora de eventos y errores del estudio.
- **`SettingsModal.jsx`:** Configura `workerUrl` (por defecto `https://ronda-mailer.ronda-uno.workers.dev`), `apiKey` (`X-Ronda-Key`), `testEmail`, `dailyLimit` (`100`) y `superadminSyncUrl`.

---

## 3. Correos Transaccionales en la Web App Principal (`src/services/mailer.ts`)

La SPA principal ya dispara notificaciones automáticas no bloqueantes (`sendRondaEmailSafe`) en 7 puntos del flujo de usuario y operación:

| Módulo | Evento |
| :--- | :--- |
| [src/auth.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/auth.ts#L259-L267) | Bienvenida al completar el registro de cuenta. |
| [src/client.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/client.ts#L992-L1002) | Confirmación de recepción al reenviar comprobante Nequi. |
| [src/client.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/client.ts#L1364-L1375) | Reserva de cupo en verificación al subir pago Nequi. |
| [src/client.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/client.ts#L1452-L1464) | Reserva confirmada tras pago aprobado en Wompi. |
| [src/panels/nequi-payments-panel.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/panels/nequi-payments-panel.ts#L436-L444) | Aprobación manual de pago Nequi desde SuperAdmin. |
| [src/panels/nequi-payments-panel.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/panels/nequi-payments-panel.ts#L468-L477) | Rechazo manual de comprobante Nequi con motivo. |
| [src/panels/kyc-panel.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/panels/kyc-panel.ts#L505-L509) | Notificación al usuario tras resolución de KYC (`notifyUserByEmail`). |

---

## 4. Brechas Técnicas y Próximos Pasos Detectados

1. **Desalineación de contrato HTTP entre clientes y `ronda-mailer/src/schema.js`:**
   - Tanto `src/services/mailer.ts` como `ronda-mail-studio/src/services/mailerApi.js` envían `{ to, subject, html }` (y opcionalmente `from`, `replyTo`) esperando `{ id }`.
   - Actualmente `ronda-mailer/src/schema.js` usa `ingestPayloadSchema` en modo `.strict()` esperando `{ eventType, email, subject, message, source, metadata }`.
   - **Acción:** Alinear el endpoint del Worker para aceptar el payload de envío de correos (`to`, `subject`, `html`, `from?`, `replyTo?`) o habilitar rutas diferenciadas (`/send` vs `/ingest`).
2. **Suite de seguridad (`test/test-mailer-security.cjs`):**
   - Corregir `simulateRequireAuth` en `test/test-mailer-security.cjs` (línea 85) y validar token no vacío tras `Bearer ` en `functions/src/index.ts`.
3. **Integración futura con SuperAdmin (`superadmin.html`):**
   - Mantener `ronda-mail-studio` como panel independiente por ahora; cuando se integre a SuperAdmin, migrar el almacenamiento de `localStorage` a Firestore (`worker_events`, `mail_templates`) o conectar `superadminSyncUrl` en `SettingsModal`.
4. **Despliegue y secretos:**
   - Desplegar `ronda-mailer` (`npm run deploy` / `wrangler deploy`) con `WORKER_API_KEY` y `ALLOWED_ORIGIN`.
   - Configurar `RESEND_API_KEY` en Firebase Functions y verificar el dominio `ronda.uno` en Resend.
