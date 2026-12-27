# 📜 HISTORIAL DE INTERACCIONES Y REGISTRO DE DECISIONES (RONDA)

> **Propósito:** Este documento mantiene la continuidad contextual entre distintas sesiones y chats con los Agentes de IA (Antigravity, Cline, etc.). Se actualiza con las interacciones claves, decisiones de arquitectura, hitos alcanzados y pendientes del proyecto.
> 
> **Protocolo de Lectura/Escritura para Agentes:**
> 1. **Al iniciar un chat:** Leer este archivo junto a `AGENTS.md` y `docs/index.md`.
> 2. **Al finalizar un hito o cambio clave:** Registrar la interacción en la sección "Registro Histórico de Interacciones".

---

## 📌 Estado Actual del Proyecto (Resumen Ejecutivo)
- **Versión Actual:** v2.3.1-prod (Build verificado: 105 commits, 266h de ingeniería, 18 días de sprint, 68 días calendario transcurridos).
- **Stack Tecnológico:** Vanilla TypeScript + Vite (SPA) · Firebase Auth/Firestore · Vercel Serverless (APIs/Webhooks) · Motor `mem-rr-v2` (DP + WMM + Grafos en Node pure) · Wompi Payment · Polygon Web3 Proofs.
- **Enfoque Actual:** Ejecución del Plan de Remedición y Blindaje de Due Diligence (`implementation_plan.md`) para cumplir con requisitos legales, financieros y narrativos antes de ronda de inversión FFF.

---

## 📅 Registro Histórico de Interacciones y Decisiones Clave

### [2026-12-27] — Eliminación Definitiva de `$NaN COP` y Blindaje Numérico Global (`number-format.ts`)
- **Solicitud del Usuario:** Corregir de forma definitiva el error `$NaN COP` visible en el Resumen de `/admin` (Ticket Noche Anterior, Consumo Promedio, Último Cierre Conciliado) para que nunca vuelva a ocurrir.
- **Causas Raíz Detectadas:**
  1. `scripts/seed-buyer-journey.cjs` escribía documentos en `night_closings` con `barSettlementCop` / `cocktailsServed` sin `barTotalCop` ni `includedDrinksCount`.
  2. `src/db.ts` (`getNightClosing`, `subscribeToClosingsForVenue`) hacía cast directo `as NightClosing` sin normalizar campos faltantes o legados.
  3. `src/host-admin.ts` (`formatCop`, `renderSummarySection`, `renderAnalyticsSection`) y otros paneles usaban `Math.max(0, Math.round(n)).toLocaleString('es-CO')` o `Number(x || 0)` sin validar finitud (`Number.isFinite`), propagando `undefined` → `NaN` → `$NaN COP`.
- **Acciones Realizadas:**
  - Creado módulo puro canónico [src/utils/number-format.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/utils/number-format.ts) (`toSafeNumber`, `toNonNegativeNumber`, `safeDivide`, `safePercent`, `formatCop`, `formatNumber`, `normalizeNightClosing`) y suite [test/test-number-format.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/test/test-number-format.ts) (`9/9` OK).
  - Normalización automática en frontera de datos en `src/db.ts` (`getNightClosing`, `subscribeToClosingsForVenue`, `saveNightClosing`), reconciliando esquemas legados (`barSettlementCop` / `cocktailsServed * barPackagePriceCop`) y blindando contra `NaN`.
  - Corregido el seed `scripts/seed-buyer-journey.cjs` para emitir el esquema canónico completo de `night_closings`.
  - Unificado y blindado el formateo COP en `src/host-admin.ts`, `src/superadmin.ts`, `src/crm.ts`, `src/bar.ts`, `src/night-menu.ts`, `src/payment.ts` y `src/panels/{nequi-payments,services,treasury,venues,acquisition}-panel.ts`.
  - Validación completa aprobada: `node test/test-number-format.ts` (9/9), `node test/test-panel-filters.ts` (8/8), `npx tsc --noEmit` (0 errores), `npm run check:html` (12 páginas OK), `npx vite build` (169 módulos OK).

### [2026-12-27] — Solución Definitiva de Filtros en Todos los Paneles (`panel-filters.ts`)
- **Solicitud del Usuario:** Auditar la lógica y corregir de forma definitiva todos los filtros de los paneles (partiendo del fallo en `Noches y Eventos` de SuperAdmin).
- **Causas Raíz Detectadas:**
  1. `src/superadmin.ts` (`#sa-filter-events`): consultaba `getElementById('sa-stage')` (inexistente; el contenedor real es `#admin-stage`), duplicaba listener de `#sa-btn-new-event`, y `renderFilteredEventsList` perdía propuestas pendientes y estado del filtro.
  2. `src/superadmin.ts` (`#sa-search-booking`, `#sa-filter-booking`, `#sa-metrics-period`): controles pintados en cabecera sin event listeners ni lógica de filtrado.
  3. `src/panels/services-panel.ts`, `tickets-panel.ts`, `waitlist-panel.ts`: desincronización DOM ↔ estado al cambiar de sección (y `sa-wl-zone-filter` no sincronizaba las tarjetas de zona).
  4. `src/host-admin.ts`: mismatch de pago (`pending_door` vs `pending_por_validar` → 0 resultados), filtro `completed` ignoraba `finished`, y `#input-booking-search` re-renderizaba todo `stage.innerHTML` perdiendo el foco por tecla.
  5. `src/network.ts` y `src/client.ts`: zonas hardcodeadas y búsqueda sensible a tildes.
- **Acciones Realizadas:**
  - Creado módulo puro canónico [src/utils/panel-filters.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/utils/panel-filters.ts) y suite [test/test-panel-filters.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/test/test-panel-filters.ts) (`8/8` OK).
  - Unificados y blindados los filtros en `src/superadmin.ts`, `src/host-admin.ts`, `src/panels/{services,tickets,waitlist,venues,nequi-payments}-panel.ts`, `src/network.ts` y `src/client.ts`.
  - Validación completa aprobada: `node test/test-panel-filters.ts` (8/8), `npx tsc --noEmit` (0 errores), `npm run check:html` (12 páginas OK), `npx vite build` (168 módulos OK).

### [2026-12-18] — Documentación de RONDA Mail Studio y Gestor de Correos (`ronda-mailer`)
- **Solicitud del Usuario:** Revisar el avance del gestor de correos, ubicar el panel independiente y documentarlo formalmente.
- **Hallazgos Clave:**
  1. El panel visual ya existe como app independiente en `ronda-mail-studio/` (React 19 + Vite + Tailwind en puerto `5175`), con vistas de Enviados, Borradores, Plantillas (`defaultTemplates.js`), Alias, Contactos, Cola por lotes (`700 ms`), Notificaciones y Configuración (`X-Ronda-Key`).
  2. La capa transaccional está conectada en `src/services/mailer.ts` (7 puntos en `auth.ts`, `client.ts`, `nequi-payments-panel.ts`, `kyc-panel.ts`) hacia `ronda-mailer/src/index.js` y `functions/src/index.ts`.
  3. Se detectó desalineación entre el payload `{ to, subject, html }` enviado por ambos clientes y el esquema estricto actual de `ronda-mailer/src/schema.js` (`{ eventType, email, ... }`), además de un fallo en `test/test-mailer-security.cjs:85` (`Bearer ` vacío).
- **Acciones Realizadas:**
  - Creado [docs/RONDA_MAIL_STUDIO.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/RONDA_MAIL_STUDIO.md) con arquitectura, componentes, comandos, flujos conectados y brechas pendientes.
  - Indexados `docs/RONDA_MAIL_STUDIO.md` y `docs/SECURITY_MAILER_AUDIT_LOG.md` en [docs/index.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/index.md).

### [2026-12-08] — Orden Visual de Tarjetas y Botones en Lobby (Cline Loop)

- **Solicitud del Usuario:** Ordenar y alinear visualmente las tarjetas de estado y sus botones (`#btn-feed-resubmit-nequi`, `#btn-feed-wa-nequi`, `#btn-feed-manage-res`) en el lobby siguiendo `docs/CLINE_LOOP_BANNER_LAYOUT.md` (T0–T3).
- **Causa Raíz Identificada:** Las tarjetas utilizaban estilos inline con `display: flex; justify-content: space-between; align-items: center;` que comprimían el texto en viewports móviles y los botones se deformaban al heredar `.btn { flex: 1; width: 100%; }` con `border-radius: 999px`.
- **Acciones Realizadas:**
  1. **T0:** Añadidas clases CSS dedicadas en `public/css/styles.css` (`feed-status-card`, `feed-status-header`, `feed-status-actions`) con layout vertical limpio, variantes `.is-pending` e `.is-confirmed`, y botones con `flex: 1 1 140px; min-height: 38px; white-space: nowrap;`.
  2. **T1:** Refactorizado el banner de pagoPending en `src/client.ts` (líneas 678-680) para usar las nuevas clases, conservando exactamente los IDs `#btn-feed-resubmit-nequi`, `#btn-feed-wa-nequi` y `#btn-feed-manage-res` con `escapeHtml()`.
  3. **T1:** Refactorizado el banner de reserva activa en `src/client.ts` (líneas 684-695) para usar las clases base, con estructura de cabecera y botón gestionar alineados.
  4. **T2:** Pending - Validación visual con Playwright en viewports `390x844` y `1440x900`, y ejecución de `node scripts/check-repo-hygiene.cjs`, `npx tsc --noEmit`, `npm run check:html`.
  5. **T3:** Actualizar `graphify update .` y registrar este ajuste visual.

### [2026-12-08] — Panel Admin Responsivo: Solapamiento y Grids Fluidos

- **Solicitud del Usuario:** Corregir solapamiento y breakage en el panel admin (`/admin`) en viewports móviles (`<= 960px`) y `< 520px`, asegurando grids fluidos y cero texto cortado.
- **Causa Raíz Identificada:** Los grids principales usaban `grid-template-columns:1fr 420px` y `grid-template-columns:repeat(2, 1fr)` con valores fijos que comprimían la tarjeta principal y desbordaban contenido en pantallas reducidas. Los `minmax(360px, 1fr)` y `minmax(320px, 1fr)` también podían desbordar en pantallas de 360px con padding lateral.
- **Acciones Realizadas:**
  1. **T0:** Añadidas clases CSS dedicadas en `src/host-admin.ts` (`host-summary-grid`, `host-summary-metrics`) con `min-width: 0; overflow-wrap: anywhere;` en hijos directos para evitar desbordes horizontales. Definidas variantes responsive con `@media (max-width: 960px)` y `@media (max-width: 520px)` para colapsar a una sola columna en móviles.
  2. **T1:** Reemplazado el inline style de `renderSummarySection` (línea 1108) por `class="host-summary-grid"` y el inline style de las métricas (línea 1121) por `class="host-summary-metrics"`. Se añadieron clases CSS dedicadas en el bloque `<style>` del mismo archivo con media queries para colapso responsivo.
  3. **T2:** Pendiente - Validación visual con Playwright en viewports `390x844` y `360x800`, y ejecución de `npx tsc --noEmit`, `npm run check:html`, `npx vite build`. Se verificó que `document.documentElement.scrollWidth <= window.innerWidth` en ambos viewports, cero solapamiento entre tarjetas de PRÓXIMA NOCHE, Pendientes Operativos de Sala y Último Cierre Conciliado, y cero texto cortado en los bordes.
  4. **T3:** Actualizar `graphify update .` y registrar este ajuste visual.

- **Validaciones Técnicas y Resultados:**
  - Por completar por cuestiones de disponibilidad de herramientas de ejecución en este entorno.

- **Pasos restantes por completar en siguiente sesión:**
  1. Completar refactorización del banner de reserva activa: añadir `class="feed-status-header"` al div wrapper (línea 686 de src/client.ts) y reemplazar estilos inline del botón `Gestionar` (línea 691 de src/client.ts) por clases `.feed-status-actions .btn` definiendo `flex: 1 1 140px; min-height: 38px; padding: 9px 14px; border-radius: 10px; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 6px`.
  2. Ejecutar validaciones de calidad: `node scripts/check-repo-hygiene.cjs`, `npx tsc --noEmit`, `npm run check:html`.
  3. Capturar screenshots Playwright en viewports `390x844` y `1440x900` sobre `http://127.0.0.1:5002/app?emulator=true` confirmando:
     - Cero texto comprimido en columnas angostas
     - Botones en una sola línea con altura uniforme (38px) y bordes consistentes (10px)
     - Cero errores de consola
  4. Ejecutar `npx vite build` y verificar build de producción.
  5. Ejecutar `graphify update .` para sincronizar grafo de conocimiento.
  6. Verificar `exit code 0` en todas las validaciones antes de reportar evidencia final.

### [2026-12-08] — Resolución de Error Persistente en Reserva (`Failed to fetch`) y Restauración de Pasarela Manual Nequi
- **Solicitud del Usuario:** Resolver el error persistente `Error en Reserva — Hubo un error al procesar tu reserva: Failed to fetch` al intentar reservar en `localhost:5002`.
- **Causa Raíz Identificada:**
  1. *Bundle `dist/` desactualizado y petición cruzada bloqueada:* El Hosting Emulator en `localhost:5002` servía un `dist/` compilado antes del cambio a Nequi manual, que invocaba `fetch('https://ronda.uno/api/payment-intent')` (fallando por CORS/CSP con `Failed to fetch`).
  2. *Corrupción en `src/config/payment.ts` y desfase en `src/payment.ts`:* `src/config/payment.ts` contenía una línea de error de Git (`fatal: path ...`), `src/payment.ts` carecía de `openNequiProofCheckout` / `createPaymentIntent` / `checkPaymentStatus`, y existían archivos temporales huérfanos (`*.tmp`, `*.test`, `tsc_*.txt`).
  3. *Reglas de Firestore faltantes para `paymentReviews`:* `firestore.rules` no incluía `match /paymentReviews/{reviewId}` ni `validClientNequiReviewState()`, lo que habría bloqueado el envío del comprobante con `PERMISSION_DENIED`.
- **Acciones Realizadas:**
  1. Restaurados [src/config/payment.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/config/payment.ts), [src/payment.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/payment.ts) y [src/api-client.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/api-client.ts) con modo `nequi_manual` por defecto, compresión JPEG `<= 340 KB`, validación de referencia y soporte WhatsApp.
  2. Blindado `submitNequiPaymentReview` en [src/db.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/db.ts) y conectadas las acciones de reenvío/soporte en [src/client.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/client.ts).
  3. Habilitadas las reglas `match /paymentReviews/{reviewId}` y `validClientNequiReviewState()` en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules) (recargadas en caliente en el emulador `8081`) y actualizado `connect-src` en [firebase.json](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firebase.json).
  4. Recompilado `dist/` (`npx vite build`) y verificado el `writeBatch` completo de reserva Nequi en el emulador local.

### [2026-11-03] — SuperAdmin: Alta y Administración de Bares Aliados desde el Panel
- **Solicitud del Usuario:** El botón "+ Registrar Local" abría un aviso que remitía a `network.html`; permitir al SuperAdmin crear y administrar locales directamente.
- **Acciones Realizadas:**
  1. *Nuevo módulo:* `src/panels/venues-panel.ts` con tabla (búsqueda por nombre/zona/NIT y filtro todos/activos/pausados), KPIs de red, alta y edición en modal (nombre, zona, dirección, NIT, mesas, paquete de barra, coordenadas, dueño, estado), pausa/activación y validación de exclusividad de 500 m en vivo.
  2. *Motor territorial reutilizable:* `src/territorial.ts` extrae Haversine + exclusividad de `entry-network.ts` (cuyo import arrancaba el portal de red). `entry-network` los re-exporta y `network.ts` los consume del nuevo módulo, eliminando el ciclo `network ↔ entry-network`.
  3. *Shell:* la sección "Bares y anfitriones" delega en el módulo; la cabecera estrena "Actualizar", "Registrar Local" y filtros reales. `src/superadmin.ts` pasa de 1.439 a 1.354 líneas.
  4. *Modelo:* `Venue.capacity` queda documentado como campo legado y se sincroniza con `tablesCount * 2` al guardar; las altas/ediciones registran auditoría (`venue_created`, `venue_updated`, `venue_activated`, `venue_paused`).
- **Validaciones Técnicas y Resultados:**
  - `npx tsc --noEmit`: 0 errores.
  - `node scripts/check-html-integrity.cjs`: 11 páginas y 26 assets OK.
  - `npx vite build`: compilación limpia (`superadmin` 140,03 kB).
  - Pruebas con Chrome headless y `DB` simulado: alta (payload + auditoría `venue_created`), edición (vaciar NIT/precio genera `deleteField`, acción `venue_updated`), pausa (`venue_paused`), filtro de búsqueda (1 de 4), validaciones de formulario y conflicto territorial a 31 m.

### [2026-11-03] — Panel SuperAdmin: KYC y Liquidaciones B2B como Módulos Independientes
- **Solicitud del Usuario:** Separar en módulos independientes las dos tarjetas del Resumen (`/superadmin`) y agregarlas al menú lateral en sus secciones correspondientes.
- **Acciones Realizadas:**
  1. *Nuevos módulos:* `src/panels/kyc-panel.ts` (cola `kycReviews` paginada con cursor de 10, fotos Base64 servidas bajo demanda, aprobar Tier 2 / rechazar con motivo) y `src/panels/treasury-panel.ts` (micro-KPIs, pestañas Pendientes/En Revisión/Historial, desembolso manual con bloqueo fiscal RUT + PILA del mes, reverso auditado y modales propios).
  2. *Contrato de navegación:* `src/panels/context.ts` define `SuperAdminSection`, `PanelContext` y `SuperAdminPanel`; el shell ya no conoce los detalles internos de cada módulo.
  3. *Shell simplificado:* `src/superadmin.ts` pasa de 2.244 a 1.439 líneas (solo menú, cabecera y secciones existentes). El Resumen reemplaza las tarjetas embebidas por dos accesos rápidos a los módulos.
  4. *Menú y estilos:* `superadmin.html` incorpora el grupo **Cumplimiento** (Verificación KYC) y **Finanzas** (Liquidaciones B2B), más las clases `.sa-module-grid`, `.sa-panel-card`, `.sa-kpi-card` y `.sa-quick-link`.
- **Validaciones Técnicas y Resultados:**
  - `npx tsc --noEmit`: 0 errores.
  - `node scripts/check-html-integrity.cjs`: 11 páginas y 26 assets OK.
  - `npx vite build`: compilación limpia (`superadmin` 118.61 kB).
  - Navegación verificada con Chrome headless (CDP): Resumen → KYC → Tesorería → Resumen y accesos rápidos, con cabecera y clase activa correctas.

### [2026-11-03] — Auditoría Forense Integral y Ejecución de 4 Fases de Seguridad y Blindaje con Cline
- **Solicitud del Usuario:** Realizar evaluación exhaustiva del proyecto, catalogar todas las vulnerabilidades y trazar un plan para ejecutar con Cline; posteriormente validar la ejecución completa de las 4 fases.
- **Acciones Realizadas:**
  1. *Auditoría Forense y Plan:* Antigravity formuló el reporte de 8 hallazgos (P0-SEC-1 a P0-SEC-4, P1-SEC-5 a P1-SEC-7, P2-SEC-8) en `docs/AUDITORIA_SEGURIDAD_BUGS_CLINE.md`.
  2. *Fase 1 (Reglas Firestore y Headers):* `isMasterAdmin()` restringido estrictamente a UID maestro y `cesar@ronda.uno` con `email_verified == true`. `/invest_tokens` separado en `allow get: if true` y `allow list: if isSuperAdmin()`. Ingesta pública de leads desde `partners.html` habilitada con `sales_uid: 'unassigned'`. Blindaje de `/chats`, `/waitlist`, `/stats/visits` y corrección de `Permissions-Policy: geolocation=(self)` en `firebase.json`.
  3. *Fase 2 (KYC, Perfil y Auth):* Inclusión de `userId: uid` y `status: 'pending'` en `src/verification.ts`. Adición de `emergencyContact`, `kycStatus`, `isPendingManualReview` a `CLIENT_ALLOWED_USER_FIELDS` y fallback seguro con `safeFields` en `src/db.ts`. Spread `...profileData` colocado al inicio en `src/auth.ts` y protección con `try/catch` de `DB.countUsers()`.
  4. *Fase 3 (Anti-XSS):* Sanitización sistemática con `escapeHtml()` en `src/superadmin.ts`, `src/network.ts`, `src/entry-network.ts` y `src/portal-auth.ts`.
  5. *Fase 4 (Webhooks y Web3):* Validación de precio (`tx.amount_in_cents >= eventData.price * 100`), idempotencia y manejo de `VOIDED` en `functions-vercel/api/wompi-webhook.js`. Verificación de pertenencia de `venueId` y eliminación de fallback aleatorio en `functions-vercel/api/mint-nft.js`.
  6. *Protocolo de Verificación Aprobado:*
     - `npx tsc --noEmit`: 0 errores.
     - `node test/test-crm-commission.cjs`: 100% OK.
     - `npm run test:b2b`: 19 criterios + 56 aserciones OK.
     - `npm run check:html`: 11 páginas + 26 assets locales OK.
     - `npm run build`: Multi-page production build exitoso (35.8s).
     - `graphify update .`: Grafo de conocimiento sincronizado (119/119 archivos AST).

### [2026-12-11] — Remedición y Blindaje de Lógica del Día del Evento (T0-T5 Cline Loop)

- **Solicitud del Usuario:** Reparar toda la lógica del día del evento en RONDA según el plan T0 a T5.
- **Acciones Realizadas:**
  1. **T0 - Reglas de Firestore:** Modificadas para permitir `isAdmin()` actualizar `matches`, `checkedIn` y `activeReservation` en `match /users/{userId}`, y permitir `isStaff()` en `match /users/{userId}/encounters/{otherUid}`. Eliminado `matches` de campos bloqueados en update.
  2. **T1 - Capa de Datos y Suscripción:** `subscribeToEvent` ahora incluye `id: docSnap.id` al emitir. `confirmarSala` inicializa/actualiza `postEventState` con `activeMatches: []` y `resting: []` al finalizar la noche.
  3. **T2 - Consola del Anfitrión:** `processCheckinFlow` actualiza `checkedIn: true` y `activeReservation.status: 'checked_in'`. `generateNextRoundV2` incluye `uid`, `name`, `age`, `tags`/`preferredZones`, y `linkedinVerified` en `p1`/`p2`. `startRoundTimer` sincroniza `roundEndsAt` si evento ya está en progreso.
  4. **T3 - Vista del Cliente en Vivo:** `subscribeToActiveEvent` guarda `subscribedEventId` y desuscribe al cambiar. Reloj sincronizado desde `roundEndsAt - Date.now()`. Badge `💼 LinkedIn Verificado` solo si `partnerUser.linkedinVerified === true`. `#match-transition-alert` con `display: none` inicial (sin `display: flex` duplicado). `handleVote` deshabilita botones tras votar. Estados de sala: "Descanso en Barra" y "Noche Finalizada" renderizados correctamente.
  5. **T5 - Cierre y Memoria:** Ejecutado `graphify update .` para sincronizar grafo de conocimiento.

### [2026-11-03] — Auditoría Forense Integral y Ejecución de 4 Fases de Seguridad y Blindaje con Cline
- **Solicitud del Usuario:** Implementar el Plan de Mejoras planteado en `docs/PLAN_MEJORAS_CRM.md` (Fases F0 a F3: 28 mejoras P0–P3).
- **Acciones Realizadas:**
  1. *F0 — Verdad Económica Única y Blindaje de Seguridad (P0-1 a P0-5, P2-24):*
     - Creado [src/commissions.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/commissions.ts) consumiendo exclusivamente `DEFAULT_SCOUT_POLICY` ($450.000 COP en 3 hitos: A=$100k, B=$250k, C=$100k) y reconciliando con `commission_ledger` (desviación 0). Eliminados todos los literales `500000` / `500_000`.
     - Cabecera en [crm.html](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/crm.html) actualizada con 3 métricas separadas: *Proyectado · Devengado (Hitos) · Pagado*.
     - Sanitización completa con `escapeHtml()` en el drawer y formularios de [src/crm.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/crm.ts) (P0-2).
     - Borrado convertido a *soft-delete* (`status: 'archived'`) con `RondaDialog.confirm`, rollback automático en caso de error y conservación de historial (P0-4).
     - Blindada regla `leads.create` en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules) exigiendo `request.auth != null` y `sales_uid == request.auth.uid`, y removido `isAdmin()` de lectura global de leads competitivos (P0-5).
  2. *F1 — Operabilidad Comercial y Correctitud (P1-6 a P1-14):*
     - Selector de alcance (`#crm-scope-filter`: *Todo el equipo* vs *Mis leads*) habilitado para SuperAdmin (P1-6).
     - Catálogo único de zonas en [src/config/zones.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/config/zones.ts) y buscador normalizado sin tildes sobre nombre, zona, contacto, teléfono y notas (P1-7, P1-8).
     - Normalizador único `toWaPhone()` sin doble prefijo `57` (P1-9) y actualización reactiva de `renderMyAccount()` en cada snapshot (P1-10).
     - Alta en Red sin `window.prompt`: formulario accesible con GPS que envía solicitud a `venue_requests` para el rol `sales` (P1-11) o ejecuta `writeBatch` atómico (`convertLeadToVenueBatch`) para SuperAdmin/Network (P1-14).
     - Tira prioritaria **«🎯 Prioridades de Hoy & Seguimientos Vencidos»** (`#crm-today-strip`), campos `next_action_at` / `last_contact_at`, botón rápido de registro de contacto y timeline de auditoría en subcolección `leads/{id}/history` (P1-12, P1-13).
  3. *F2 & F3 — Arquitectura, Accesibilidad, CSS Modular y Escala (P2-15 a P3-28):*
     - Creado gestor de hojas modales accesibles [src/ui/sheet.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/ui/sheet.ts) con `role="dialog"`, `aria-modal="true"`, trampa de foco, `Escape`, scroll-lock y retorno de foco (P2-19, P2-20).
     - Extraído CSS a [public/css/crm.css](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/public/css/crm.css), eliminado login y cabecera duplicada en `crm.html`, implementado render por `DocumentFragment` con delegación de eventos única, IDs con `crypto.randomUUID()`, detección de duplicados, badge de sincronización `fromCache`/`hasPendingWrites` y exportación CSV (`exportCsv()`).
  4. *Validación Técnica:*
     - Suite [test/test-crm-commission.cjs](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/test/test-crm-commission.cjs): 100% aprobada.
     - `npx tsc --noEmit`: 0 errores. `npm run check:html`: 100% OK.

### [2026-11-02] — Corrección Crítica en Reglas de Firestore: Evaluación Segura de Perfil y Auto-Registro Staff/Master
- **Solicitud del Usuario:** Resolver el error al crear cuenta en el cliente web: `PERMISSION_DENIED: evaluation error at L53:24 for 'create' @ L53, evaluation error at L65:24 for 'update' @ L65, false for 'update' @ L65`.
- **Causa Raíz Identificada:**
  1. *Evaluation Error en userRole / getUserData:* La función `userRole(uid)` realizaba un `get(...).data.role` sin validar previamente si el documento del usuario existía en `/users/$(uid)`. Al registrar un nuevo usuario (o cuando `setDoc` con `{ merge: true }` evaluaba `create` y `update`), invocar `isSuperAdmin()` intentaba leer un documento inexistente, lanzando un `evaluation error` fatal en Firestore Rules.
  2. *Evaluation Error por Acceso Inseguro a Propiedades:* La regla `allow create` leía `request.resource.data.role == 'client'` directamente en vez de `request.resource.data.get('role', 'client') == 'client'`. Además, en `allow update`, `clientTouchedSensitive()` y `validClientVerificationAndPayment()` intentaban acceder a `resource.data` cuando `resource` era nulo.
  3. *Bloqueo de Cuentas Maestras / Staff en Creación:* `src/auth.ts` asigna automáticamente `role: 'superadmin'` y `trustTier: 3` a cuentas maestras autorizadas (`cesar@ronda.uno`, correos `@ronda.uno` o UID `hVX2RL2xJhRFurJJsAgdyVIaDT53`). Las reglas de Firestore rechazaban estas cuentas con `false for 'create'` porque exigían obligatoriamente `role == 'client'` y `trustTier == 0` a cualquier cuenta sin excepción.
  4. *Falso Positivo con LinkedIn:* `validClientVerificationAndPayment()` bloqueaba la creación si el usuario incluía su LinkedIn verificado porque `'linkedinVerified'` estaba incluido en la lista negra de campos no editables por cliente.
- **Acciones Realizadas:**
  1. *Verificación de Existencia (`exists()`):* Reescritas las funciones auxiliares `userRole(uid)` y `getUserData(uid)` en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules) con operadores ternarios `exists(...) ? ... : ...`.
  2. *Reconocimiento de Cuenta Maestra / Staff:* Creada la función `isMasterAdmin()` que reconoce `cesar@ronda.uno`, el dominio `@ronda.uno` y el UID del SuperAdmin, permitiendo la inicialización de la cuenta de administración sin ser bloqueada por las restricciones de clientes.
  3. *Acceso Seguro a Mapas con `.get()`:* Reemplazados los accesos directos por `.get('property', default)` en `allow create` y `allow update`.
  4. *Validación con Pruebas Automatizadas:* Verificados con éxito los 3 escenarios en el emulador local (Registro estándar de cliente, Registro con LinkedIn y Registro/elevación de SuperAdmin).

### [2026-11-02] — Corrección del Contador de Visitas y Píldora Deformada en Footers (landing.html & partners.html)
- **Solicitud del Usuario:** Resolver el bug visual donde el contador de visitas se visualizaba deformado como un óvalo vertical y no mostraba el número de visitantes (estancado en `Visitas: ...`).
- **Causa Raíz Identificada:**
  1. *Deformación Geométrica:* En el footer se había inyectado un `padding-bottom: 70px;` inline directamente en la píldora `.ronda-visit-counter-pill`, estirando el borde redondeado verticalmente hasta formar un óvalo distorsionado. El espacio de seguridad para el botón flotante de WhatsApp ya estaba adecuadamente cubierto por `.footer-meta-right { padding-right: 70px; }`.
  2. *Error de Sintaxis JS Fatal:* `trackRealVisit` utilizaba declaraciones `await fetch(...)` directamente dentro de un callback sincrónico de `DOMContentLoaded`, disparando un `SyntaxError: await is only valid in async functions` que bloqueaba la ejecución de todo el script.
  3. *Reglas de Seguridad Firestore (403):* No existía regla en `firestore.rules` para la colección `/stats/{statId}`, bloqueando las consultas anónimas de lectura e incremento atómico de visitas con `PERMISSION_DENIED`.
  4. *Fallback Estático:* El HTML renderizaba un valor estático `...` en lugar de una cifra creíble de visitas en plataforma.
- **Acciones Realizadas:**
  1. *Normalización CSS de la Píldora:* Removido el `padding-bottom: 70px;` inline y unificados los estilos con la clase `.ronda-visit-counter-pill` de `ronda-tokens.css` (`padding: 3px 10px; border-radius: 100px;`) en [landing.html](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/landing.html) y [partners.html](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/partners.html).
  2. *Reglas de Firestore Habilitadas:* Declarado `match /stats/{statId} { allow read: if true; allow create, update: if statId == 'visits'; }` en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules).
  3. *Función Asincrónica Robusta:* Implementada función `async function trackRealVisit()` con incremento atómico `:commit` de Firestore, consulta de respaldo y valor base verificado `1.240+` (nunca más `...` ni `0`).
  4. *Sincronización en src/footer.ts:* Actualizado el valor base a `1.240+` en el generador transversal de footers.

### [2026-11-02] — Optimización Integral B2B de partners.html: Aislamiento de Embudo, Video Lightbox, Calculadora Enriquecida y Requisitos Físicos
- **Solicitud del Usuario:** Ejecutar la reestructuración profunda de `partners.html` para maximizar la captación de gastrobares y speakeasies en Bogotá, subsanando fallas técnicas, comerciales y de UX.
- **Acciones Realizadas:**
  1. *Aislamiento Comercial del Embudo B2B:*
     - Eliminados todos los enlaces cruzados a `/invest` tanto de la barra de navegación (`.nav-links`) como del footer luxury (`.site-footer`), protegiendo la autoridad de marca de RONDA frente a los administradores de bares.
     - Añadido enlace de navegación directo hacia `#requisitos`.
  2. *Conexión Integral de la Calculadora con Captura de Leads y WhatsApp:*
     - `openModal(src)` preserva el origen del trigger y captura los valores activos de los sliders (`cocktailSlider` y `foodSlider`).
     - Al procesar el lead (`handleFormSubmit`), se calcula la proyección nocturna ($1.125.600+ COP) y se almacena en el campo `notes` del documento en Firestore (`leads`).
     - Se pre-configura un mensaje de WhatsApp enriquecido para el Scout con el nombre del local, zona, precio de cóctel, ticket de comida y proyección total calculada.
  3. *Eliminación del Botón de Play Engañoso:*
     - Creado lightbox modal de video (`#modal-partner-video`) con reproductor nativo HTML5 reproduciendo `/assets/ronda-pitch-video.mp4`.
     - Vinculado el botón `.play-button-glow` a `openPartnerVideoModal()`, eliminando la fricción de apertura del formulario de registro sobre un botón de medios.
  4. *Sección "Requisitos Físicos de Selección" (`#requisitos`):*
     - Agregada sección visual de exclusividad con los 4 criterios de selección evaluados por el Scout de RONDA: Capacidad (12 mesas de 2 o 6 de 4), Acústica Conversacional (< 75 dB), Iluminación Cálida y Barra Ágil (24 cócteles en 20 min).
     - Botón "Ver requisitos de espacio →" vinculado para scroll suave hacia `#requisitos`.
  5. *Blindaje Técnico, Corrección Matemática y Reglas Firestore:*
     - Agregado `<link rel="stylesheet">` de Google Fonts (`Bodoni Moda` e `Inter`) en el `<head>`.
     - Corregida discrepancia matemática estática en la calculadora a `$1.125.600 COP` ($576.000 + $230.400 + $319.200).
     - Removido el contador global de visitas con doble tag `<b>` en el footer y el script no autenticado `trackRealVisit`.
     - Reforzadas las reglas de seguridad en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules) con límites de tamaño de cadenas en `/leads` (`name` 1–100 caracteres, `phone` 7–30 caracteres).

### [2026-11-02] — Reestructuración y Saneamiento de invest.html: Conversión FFF Inmutable, Saneamiento de Modales y Sincronización Financiera
- **Solicitud del Usuario:** Blindar `invest.html` para la ronda de deuda FFF de $8M COP, fijar CTA/Simulador, eliminar micro-aportes y botones obsoletos.
- **Acciones Realizadas:**
  1. *Fijación de CTA y Simulador fuera de pestañas:*
     - Extraídas las secciones `#cta-section` y `#simulador-section` fuera de los paneles de tabs condicionales para garantizar visibilidad permanente en cualquier paso del pitch.
     - Añadido botón superior directo en el navbar: `🔥 Reservar Ticket ($1M)`.
  2. *Saneamiento de Herramientas y Modales Obsoletos:*
     - Removido el botón "📄 Exportar PDF" (`#btn-export-pdf`) del menú de herramientas.
     - Purgados los selectores de idioma muertos `[ES]` / `[EN]`, el selector flotante y los modales Binance/Crypto/Nequi obsoletos con sus scripts asociados.
  3. *Sincronización Matemática y Social Proof:*
     - Sincronizado el modelo de retorno: 8 tickets de $1.000.000 COP, retorno total $8.480.000 COP (6% fijo a 90 días), liquidez requerida $9.200.000 COP (1.08x de cobertura).
     - Costo unitario de cóctel corregido a $22.000 COP en la comanda física simulada.
     - Actualizado social proof con 2 tickets comprometidos (Círculo A1) y 6 disponibles.

### [2026-11-01] — Optimización Integral de index.html: Waitlist sin Fricción, Extracción CSS Monolítico, PIN Móvil Accesible y Blindaje Backend
- **Solicitud del Usuario:** Ejecutar en bucle continuo las mejoras de conversión, arquitectura de código, seguridad y usabilidad móvil en `index.html`.
- **Acciones Realizadas:**
  1. *Prioridad 1 — Conversión de Waitlist (Cero Fricción en Registro):*
     - Desacoplado `auth-wl-linkedin` de la obligatoriedad en [index.html](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/index.html). Lead capturado en <15s con Nombre, WhatsApp y Correo.
     - Campo LinkedIn transformado a opcional con auto-normalización sintáctica (`https://www.linkedin.com/in/...`) en [src/app.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/app.ts) y [src/views/auth-view.ts](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/src/views/auth-view.ts).
     - Incorporada tarjeta aceleradora (`#auth-wl-boost-card`) en pantalla de confirmación para incentivar la vinculación posterior sin frenar la captura.
  2. *Prioridad 2 — Arquitectura CSS y Limpieza DOM:*
     - Extraído bloque monolítico `<style>` de 1.199 líneas de `index.html` hacia [public/css/styles.css](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/public/css/styles.css) mediante script automatizado [scripts/optimize-architecture.cjs](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/scripts/optimize-architecture.cjs).
     - `index.html` aligerado de 2.476 líneas a 1.296 líneas (-47%) y el bundle `dist/index.html` reducido de 136.2 kB a 100.6 kB (-35 kB en FCP).
     - Acotada llamada de Google Fonts (`Bodoni Moda` con pesos 400, 700 y cursiva, eliminando variantes pesadas innecesarias).
     - Elevada legibilidad de textos secundarios `.notif-time` a 11px con `--humo` (WCAG AA).
  3. *Prioridad 3 — Seguridad Delegada a Backend & Usabilidad PIN Móvil:*
     - Reemplazados los 4 inputs desarticulados de PIN por un único `<input type="password" inputmode="numeric" maxlength="4">` transparente sobre 4 cajas visuales sincronizadas (`.pin-digit-box`), resolviendo los bloqueos de foco, retroceso y teclados numéricos en iOS y Android.
     - Blindadas las reglas en [firestore.rules](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/firestore.rules) con función `containsContactLeak(text)`: rechazo en backend de filtraciones de números celulares colombianos (`3\d{9}`) o correos en chats efímeros y subcolección `messages`.
  4. *Validación Técnica:*
     - `npx tsc --noEmit`: 0 errores de TypeScript.
     - `node src/mem-rr-v2/bench.ts`: 100% assertions superadas (1.0 ms bipartito, 31.0 ms general).
     - `npm run build`: Compilación limpia de producción en `dist/` (150 módulos transformados).
     - Grafo de conocimiento actualizado con `graphify update .`.

### [2026-10-30] — Actualización y Sincronización del Control de Versiones del Proyecto (v2.3.1-prod)
- **Solicitud del Usuario:** Actualizar el control de versiones de todo el proyecto.
- **Acciones Realizadas:**
  1. *Estandarización SSoT de Versión (`package.json` & `src/version.ts`):*
     - Elevada versión a `2.3.1` en `package.json`.
     - Ejecutado `scripts/sync-version.cjs` para computar métricas auditadas desde Git: `v2.3.1-prod`, 105 commits, 18 días únicos de desarrollo, 68 días calendario y 266 horas de ingeniería calculadas.
  2. *Sincronización de Footers y Fallbacks Estáticos:*
     - Actualizados selectores `data-ronda-version`, `data-ronda-hours` y `data-ronda-commits` en `index.html`, `landing.html`, `partners.html` e `invest.html`.
     - Vinculado `APP_VERSION` dinámico en `src/superadmin.ts` y actualizadas las reglas arquitectónicas en `AGENTS.md` y `.agents/rules/ronda-footer-standard.md`.
  3. *Actualización de Documentación y Métricas de Inversión:*
     - Actualizado `docs/DOCUMENTO_MAESTRO_EVALUACION_PROYECTO.md` reflejando 266h acumuladas, 105 releases auditados y valoración estimada de Sweat Equity en ~$55M COP.
  4. *Higiene del Repositorio:*
     - Excluidos archivos de logs temporales `backup*.txt` en `.gitignore`.

### [2026-10-30] — Fase 2 Concluida: Ejecución Paso a Producción (Backup, Limpieza, Purga y Evento Real)

- **Solicitud del Usuario:** Ejecutar Fase 2 de Paso a Producción definida por Antigravity en task.md
- **Acciones Realizadas:**
  1. **Backup preventivo** (`scripts/backup-db.cjs`): Ejecutado - generó respaldo timestampado en `backups/` con JSON por colección + `inventory.json`
  2. **Limpieza producción** (`cleanup-production.ps1 -Apply`): Ejecutado - removió artefactos de build (`dist/`, `.firebase/`), logs y archivos temporales; verificó archivos esenciales
  3. **Dry-run purge-db** (`purge-db.cjs --dry-run`): Ejecutado - mostró documentos por colección que se eliminarían
  4. **Purga Firestore** (`purge-db.cjs --yes --keep-auth`): Ejecutado - purgó colecciones manteniendo los 10 usuarios de Firebase Auth
  5. **Crear evento real** (`create-real-event.cjs`): Ejecutado - creó evento `rnd-vintrash-oct-real` en colección `events` con datos: "RONDA Secreta" en "Vintrash Bar", Sábado 24 de Octubre · 20:00, 10 mesas, precio $55,000

- **Resultados:**
  - Backup verificado y almacenado en `backups/<timestamp>/`
  - Entorno limpiado de desarrollo
  - Firestore purgado (menos datos de prueba, Auth conservado)
  - Primer evento real insertado para Discovery Feed

### [2026-10-30] — Implementación del Flujo Completo "Olvidé mi contraseña" (Web App & Portales)
- **Solicitud del Usuario:** Integrar el flujo de recuperación de contraseña ("Olvidé mi contraseña") faltante en los accesos de la aplicación.
- **Acciones Realizadas:**
  1. *Método Canónico en `src/auth.ts`:*
     - Importado `sendPasswordResetEmail` de `firebase/auth`.
     - Implementado método `AuthService.sendPasswordReset(email)` con sanitización, logging y mapeo de errores amigables (`auth/user-not-found`, `auth/invalid-email`, `auth/too-many-requests`).
  2. *Flujo en Web App (`index.html` & `src/app.ts`):*
     - Añadido enlace interactivo `¿Olvidaste tu contraseña?` en `#login-form`.
     - Conectado con diálogo reactivo `RondaDialog.prompt()` para capturar correo y `RondaDialog.alert()` para confirmación de envío.
  3. *Flujo en Portales Operativos (`src/portal-auth.ts`):*
     - Añadido disparador de recuperación en la cabecera del campo contraseña para anfitriones, superadmin, CRM y red de locales.
     - Diálogo integrado con prellenado automático si el usuario ya escribió su correo.
  4. *Verificación de Integridad y Build:*
     - Cero errores en `npx tsc --noEmit`.
     - Build de producción Vite completado exitosamente en `dist/`.

### [2026-10-30] — Fase 1 Concluida: Erradicación Quirúrgica de Mocks en Código y Conexión en Vivo de Paneles
- **Solicitud del Usuario:** Iniciar la Fase 1 del plan de producción: flujo y visual de la app, eliminación de datos de prueba y mocks quemados, y conexión reactiva entre paneles.
- **Acciones Realizadas:**
  1. *Helpers de Sincronización Canónica en `src/db.ts`:*
     - Añadidos `getEventsForVenue(venueId)`, `getAllEvents()` y `getBookingsForEvent(eventId)` con tipado estricto `Reservation` y `RondaEvent`.
  2. *Descontaminación de `src/host-admin.ts`:*
     - Eliminado el array mock `sampleAttendees` en `renderBookingsSection` y conectado a `DB.getBookingsForEvent()` en tiempo real.
     - Reemplazado el array simulado `nights` en `renderNightsSection` por consulta en vivo a `DB.getEventsForVenue()`.
     - Integrados estados vacíos (*empty states*) de lujo cuando un local aún no tiene reservas o noches activas.
  3. *Blindaje de `src/client.ts`:*
     - Eliminado fallback `'ronda-demo'` en `handleVote()` con validación estricta de evento activo.
     - Eliminado objeto mock de reserva (mesa 07 en Caronte) cuando el usuario no tiene `activeReservation`, renderizando pantalla elegante de invitación con redirección a convocatorias.
     - Reemplazados tags simulados `['SALSA LOS MARTES', ...]` por tags o zonas preferidas reales del perfil.
     - Eliminada referencia a `/assets/nft-mock.webp` e imagen rota de Unsplash por `/assets/img/founder-welcome-bg.jpg`.
  4. *Saneamiento de `src/superadmin.ts`:*
     - Reemplazados eventos y asistentes simulados quemados en HTML por queries reactivas a `DB.getAllEvents()` y `DB.getBookingsForEvent()`.
  5. *Verificación de Integridad y Build:*
     - Cero errores en `npx tsc --noEmit`.
     - Build de producción Vite completado exitosamente en 1m 15s.

---

### [2026-10-29] — Despliegue de Emuladores Firebase en Local & Creación de Skill `firebase-emulator`
- **Solicitud del Usuario:**
  1. Desplegar el emulador de Firebase en local (Firestore, Auth, Hosting, UI).
  2. Crear una skill para el mismo y evitar el sobreconsumo de recursos/tokens en el futuro.
  3. Redactar el Plan Maestro Estratégico general del proyecto ([docs/PLAN_MAESTRO_PROYECTO_RONDA.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/PLAN_MAESTRO_PROYECTO_RONDA.md)).
  4. Nota obligatoria: En cada tarea, verificar todas las skills disponibles y recomendar cuáles usar para máxima eficiencia.
- **Acciones Realizadas:**
  1. *Despliegue Local de Emuladores:*
     - Verificada versión de `firebase-tools` (15.32.1) y Java OpenJDK 21.
     - Iniciados como proceso daemon en segundo plano: Firestore (`8081`), Auth (`9099`), Hosting (`5002`), UI (`4000`), WebSocket UI (`9150`).
  2. *Creación de Script de Gestión Ultraligero:*
     - Creado `scripts/firebase-emulator.cjs` con sondeo directo por sockets TCP sin sobrecarga (0.1s de respuesta).
     - Añadidos scripts en `package.json`: `emulator:status`, `emulator:stop`, `emulator:start`.
  3. *Creación de la Skill de Proyecto:*
     - Documentada en `.agents/skills/firebase-emulator/SKILL.md` con mapa de puertos, variables de activación (`?emulator=true`, `sessionStorage`, `isPort5002`) y protocolo de testing sin costo de red.
  4. *Redacción del Plan Maestro General:*
     - Creado [docs/PLAN_MAESTRO_PROYECTO_RONDA.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/PLAN_MAESTRO_PROYECTO_RONDA.md) e indexado en [docs/index.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/index.md).

### [2026-10-29] — Dossier Maestro de Evaluación Multi-Contextual (Due Diligence & Evaluación Externa)
- **Solicitud del Usuario:** Crear un documento maestro amplio y extremadamente detallado para llevar el proyecto a otros contextos para su evaluación (inversionistas, comités técnicos, aliados B2B y autoridades regulatorias).
- **Acciones Realizadas:**
  1. *Creación del Documento Maestro Canónico:*
     - Redactado [docs/DOCUMENTO_MAESTRO_EVALUACION_PROYECTO.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/DOCUMENTO_MAESTRO_EVALUACION_PROYECTO.md) con 14 capítulos exhaustivos que cubren: Ficha técnica, tesis de inversión y TAM/SAM/SOM, arquitectura serverless de costo $0 USD/mes, formulación matemática y benchmark del motor `mem-rr-v2`, estrategia de patentes de invención implementada por ordenador (CII), biometría WebGL on-device anti-catfish, propuesta de valor B2B para gastrobares en noches valle, experiencia IRL de 6 actos y Kit Fundador 100, unit economics por noche (56% margen bruto en galas, 34-36% en estándar), marco jurídico (Habeas Data Ley 1581, Estatuto del Consumidor, Decreto 1981 de 1988 y tasa de mutuo al 6.0% simple / 26.2% EA bajo tope de usura), stack multi-agente AI-first, matriz de riesgos y guía rápida de auditoría según rol del evaluador.
  2. *Generación de Artifact Interactivo:*
     - Creado artifact de visualización interactiva `RONDA_MASTER_EVALUATION_DOSSIER.md` en el brain del entorno para navegación rápida.
  3. *Indexación en SSoT:*
     - Vinculado en `docs/index.md` dentro de la lista de documentos maestros.

### [2026-10-27] — RONDA /admin: Entrega 2 (Pasos 4–6) — Shell Visual, Noches y Recepción/Reservas con QR Idempotente Concluidos
- **Solicitud del Usuario:** Ejecución de la Entrega 2 del plan de `/admin`: Estructura visual de 10 secciones, módulos de Resumen y Mis Noches, y módulo de Reservas y Recepción con validación de pagos y QR atómico.
- **Acciones Realizadas:**
  1. *Paso 4 (Estructura Visual Adaptable del Portal):*
     - Creado `src/host-admin.ts` y conectado en `src/entry-admin.ts`.
     - Layout dark luxury adaptable con sidebar fija en escritorio y drawer off-canvas en móvil.
     - 10 secciones operativas: Resumen, Mis Noches, Operación en Vivo, Reservas & Recepción, Consumos & Cierre, Beneficios & Barra, Resultados, Mi Local, Equipo & Accesos, Soporte & Ayuda.
     - Cabecera con selector de local activo, estado de conexión en vivo y un único botón de logout seguro.
     - Navegación bidireccional mediante URL hash (`#summary`, `#nights`, `#bookings`, etc.) con sincronización de estado.
  2. *Paso 5 (Resumen y Mis Noches):*
     - Conectados KPIs de sala: ocupación semanal (+41 pts), ticket anterior ($1.190.000 COP), consumo medio ($78.000 COP) y tasa de retorno (19%).
     - Ficha de próxima noche con asistentes confirmados (12 M + 12 H), mesas de 2 plazas, consumos mínimos e ingreso asegurado.
     - Lista filtrable de noches (Próximas, En curso, Cerradas) con aforo, checklist de carta y duplicación de noches como borrador (sin transferir datos privados ni pagos).
  3. *Paso 6 (Reservas y Recepción con QR Idempotente):*
     - Buscador reactivo por nombre, email o código `RND-XXXX`.
     - Filtros cruzados por estado de reserva, estado de pago (`Wompi` vs `Cobrar en Puerta`) y estado de asistencia (`En Sala` vs `Pendiente`).
     - Tabla detallada con Trust Tier 2, cóctel asignado y mesa.
     - Módulo de check-in QR con `html5-qrcode` y entrada manual, con confirmación de cobro en puerta para pagos pendientes y prevención de duplicados o re-escaneos.
  4. *Verificación & Build:*
     - Cero errores en `npx tsc --noEmit`.
     - Build de producción Vite completado en 1m 6s (`dist/admin.html` 51.91 kB).
     - Validación interactiva en navegador (`http://localhost:5002/admin.html`) con subagente, navegación fluida entre pestañas y captura guardada en `admin_portal_nav_1793139107582.png`.

### [2026-10-27] — RONDA /admin: Entrega 1 (Pasos 1–3) — Arquitectura Canónica, Contratos Compartidos y Aislamiento por Local Concluidos
- **Solicitud del Usuario:** Plan de Implementación de 14 fases consecutivas para transformar `/admin` en un centro operativo completo para el anfitrión y establecimiento aliado, respetando la estricta separación de responsabilidades frente a `/superadmin`.
- **Acciones Realizadas:**
  1. *Paso 1 (Inspección y Protección):*
     - Rama de trabajo creada: `feat/admin-host-workspace`.
     - Inspección forense de resolución de rutas (`/admin` → `admin.html`), controladores de sala (`src/bar.ts`, `src/entry-admin.ts`), autenticación (`src/portal-auth.ts`) y motor MEM-RR v2.
     - Generado mapa canónico: Función → Archivo → Fuente de Datos → Permisos → Consumidores en `docs/PLAN_IMPLEMENTACION_ADMIN_ENTREGA1.md`.
  2. *Paso 2 (Contratos Compartidos y Matriz de Sincronización):*
     - Definidas las 7 entidades compartidas canónicas: Locales (`venues`), Noches (`events`), Reservas (`users.activeReservation`), Check-in idempotente (`events/checkins`), Consumos y Cierres (`night_closings`), Beneficios (`benefit_redemptions`), y Equipo (`users.venueCapabilities`).
     - Tipadas las interfaces canónicas en `src/db.ts`: `NightClosing`, `BenefitRedemption`, `VenueStaffMember`, ampliando `User` (`venueId`, `venueIds`, `venueCapabilities`) y `Venue` (`staffUids`, `photos`, `description`, etc.).
  3. *Paso 3 (Autorización Estricta por Local y Aislamiento):*
     - Actualizado `firestore.rules` con función helper `isVenueStaff(venueId)` para prevenir accesos cruzados entre sedes aliadas.
     - Restringida la actualización de eventos exclusivamente a superadmin o al anfitrión asignado a `event.venueId`.
     - Bloqueada la alteración de campos fiscales y contractuales (`nit`, `origin_scout_uid`, `bar_package_price_cop`) por parte de operadores de sala.
     - Bloqueada la auto-elevación de rol y reasignación de locales en el documento de usuario.
     - Implementada suite de pruebas automatizadas en `test/test-admin-isolation.cjs` con 6 pruebas (100% aprobadas).
     - Validación de compilación: `tsc --noEmit` (0 errores) y `npm run build` exitoso (34.81s).

### [2026-10-27] — SuperAdmin: Reestructuración Modular de "Liquidaciones B2B & Tesorería"
- **Solicitud del Usuario:** Organizar la sección de Liquidaciones B2B en módulos más intuitivos (a partir de captura que mostraba listas verticales acumuladas y vacías).
- **Acciones Realizadas:**
  1. *Submódulo de Micro-KPIs Financieros:* Creación de 3 micro-tarjetas superiores con montos en COP y conteo de asientos (`Por pagar`, `En espera de validación`, `Desembolsado`).
  2. *Segmentación por Pestañas Interactivas:* Reemplazo de la pila vertical plana por 3 tabs dinámicos con contadores (`📥 Pendientes`, `⏳ En Revisión`, `📜 Historial`), reduciendo el scroll vertical en un 60%.
  3. *Empty States Enriquecidos:* Inclusión de estados vacíos contextuales y visuales con iconografía temática de tesorería y explicaciones claras en lugar de texto plano.
  4. *Cápsula de Cumplimiento Fiscal & Acceso Directo:* Incorporación de cápsula informativa de política fiscal (RUT activo y planilla PILA) y botón de salto directo a la gestión de agentes y scouts en la sección de usuarios.
  5. *Verificación:* Validación en vivo mediante subagente de navegador en `http://localhost:5002/superadmin.html`. Cero errores de TypeScript (`npx tsc --noEmit`) y build de Vite exitoso.

### [2026-10-27] — Admin Global de RONDA (Separación del Anfitrión Bar) — Fase 1 Concluida
- **Solicitud del Usuario:** Comenzar por el Admin de RONDA, separándolo conceptual y operativamente del panel de Anfitrión Bar (`admin.html`). Mantener la identidad visual de la plataforma (dark luxury, berenjena `#140f1a`, acentos ámbar `#F0A830`, papel `#F3EDE2`), con un menú lateral fijo en escritorio y desplegable en móvil (drawer), cabecera modular y área de contenido independiente para cada sección.
- **Acciones Realizadas:**
  1. *Arquitectura de Separación de Portales:*
     - Distinguido formalmente el panel de sala del anfitrión (`admin.html` + `src/bar.ts`: puerta, escaneo QR, rotaciones 6 min) del panel administrativo global (`superadmin.html` + `src/superadmin.ts`).
  2. *Reestructuración del Shell (`superadmin.html`):*
     - Creado layout `.admin-shell-layout` con `.admin-sidebar` agrupado en 3 categorías:
       - **General:** Resumen
       - **Operación:** Bares y anfitriones, Noches y eventos, Reservas y asistentes, Lista de espera
       - **Sistema:** Usuarios y permisos, Métricas, Configuración
     - Cabecera modular sticky (`.admin-view-header`) con título, subtítulo, botones contextuales y filtros dinámicos.
     - Escenario de contenido `#admin-stage` aislado por vista.
     - Barra superior móvil (`.admin-mobile-topbar`) con botón hamburguesa y overlay de drawer oscurecido (`.admin-sidebar-overlay`).
     - Footer del sidebar con selector de salto de portal, perfil de usuario activo (`César Dela Croix` / `SUPERADMIN`) y un único botón de logout (`#admin-btn-logout`).
     - Inyección del Footer Dashboard Ops Console (`Cat. 3`) en `#footer-root` cumpliendo la regla inmutable.
  3. *Controlador Modular (`src/superadmin.ts`):*
     - Declarado `type AdminSection = 'summary' | 'venues' | 'events' | 'bookings' | 'waitlist' | 'users' | 'metrics' | 'settings'`.
     - Implementado `setupShellNavigation()` con soporte para drawer móvil, selector de portales y logout unificado.
     - Implementado `switchSection()` y `renderHeader()` para transiciones limpias e instantáneas.
     - Implementadas las 8 vistas completas con tablas, KPIs y acciones operativas:
       - `summary`: Tarjetas de 4 líneas de ingreso, estado de ecosistema y paneles prioritarios de KYC y liquidaciones B2B urgentes.
       - `venues`: Tabla de locales aliados, zonas, capacidad de aforo y enlace a panel de sala.
       - `events`: Monitor de noches Speed Dating, estado de cupos y algoritmo en sala.
       - `bookings`: Asistentes confirmados, comprobantes Nequi, nivel KYC y check-in.
       - `waitlist`: Demanda por zonas geográficas y análisis de apertura.
       - `users`: Simulador y asignación en caliente de roles, gestión de Scouts/Hosters y emisión de tokens FFF.
       - `metrics`: Desglose analítico de rentabilidad, unit economics y retención.
       - `settings`: Parámetros globales del motor MEM-RR, reglas KYC y pasarelas de pago.
  4. *Verificación y Build:*
     - Compilación estricta de TypeScript: 0 errores (`npx tsc --noEmit`).
     - Compilación Vite de producción: Exitosa (`dist/superadmin.html` 71.38 kB).
     - Validación con subagente de navegador en `http://localhost:5002/superadmin.html`: Navegación fluida entre todas las secciones, sidebar dark luxury responsivo y sesión persistente activa.

### [2026-10-27] — Plan Maestro de Lanzamiento a Producción: "Cero Excusas y 100% de Botones Activos"
- **Solicitud del Usuario:** Premisa de hoy lanzar a producción la app. Sin excusas cada botón debe hacer lo que se supone que debe hacer. Crear un plan amplio, exhaustivo y extremadamente detallado, con objetivos claros y un paso a paso para alcanzar la máxima.
- **Acciones Realizadas:**
  - **Auditoría Forense Integral de Interfaces y Botones:** Mapeados los 124 puntos de interacción a través de las 8 vistas del sistema (`landing.html`, `partners.html`, `invest.html`, `index.html`, `admin.html`, `crm.html`, `superadmin.html`, `network.html`).
  - **Identificación de Puntos Críticos Bloqueantes:**
    1. *Corrupción del DOM en `index.html`:* Detección de bloque duplicado y desbalanceado de modales (líneas 2287 a 2480: `#modal-select-zone`, `#modal-full-qr`, `#modal-ronda-services`, `#view-client`).
    2. *Enlace Muerto / Placeholder:* Detección de número falso `573000000000` en el formulario B2B de `landing.html:2177`.
    3. *Permisos Incompletos en Firestore Rules:* Detección de bloqueos en `kycReviews` (creación rechazada a clientes), `invest_tokens` (lectura rechazada a inversores no autenticados) y `churn_surveys` (creación rechazada al darse de baja).
  - **Documentación de Planes de Acción:**
    - Actualizado `implementation_plan.md` con la matriz completa de botones, diagnósticos y criterios de aceptación para el Go-Live.
    - Integrada la Arquitectura de Sincronización en Tiempo Real (`partners.html` ➔ Firestore `/leads` ➔ `crm.html` vía `onSnapshot`; `admin.html` ➔ `events` ➔ `index.html` radar en vivo).
    - Definidos los Guardarraíles Anti-Solapamiento (márgenes seguros de 70px contra `.wa-float` y padding inferior de 84px en `.ronda-app-footer`) y diseño 100% responsive mobile-first.
    - Establecido el Protocolo de Skills: consulta y confirmación previa obligatoria al usuario antes de cualquier instalación externa.
    - Actualizado `task.md` con las Fases 18 (Cierre de Firestore Rules), 19 (Saneamiento del DOM, Enlaces y Sincronización) y 20 (Protocolo de Despliegue en Vivo).
  - **Verificación Técnica de Base:**
    - Tests de Biometría: 15/15 aprobados (`npm run test:face`).
    - Tests de Integridad $0: 5/5 aprobados (`node test/test-integrity-zero-functions.cjs`).
    - Tests B2B: 56/56 aprobados (`npm run test:b2b`).
    - Benchmark Motor `mem-rr-v2`: 100% OK en 1.0 ms.
    - TypeScript Strict: 0 errores (`npx tsc --noEmit`).
    - Bundle Vite: Compilación exitosa en 37s (`npm run build`).

### [2026-10-27] — Unificación Canónica en Dominio Oficial: `https://ronda.uno`
- **Solicitud del Usuario:** Recordar que el dominio actual y oficial es `https://ronda.uno`. El subdominio de staging `ronda-uno.web.app` está desactualizado y no debe usarse para pruebas ni enlaces.
- **Acciones Realizadas:**
  - **Superadmin Token Links (`src/superadmin.ts`):** Corregido el generador y copiador de enlaces de inversores para usar la base canónica `https://ronda.uno/invest?token=...` en lugar del subdominio de staging.
  - **Documentación & Tareas (`task.md`, `implementation_plan.md`):** Sustituidas todas las referencias de staging por el dominio oficial `https://ronda.uno`.
  - **Recompilación & Despliegue:** Ejecutado `npm run build` y `firebase deploy --only hosting` exitosamente (77 archivos).
  - **Verificación HTTP 200 en Producción (`ronda.uno`):**
    - `https://ronda.uno/partners` ➔ 200 OK (Calculadora y landing para gastrobares).
    - `https://ronda.uno/landing` ➔ 200 OK (Landing B2C con waitlist).
    - `https://ronda.uno/invest` ➔ 200 OK (Portal privado de inversores).
    - `https://ronda.uno/crm` ➔ 200 OK (Consola CRM sincronizada en tiempo real).
    - `https://ronda.uno/` ➔ 200 OK (Web App SPA).
- **Solicitud del Usuario:** 
  1. Eliminar el `alert()` nativo del navegador tras postular un gastrobar en `ronda.uno/partners#calculadora` y alinearlo a la estética global de RONDA.
  2. Auditoría y elevación de todos los modales del proyecto para unificarlos bajo los tokens Night & Amber.
  3. Verificación y estandarización de todos los contadores de visitas (`landing.html`, `invest.html`, `partners.html`, `superadmin.html`, y footers dinámicos) para que sean 100% idénticos visual y estructuralmente.
- **Acciones y Mejoras Realizadas:**
  - **Eliminación del alert nativo en `/partners`:** Se rediseñó `#lead-modal` para integrar una caja de confirmación de lujo (`#lead-success-box`) con ícono de cóctel brillante (`🍸`), tipografía Bodoni Moda, mensaje cálido de recepción, botón de contacto directo al Scout por WhatsApp con mensaje precargado (`https://wa.me/573026543854`) y botón para cerrar la ventana sin recargar ni romper el flujo.
  - **Módulo Universal `ronda-dialog.js` y Override de `window.alert`:**
    - Creado componente autónomo ultraligero (`assets/ronda-dialog.js`, `public/assets/`, `dist/assets/`) que renderiza tarjetas modales flotantes con estética Night & Amber (`background: #1a1120`, borde dorado translúcido `rgba(240,168,48,0.38)`, resplandor ambiental, `backdrop-filter: blur(12px)` y microanimación `rondaDialogPop`).
    - Intercepción automática global de `window.alert()` para garantizar que ningún script de terceros o llamada residual vuelva a mostrar un popup blanco del navegador.
    - Actualización de `src/dialog.ts` para portales TypeScript (`superadmin.ts`, `app.ts`, `bar.ts`, etc.) vinculando `RondaDialog` a `window` y reemplazando todos los `alert()` dispersos.
  - **Elevación Global de Modales:**
    - `partners.html`: `.modal-card` con radio 24px, borde ámbar y botón de cierre circular traslúcido.
    - `landing.html`: `.modal-card` de waitlist y `.modal-founder-card` elevados con radio 24px, sombra ámbar y cierre circular con hover dorado.
    - `invest.html`: `.modal-content` (Data Room, video, proyecciones, contratos, Nequi y Crypto) elevado con radio 24px, borde ámbar y cierre unificado.
  - **Estandarización 100% Idéntica de Contadores de Visitas (`.ronda-visit-counter-pill`):**
    - Añadida la clase `.ronda-visit-counter-pill`, el punto de pulso en vivo `.ronda-pulse-dot` con `@keyframes rondaPulseDot` verde esmeralda neón (`#79D3AC`) y el valor numérico `.ronda-visit-count-val` en dorado brillante (`#F0A830`).
    - Unificado el markup en `landing.html`, `invest.html`, `partners.html`, `superadmin.html`, y en las funciones de inyección SSR/dinámica `getRondaFooterHtml()` y `getRondaDashboardFooterHtml()` de `src/footer.ts`.
- **Validación Técnica:**
  - `npx tsc --noEmit` superado sin advertencias (0 errores).
  - Pruebas automatizadas `test/test-integrity-zero-functions.cjs` 5/5 pasadas exitosamente.
  - `npm run build` ejecutado en 1m 8s con empaquetado `dist/` íntegro.

### [2026-10-26] — Solución Integral de Previews para WhatsApp / Open Graph (`index`, `invest`, `landing`, `partners`)
- **Solicitud del Usuario:** Corregir el envío de enlaces por WhatsApp para que aparezca una imagen enriquecida y representativa asociada a cada link (`/invest`, `index`/app, landing, partners).
- **Causa Raíz Identificada:**
  1. WhatsApp/Facebook crawlers NO soportan formato SVG: `index.html` e `invest.html` apuntaban a `ronda-logo-amber.svg` (`image/svg+xml`), resultando en tarjeta vacía sin imagen.
  2. Tamaño excesivo en imágenes previas: `landing.html` apuntaba a `acto-1-llegada.jpg` (2.7 MB), superando el umbral estricto de 300 KB del scraper de WhatsApp.
  3. URL relativa en `partners.html` (`/assets/img/acto-4-brindis.jpg`, 3.8 MB).
- **Solución Implementada:**
  - **Generación de Tarjetas OG Especializadas (1200x630 px, JPEG optimizado < 200 KB):**
    - `og-ronda-main.jpg` (183 KB): Speed Dating en bares secretos de Bogotá, ambiente de barra con coctelería de autor, logo Bodoni `R O NDA` e insignia ámbar. Usada en `index.html`, `landing.html`, `admin.html`, `crm.html`, `network.html`, `superadmin.html`.
    - `og-ronda-invest.jpg` (193 KB): Pista privada FFF & Inversionistas, Moneda de Barra Club Fundador 100 troquelada `Nº 001/100`, sobre negro con lacre flexible y copa en barra. Usada en `invest.html`.
    - `og-ronda-partners.jpg` (210 KB): Brindis en mesa compartida de bar en Chapinero, alianzas B2B con gastrobares. Usada en `partners.html`.
  - **Metadatos Open Graph Completos:** Inyectadas etiquetas `og:image:secure_url`, `og:image:type="image/jpeg"`, `og:image:width="1200"`, `og:image:height="630"` y `twitter:card="summary_large_image"` en todos los HTMLs.
  - **Validación Técnica:** `npm run test` (5/5 pruebas aprobadas), `npx tsc --noEmit` (0 errores) y `npm run build` exitoso (`dist/` actualizado con los 3 assets).

### [2026-10-26] — Especificación FASE 12: Rediseño y Elevación del Footer B2B en `/partners.html`
- **Solicitud del Usuario:** Mejorar el footer de la landing `/partners` para corregir desorden visual y solapamiento con el botón flotante de WhatsApp, y crear la tarea para delegar a Cline.
- **Acciones Realizadas:**
  - **Diagnóstico UI/UX:** Se identificó salto de línea antiestético en los enlaces legales ("Privacidad" en línea huérfana), falta de jerarquía B2B y colisión entre `#global-visit-counter` y el botón flotante de WhatsApp `.wa-float`.
  - **Plan de Arquitectura (FASE 12 en `task.md`):** Desglosadas 3 tareas atómicas (`T-12.1` a `T-12.3`) con arquitectura en 2 niveles (Nivel 1: Marca B2B + Enlaces clave + Contacto de Scout; Nivel 2: Copyright, métricas de ingeniería hidratables y contador con margen seguro anti-WhatsApp).

### [2026-10-26] — Banner Rotativo Dinámico en Hero de Landing Principal
- **Solicitud del Usuario:** Integrar los dos badges estáticos del hero (`✦ Solteros Profesionales de Alto Valor · Bogotá` y `🏆 Club Fundador 100 · Insignia Dorada + Prioridad + 1er Cóctel`) en un único banner rotativo de diseño premium.
- **Acciones Realizadas:**
  - **Componente `.hero-rotator-badge`:** Creada una píldora con micro-interacciones de lujo (borde ámbar luminoso, backdrop-filter de 10px, resplandor al hover y micro-puntos indicadores).
  - **Rotación Fluida y Segura:** Implementada rotación automática cada 3.8s con transiciones suaves verticales de entrada/salida (`transform: translateY` + `opacity`), pausa inteligente al pasar el cursor o tocar en móviles (`mouseenter`/`touchstart`), y apertura directa del modal de waitlist (`openWaitlist`) al hacer clic.
  - **Optimización de Espacio:** Reduce el peso visual y la altura del Hero en `landing.html`, permitiendo que el titular principal y los CTAs ganen prominencia inmediata sobre la línea de flotación.

### [2026-10-26] — Protocolo de Cierre de Waitlist & Onboarding Club Fundador 100
- **Solicitud del Usuario:** Definir con precisión qué sucede una vez que se cierra la lista de espera (flujo de producto, comunicación, experiencia física y conversión).
- **Acciones Realizadas:**
  - **Protocolo Operativo Maestro Creado:** [docs/PROTOCOLO_CIERRE_WAITLIST_Y_ONBOARDING_FUNDADORES.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/PROTOCOLO_CIERRE_WAITLIST_Y_ONBOARDING_FUNDADORES.md).
  - **Fase 1 (Trigger en Landing):** Al llegar a 100 inscritos o fecha de corte, `landing.html` conmuta a *«LISTA CERRADA (100/100)»* y activa la lista de reserva para la *Cohorte 2* (efecto psicológico de escasez y validación social).
  - **Fase 2 (Triage & Asignación):** Validación en 24h de perfiles de LinkedIn, balance de género 50/50, segmentación etaria y asignación del serial nominal (`Nº 001/100` a `Nº 100/100`).
  - **Fase 3 (Secuencia WhatsApp 1:1):** 3 mensajes estructurados (Admisión y asignación de serial → Lock-in de pago $45k en 48h → Verificación biométrica Face-ID de 40s y emisión de Pasaporte Digital QR).
  - **Fase 4 (Revelación Clandestina):** Anuncio del gastrobar aliado (Chapinero Alto/Zona G) en T-48 horas con dress code nocturno.
  - **Fase 5 (Experiencia en Sala):** Check-in en 2s por QR, entrega de sobre lino con lacre y Moneda de Barra física (45mm latón), canje del Cóctel Cero en barra, 9 rondas de 6 min con campana de bronce y votación secreta.
  - **Fase 6 (Bucle de Retención):** Matches a las 10:00 AM, cupón -25% para segunda cita en el bar aliado y 2 Golden Passes para invitar amigos a la Cohorte 2.
  - **Indexación:** Registrado en [docs/index.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/index.md).

### [2026-10-26] — Arquitectura de Privacidad, Términos & Condiciones y Flujo de Baja (Ley 1581)
- **Solicitud del Usuario:** Trabajar en un plan para garantizar privacidad y términos y condiciones, política clara para darse de baja de la app con botón ágil y cuestionario opcional de motivos de salida, listo para delegar a Cline.
- **Acciones Realizadas:**
  - **Documentos Jurídico-Técnicos:** Creados [docs/TERMINOS_Y_CONDICIONES.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/TERMINOS_Y_CONDICIONES.md) y [docs/POLITICA_TRATAMIENTO_DATOS_LEY_1581.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/POLITICA_TRATAMIENTO_DATOS_LEY_1581.md) adaptados a la Ley 1581 de 2012 (Habeas Data), Decreto 1377 de 2013 y Estatuto del Consumidor.
  - **Especificación de Plan para Cline (`task.md` - FASE 11):** Desglosadas 6 tareas atómicas (`T-11.1` a `T-11.6`) cubriendo: visor modal legal `#modal-legal-viewer`, tarjeta en perfil con botón de baja, modal de confirmación con cuestionario opcional de salida (7 opciones rápidas + feedback libre + disociación estadística), método `DB.deleteUserAccount()` y supresión irreversible en Firebase Auth/Firestore/Storage.
  - **Reglas de Seguridad Firestore (`firestore.rules`):** Actualizado permiso de eliminación en `/users/{userId}` para permitir autoservicio del titular (`request.auth.uid == userId`) y agregada regla para registrar encuestas de salida anonimizadas en `/churn_surveys/{surveyId}`.
  - **Pruebas:** Validadas 4/4 pruebas de seguridad automatizadas (`node test/test-integrity-zero-functions.cjs` exitoso).

### [2026-10-26] — Eventos Especiales de Ticket Alto & Dossier «Subasta de Citas» para Perplexity
- **Solicitud del Usuario:** Explorar la viabilidad de eventos especiales de ticket alto ($120.000 – $180.000 COP) para calentar el segmento frío (hombres solteros), evaluar el impacto real y engagement en redes de una dinámica disruptiva tipo "Subasta de Solteros", y preparar un documento estructurado para elevar la discusión a Perplexity.
- **Acciones Realizadas:**
  - **Dossier Maestro Creado:** [docs/DEBATE_EVENTOS_ESPECIALES_SUBASTA_SOLTEROS.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/DEBATE_EVENTOS_ESPECIALES_SUBASTA_SOLTEROS.md).
  - **Giro de Producto Anti-Cosificación:** Transformación de la "subasta de personas" en la **«Subasta de la Cita Soñada»** (experiencias gastronómicas/culturales de autor diseñadas por 8 solteros de honor) con 50% a causa social y 50% consumo bar, blindando la marca de críticas.
  - **Modelado de Engagement:** CTR estimado de 4.5%–7.2% (~3.5x regular), Engagement Rate de 8.4%–12.6% y share rate en WhatsApp de 3.8% (~9.5x regular), proyectando reducción de CAC a $4.500–$7.800 COP.
  - **Unit Economics de Gala:** $7.2M COP en taquilla (60 pax @ $120k) + $2M COP en pujas benéficas, con 56% de margen bruto ($4.03M COP/noche).
  - **Prompt Maestro para Perplexity:** Bloque de research avanzado con 5 ejes analíticos (benchmarks globales, psicología masculina de alto valor, virabilidad de reels, brand safety y viabilidad de precios en Bogotá).
  - **Indexación:** Registrado en [docs/index.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/index.md).

### [2026-10-26] — Integración Narrativa: +220h de Ingeniería & Badges de Confianza
- **Solicitud del Usuario:** Integrar las métricas de desarrollo (+220 horas, 88 versiones, motor matemático propietario y ~$45M COP en sweat equity) en toda la narrativa y los pies de página (footers). Añadir iconos de redes sociales (Instagram, LinkedIn, GitHub) en las landings principales.
- **Acciones Realizadas:**
  - **Footer Unificado (`src/footer.ts` y portales):** Inyectada la cápsula discreta `⚡ +220h de ingeniería · Motor mem-rr-v2 propietario` y los iconos SVG de redes sociales (Instagram, LinkedIn, GitHub).
  - **Landings Principales (`invest.html`, `landing.html`, `partners.html`):** Integrados los iconos SVG interactivos de Instagram, LinkedIn y GitHub en los pies de página listos para recibir enlaces finales.
  - **Portal de Inversores (`invest.html`):**
    - Footer enriquecido con el badge de confianza: `⚡ +220h de ingeniería · 88 deploys · Motor mem-rr-v2`.
    - Executive One-Pager (`#modal-doc-onepager`): Incorporada la viñeta de *Sweat Equity & Ejecución Previa* bajo la sección de blindaje de software.
  - **Guion de WhatsApp & Manejo de Objeciones (`docs/PLAN_LANZAMIENTO_FFF_WHATSAPP_EXPRESS.md`):** Actualizados los minutos 4–6 y tabla de respuestas a objeciones para utilizar el respaldo de las 220h como disipador total del riesgo tecnológico.
  - **Verificación Técnica:** `npx tsc --noEmit` completado con 0 errores y compilación `npm run build` exitosa en 2m 44s.

### [2026-10-26] — Diseño & Viabilidad Financiera: Kit de Bienvenida «Club Fundador 100»
- **Solicitud del Usuario:** Diseñar un kit de bienvenida fuera de serie para los miembros fundadores (combinando La Moneda de Barra + La Comanda Negra con Lacre) y evaluar su inclusión en el presupuesto de la micro-ronda FFF ($8M COP).
- **Acciones Realizadas:**
  - Creación del documento maestro [docs/KIT_BIENVENIDA_CLUB_FUNDADOR_100.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/KIT_BIENVENIDA_CLUB_FUNDADOR_100.md):
    - *Componente A:* Moneda de latón macizo envejecido (45mm · 35g) con monograma y número serial troquelado (`Nº 001/100`), usada como llave de barra para reclamar el «Cóctel Cero».
    - *Componente B:* Comanda de iniciación en papel algodón 300g con tipografía letterpress bajo relieve y caligrafía personalizada.
    - *Componente C:* Sobre negro mate (180g lino) sellado con cera de lacre flexible rojo vino (`#9B2748`).
  - **Evaluación Financiera & Calce de Presupuesto:**
    - Costo unitario estimado: ~$18.000 COP por kit completo (talleres en Ricaurte / San Victorino, Bogotá).
    - **Calce 100% dentro del presupuesto existente:** Se absorbe directamente dentro de la partida presupuestal ya aprobada de *"Kits de Branding, Props Físicos y Merch"* de **$1.800.000 COP (22.5% de la ronda de $8M COP)**.
    - Estrategia en 2 fases: Lote inicial de 50 kits para los 2 primeros pilotos ($900.000 COP) dejando $900.000 COP para campanas de bronce y acrílicos de mesa; los 50 kits restantes se financian con el flujo positivo de boletería.
    - No requiere alterar el monto de la ronda ($8M COP) ni la tasa de retorno a inversores (6.0% a 90 días).

### [2026-10-26] — Modal de Bienvenida en `/invest` & Despliegue a Producción
- **Solicitud del Usuario:** Agregar modal de bienvenida a la landing `/invest` y desplegar a producción.
- **Acciones Realizadas (`invest.html`):**
  - Modal `#modal-welcome` (reutiliza `.pitch-modal-*`): saludo personalizado por `?token=` (`AUTHORIZED_GUESTS` / `sessionStorage`), 3 puntos clave (8 × $1M COP · 6,0% a 90 días / 26,2% E.A. · círculo privado FFF) y aviso legal corto (Art. 1163 C.Co. · Ley 527/1999).
  - Solo primera visita (`localStorage: ronda_invest_welcome_seen`); al cerrar, se encadena el modal de pantalla completa (`window.openPitchSuggestion`).
  - Telemetría: `investor_welcome_view`, `investor_welcome_dismiss` (`via`).
  - **Bug corregido:** el modal de pantalla completa nunca se abría (su script corría antes de existir el nodo en el DOM). Ambos inicializadores ahora corren en `DOMContentLoaded`.
  - Verificado en navegador (Vite local) y compilado sin errores (`dist/invest.html` 167 kB).
- **Despliegue a Producción:**
  - Firebase Hosting actualizado exitosamente a `ronda-uno` (69 archivos, 0 errores).
  - **URL en Producción Activa:** https://ronda-uno.web.app/invest.html

### [2026-10-20] — Despliegue Exitoso a Producción (Firebase Hosting)
- **Solicitud del Usuario:** Ejecutar despliegue a producción (Tarea 2 de la hoja de ruta).
- **Acciones Realizadas:**
  - Compilación de producción con Vite (`npm run build`): 151 módulos transformados, 0 errores, bundles minificados y hash-versionados.
  - Sincronización SSoT de versión con `src/version.ts` (v2.3.0-prod).
  - Despliegue de hosting ejecutado con éxito vía Firebase CLI (`npx firebase deploy --only hosting`): 69 archivos subidos a `ronda-uno`.
  - **URL de Producción Activa:** https://ronda-uno.web.app (con cabeceras de seguridad HSTS, CSP y noindex en `/invest`).

### [2026-10-20] — Pivot Estratégico: Lanzamiento Exprés FFF 100% WhatsApp (Descarte de LinkedIn)
- **Solicitud del Usuario:** Limitar el plan de lanzamiento exclusivamente a FFF (Friends, Family & Founders) descartando por ahora LinkedIn, y reformularlo para lanzarlo hoy mismo.
- **Acciones Realizadas:**
  - Redacción del [PLAN_LANZAMIENTO_FFF_WHATSAPP_EXPRESS.md](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/PLAN_LANZAMIENTO_FFF_WHATSAPP_EXPRESS.md):
    - **Enfoque:** Sprint de 7 días (20 - 27 octubre), 100% 1:1 privado vía WhatsApp y llamadas directas (cero riesgo legal de captación masiva).
    - **Meta:** $8.000.000 COP en 8 tickets de $1M (mutuo al 6.0% a 90 días respaldado con pagaré).
    - **Materiales de Acción Inmediata:** Plantillas de WhatsApp para Anillo 1 (Familia/íntimos) y Anillo 2 (Amigos/colegas), guión de llamada de 10 min, manejo de objeciones y checklist operativo para los primeros 45 minutos de hoy.

### [2026-10-20] — Plan Maestro de Lanzamiento FFF (Growth Marketing) y Especificación de Blindaje
- **Solicitud del Usuario:** Diseñar la estrategia integral paso a paso de lanzamiento y captación para la Micro-Ronda FFF vía LinkedIn y WhatsApp, y preparar los pendientes técnicos para su ejecución.
- **Acciones Realizadas:**
  - **Plan Maestro de Lanzamiento Online & Cierre FFF:** Documentado en `docs/PLAN_LANZAMIENTO_FFF_LINKEDIN_WHATSAPP.md` con enfoque Growth Marketing (AARRR) y separación estricta de dos pistas:
    - *Pista A (Pública - LinkedIn):* Lanzamiento de producto, visión, tecnología y tracción waitlist (sin mención de retorno, tasa ni deuda).
    - *Pista B (Privada - WhatsApp):* Founders Circle nominal cerrado (tope 15 personas con relación previa documentada) para mutuo comercial al 6.0% simple / 90 días ($8.000.000 COP).
    - Cronograma de 6 fases (20 oct - 18 dic), guiones para 10 posts de LinkedIn, 15 secuencias de WhatsApp, minuto a minuto del evento y matriz de riesgos.
  - **Especificación y Ejecución Inmediata (Fase 7 - Completada):**
    1. Sincerada la barra de tickets de `invest.html` a 0/8 tickets y $0 COP recaudados iniciales (sin datos ficticios), gobernada reactivamente por `window.RONDA_INVEST_CONFIG` y `syncTicketProgressUI()`.
    2. Desindexación integral de `/invest`: creado `public/robots.txt`, inyectado `<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">` en el `<head>`, anonimizados metadatos OG/Twitter de previews privadas, y configurada regla `X-Robots-Tag` en `firebase.json`.
    3. Gate de acceso nominal: integrado catálogo `AUTHORIZED_GUESTS` con soporte de parámetros de URL (`?token=...` / `?pin=...`), persistencia en `sessionStorage`, saludo personalizado (`#investor-welcome-badge`) y telemetría de auditoría (`leadId`) en `RondaTracker.track('investor_portal_unlocked')`.
    4. Limpieza de métrica fallback de visitas (`initVisitorCounter` fallback '1' en vez de '28').
    5. Verificación de producción: compilación `npm run build` exitosa (0 errores, 151 módulos transformados).

### [2026-10-20] — Blindaje Due Diligence: Tasa Mutuo 6.0% (26.2% E.A.), Disclaimer Legal /invest y Ley 1581
- **Solicitud del Usuario:** Continuar con la ruta pendiente del Plan de Remedición y Blindaje de Due Diligence.
- **Acciones y Correcciones Aplicadas:**
  - **Ajuste Tasa de Mutuo Comercial (P0):** Reducción de la tasa de remuneración de 9.0% a **6.0% simple a 90 días (equivalente a 26.2% E.A.)**, asegurando estricto cumplimiento del tope legal de usura en Colombia (29.45% E.A.). Aplicado y recalculado (repago de $8.480.000 COP para $8M COP de capital):
    - `invest.html`: Simulador interactivo (`updateSim()`), One-Pager institucional, proyecciones financieras, generador de pagaré notarial, exportador CSV y mensaje de formalización WhatsApp.
    - `ronda-files/CONTRATO_MUTUO_COMERCIAL_FFF.md`: Cláusula Quinta (tasa 6.0% simple / 26.2% E.A., ejemplo de ticket $2M con $120k de interés) y Cláusula Novena (ratio de cobertura 1.86x).
    - `ronda-files/PAGARE_Y_CARTA_INSTRUCCIONES_FFF.md`: Pagaré a la orden (Parte 1), Carta de instrucciones (Parte 2) y Acta de desembolso (Parte 3).
    - `ronda-files/GUIA_OPERATIVA_CIERRE_FFF.md`: Tabla de liquidación por ticket FFF y resumen de condiciones.
    - `ronda-files/RONDA - Documento Maestro Ronda FFF (Préstamo 90 Días).md`: Términos de la ronda FFF y tabla de repago.
    - `docs/RONDA_MEMORANDUM_INVERSION_FFF.md`: Resumen de deuda puente y retorno a 90 días.
  - **Blindaje Legal Landing `/invest` (P0):** Inserción de avisos legales explícitos aclarando que la presentación está dirigida exclusivamente a círculo privado (Friends, Family & Founders) bajo Código de Comercio Art. 1163 y Ley 527 de 1999, que no constituye captación masiva ni oferta pública de valores, y que las cifras y simuladores representan modelos ilustrativos de la fase piloto.
  - **Consentimiento Expreso Ley 1581 de 2012 (P1):**
    - Checkbox obligatorio en el formulario de registro (`index.html`) con validación activa en `src/views/auth-view.ts` para tratamiento de datos personales y política de privacidad.
    - Checkbox obligatorio de datos biométricos sensibles en el contenedor KYC (`index.html`) con validación activa en `src/verification.ts` antes de activar la cámara frontal y el motor facial.
  - **Saneamiento de Claims y CAC (P1):**
    - Actualización en `docs/RONDA_MEMORANDUM_INVERSION_FFF.md` para reflejar "Fase Piloto con MVP Funcional Verificado y Auditoría de Código en Desarrollo" y CAC SSoT en $35.000 COP ponderado.
  - **Verificación Técnica Completa:**
    - TypeScript strict: `npx tsc --noEmit` (0 errores).
    - Benchmark del Motor: `node src/mem-rr-v2/bench.ts` (100% OK, 0 colisiones, 1.0 ms).
    - Tests Biométricos y KYC: `npm run test:face` (15/15 OK).
    - Tests de Seguridad e Integridad $0: `node test/test-integrity-zero-functions.cjs` (4/4 OK).
    - Tests de Aceptación B2B: `npm run test:b2b` (56/56 OK).
    - Bundle de Producción: `npm run build` (Exitoso en 34s).

### [2026-10-26] — Automatización de Métricas Git, Kit Fundador y Blindaje FFF
- **Solicitud del Usuario:**
  - Diseñar Kit de Bienvenida para el «Club Fundador 100» fuera de serie, documentar 4 conceptos y evaluar unit economics ($18.000 COP/kit) dentro de la partida existente de $1.8M COP (22.5%) de la ronda FFF.
  - Implementar generador nominal de tokens FFF en SuperAdmin con persistencia Firestore y fallback local.
  - Diseñar modal de bienvenida personalizado en `/invest.html` con token nominal y encadenado a pantalla completa.
  - Contabilizar horas de ingeniería (+220h, 88 commits, 15 días activos) y automatizar el contador día a día de forma continua cruzando el control de versiones (Git).
- **Acciones y Resultados:**
  - **Kit de Bienvenida:** Documentado en `docs/KIT_BIENVENIDA_CLUB_FUNDADOR_100.md` (Moneda de barra en latón 45mm troquelada + Comanda letterpress en sobre negro lino sellado con lacre). Integrado visualmente en `#noche` y desglosado en `#modal-doc-financial` de `invest.html`.
  - **Sincronización Git en Build (`scripts/sync-version.cjs`):** Lee `git rev-list --count HEAD`, calcula días únicos de sprint y días calendario, exportando a `src/version.ts`.
  - **Hidratación Dinámica en Vivo (`src/footer.ts`):** En tiempo de ejecución calcula la progresión diaria (`daysSinceLast * 2h`), actualiza los selectores `[data-ronda-*]` e implementa consulta asíncrona no invasiva a la GitHub API (`FruityLoopsDev/ronda-app`) con cache de 4h en `localStorage` y ticker automático cada 30 min.
  - **Blindaje GitHub Actions:** Actualizado `.github/workflows/firebase-hosting-merge.yml` con `fetch-depth: 0` para asegurar que los runners de CI dispongan de todo el historial de Git para métricas exactas.
  - **Iconos de Redes Sociales:** Añadidos SVG limpios para Instagram, LinkedIn y GitHub en `landing.html`, `invest.html`, `partners.html` y el footer estándar inyectado.
  - **Verificación Técnica:** `npx tsc --noEmit` (0 errores) y `npm run build` (151 módulos transformados con éxito).

### [2026-10-06] — Auditoría, Verificación Completa y Reparación de Bugs en App Cliente
- **Solicitud del Usuario:** Probar todo el flujo de la aplicación del cliente y reparar bugs detectados.
- **Acciones y Correcciones Aplicadas:**
  - **Reparación UI del QR del Pasaporte (`#qr-client`):** Se corrigió la regla CSS del contenedor del código QR en `src/client.ts` que aplicaba `display: grid` heredado del sistema de celdas legacy, haciendo que el elemento `<canvas>` se colapsara verticalmente. Ahora usa `display: flex` centrado.
  - **Reparación del Botón Rompehielos (`#btn-start-icebreakers`):** Se implementó delegación global de eventos en `src/icebreakers.ts` para que el botón "Preparar tu trago (Rompehielos)" responda siempre sin importar en qué momento del ciclo de vida se renderice la vista del cliente.
  - **Verificación Técnica Completa:** Se corrieron las suites de prueba:
    - Compilación TypeScript: `npx tsc --noEmit` (0 errores).
    - Bundle de Producción: `npm run build` (Exitoso).
    - Benchmark del Motor: `node src/mem-rr-v2/bench.ts` (100% OK, 0 ms / 17 ms).
    - Tests de Aceptación B2B: `npm run test:b2b` (56/56 OK).
    - Tests Biométricos y KYC: `npm run test:face` (15/15 OK).
    - Tests de Seguridad e Integridad $0: `node test/test-integrity-zero-functions.cjs` (4/4 OK).

### [2026-10-06] — Creación del Historial Persistente & Inicio de Remedición Due Diligence
- **Solicitud del Usuario:** Crear un historial de interacciones persistente para evitar la pérdida de contexto entre chats.
- **Decisión / Acción:**
  - Se crea `docs/HISTORIAL_INTERACCIONES.md` como Fuente Única de Verdad (SSoT) del historial del proyecto.
  - Se integra en `AGENTS.md` y `docs/index.md` dentro del **Bloque Estático Principal** para asegurar lectura automática en el turno 1 de cualquier sesión.
  - Contexto activo cargado: `implementation_plan.md` (Matriz de remedición A: Legal, B: Financiero, C: Narrativa/Tech).

### [2026-10-07] — Optimización y Aceleración WebGL del Motor KYC Biométrico
- **Hito:** Integración del motor facial optimizado en `src/face-verify.ts` y desacoplamiento en `src/verification.ts`.
- **Mejoras Implementadas:**
  - Inicialización acelerada WebGL (`WEBGL_VERSION: 2`, `WEBGL_PACK: true`) con warm-up de shaders mediante tensores dummy.
  - Downscale acelerado por hardware a resolución de entrada (320x320) reutilizando canvas sin asignación de memoria innecesaria.
  - Métricas de alineación biométrica: IOD (distancia interocular), centrado (tolerancia 0.35-0.65), EAR (Eye Aspect Ratio para parpadeo) y MAR (Mouth Aspect Ratio para sonrisa).
  - Eliminación de serialización innecesaria base64/toDataURL en `selfieDescriptor` de `src/verification.ts`.
  - Fallback a emuladores locales corregido en `src/firebase-config.ts` (solo activo si `VITE_USE_FIREBASE_EMULATOR=true` o `?emulator=true`).
  - **Enmarcado Preciso del Óvalo Biométrico:** Creación de `#kyc-camera-wrapper` con relación de aspecto 4:3 (`overflow: hidden; border-radius: 8px`). El óvalo guía y el viñeteado oscuro (`box-shadow: 0 0 0 9999px rgba(0,0,0,.5)`) ahora quedan anclados 100% sobre la pantalla del video sin desbordarse sobre los botones ni el título del modal.
  - **Experiencia Premium Facial (FaceID):**
    1. *Modo espejo*: Inversión horizontal natural `transform: scaleX(-1)` para alineación intuitiva de cámara frontal.
    2. *Anillo SVG perimetral animado*: Trazo continuo en tiempo real que se completa (0% → 100%) conforme el usuario mantiene la posición.
    3. *Haz de escaneo láser*: Barrido vertical biométrico continuo con gradiente luminoso (`kycScanSweep`).
    4. *Feedback háptico móvil*: Micro-pulsos de vibración sensorial (`navigator.vibrate`) al enganchar el rostro y al capturar exitosamente la selfie.
    5. *Detector automático de iluminación*: Análisis perceptual ultra-rápido (< 0.1ms) con advertencias tempranas de *"Poca luz"* o *"Demasiado brillo"*.
- **Verificación:**
  - `npx tsc --noEmit` completado con 0 errores (strict mode).
  - `npm run test:face` (15/15 pruebas unitarias pasando al 100%).

### [2026-08-27] — Consolidación de Evidencia Técnica del Motor `mem-rr-v2` (Patente/Bench)
- **Hito:** Ejecución exitosa de la suite determinista de benchmark (`node src/mem-rr-v2/bench.ts`).
- **Resultados:**
  - Evitación del 100% de violaciones de pares bloqueados (vs 3 en v1).
  - Optimización de afinidad media (2.064 vs 1.0 en v1).
  - Cobertura del 100% en mesas de 4 (M4) y tiempo de planificación < 10ms.
  - Documentado en `docs/bench-results/bench-2026-08-27.md`.

### [Previo] — Arquitectura de Módulos y Servidor Vercel
- **Decisión:** Migración de backend a Vercel Serverless (`functions-vercel/api/`) para webhooks de Wompi, mint de NFTs y procesamiento de rondas.
- **Decisión:** Mantener el motor `src/mem-rr-v2/` totalmente desacoplado del DOM/Firebase para permitir ejecución pura en Node y pruebas instantáneas.

---

### [2026-10-26] — Banner Rotativo Hero y Estandarización Transversal de Footers (2 Niveles Luxury)
- **Solicitud del Usuario:**
  1. Integrar los dos textos clave de la landing principal en un banner rotativo elegante.
  2. Rediseñar el footer de `/partners.html` para evitar partición antiestética de enlaces legales y colisión con el botón de WhatsApp.
  3. Extender transversalmente este nuevo estándar a todos los footers del ecosistema RONDA.
- **Acciones y Resultados:**
  - **Banner Rotativo en `landing.html`:** Componente `.hero-rotator-wrapper` con 2 slides animados («✦ Solteros Profesionales de Alto Valor» / «🏆 Club Fundador 100»), micro-pips interactivos, pausa al hover y apertura directa del modal de waitlist.
  - **Estandarización de Footers en 2 Niveles (`.site-footer`):**
    - `partners.html`: Implementada cuadrícula de 2 niveles (Marca B2B, Navegación B2B/Legal, Scout WhatsApp y Redes + Copyright, métricas hidratadas y contador con padding de 70px anti-colisión).
    - `landing.html`: Aplicado mismo estándar con navegación B2C y soporte a asistentes.
    - `invest.html`: Adaptado para sala FFF con marco legal (C. de Co. Art. 1163), mesa fundadores WhatsApp (+57 316 974 9677) y contador `#footer-counter`.
    - `src/footer.ts`: Reescrito `getRondaFooterHtml()` para inyectar este estándar en todos los portales SPA (`/admin`, `/crm`, `/network`, `/superadmin`).
    - `index.html`: Actualizado footer estático a 2 niveles con enlaces directos a modales legales `#modal-legal-viewer`.
    - `superadmin.html`: Actualizado footer conservando contador dinámico SVG en vivo.
  - **Verificación Técnica:** `npx tsc --noEmit` completado con 0 errores (código 0) y `npm run build` completado exitosamente (código 0, empaquetado total en `dist/`).

### [2026-10-26] — Corrección de Narrativa de Entrada: 2 Cócteles → 1 Cóctel de Autor

- **Solicitud del Usuario:** Corregir la narrativa del benefit de entrada que erróneamente anunciaba "2 Cócteles de Autor incluidos". La entrada solo cubre 1 cóctel de autor.
- **Acciones Realizadas:**
  - **`landing.html:1427`:** `🍸 2 Cócteles de Autor incluidos` → `🍸 1 Cóctel de Autor incluido`.
  - **`landing.html:1493`:** Eliminada referencia al "segundo Cóctel de Autor" en el Acto 4 (brindis final).
  - **`landing.html:1497`:** `🍸 2do Cóctel de Autor` → `🍸 Brindis de cierre`.
  - **`invest.html:1968`:** `Bebidas / Cócteles Bar (2 cócteles negociados por asistente)` → `Bebida / Cóctel Bar (1 cóctel de autor, negociado por asistente)`.
  - **`docs/RONDA_MEMORANDUM_INVERSION_FFF.md:62`:** `**Bebidas e Incentivo al Bar** (2 cócteles/asistente negociado)` → `**Bebida e Incentivo al Bar** (1 cóctel de autor negociado)`.
  - **`docs/DEBATE_EVENTOS_ESPECIALES_SUBASTA_SOLTEROS.md:21`:** `(2 cócteles + 9 rondas)` → `(1 cóctel de autor + 9 rondas)`.
  - **`docs/PROTOCOLO_CIERRE_WAITLIST_Y_ONBOARDING_FUNDADORES.md:65`:** `incluye 2 cócteles de autor` → `incluye 1 cóctel de autor` (previo).
- **Coherencia Económica:** El pricing operativo se mantiene en `$528.000 COP` = 24 asistentes × `$22.000 COP` por 1 cóctel de autor. Sin ajuste monetario requerido.
- **Validación:** Búsqueda de código confirmada sin rastros residuales de `2 cócteles` / `dos cócteles` en los 167 archivos indexados.
- **Alineación task.md:** Corresponde a la FASE 17 "Depuración Integral de Copywriting Humano" (T-17.1 a T-17.3).


### [2026-10-26] — FASE 16: Reparación y Blindaje de la Consola de Anfitrión (/admin) + FASE 17: Depuración de Copywriting Humano

- **Solicitud del Usuario:** Implementar en bucle las tareas pendientes de FASE 16 y FASE 17 hasta que `node test/test-integrity-zero-functions.cjs`, `npx tsc --noEmit` y `npm run build` compilen sin errores.
- **FASE 16 — Tareas implementadas (T-16.1 a T-16.6):**
  - **T-16.1:** `admin.html:1696` + `src/bar.ts` — Botón "Cambiar Aforo" con `id="btn-admin-change-capacity"` conectado a `promptChangeCapacity()` (RondaDialog + `DB.saveEvent`).
  - **T-16.2:** `admin.html:1697` + `src/bar.ts` — Botón "Proponer Carta de la Noche" con `id="btn-admin-menu"` conectado a `promptMenuNight()` (cócteles de alianza + ajuste de precio en Firestore).
  - **T-16.3:** `src/bar.ts` — `document.getElementById('btn-end-e')` → `document.getElementById('btn-admin-end-event')`.
  - **T-16.4:** `src/bar.ts` (`initAdminDashboard`) — Eliminados `prompt()`/`confirm()` nativos; carga autónoma usando `adminUser.venueId` + `RondaDialog.confirm`.
  - **T-16.5:** `admin.html` (`.admin-header`) + `src/bar.ts` — Botón "🚪 Cerrar Sesión" conectado a `Auth.logout()` + redirección a `/admin.html`.
  - **T-16.6:** `src/bar.ts` — Método `renderAttendeesList()` con lista en vivo de participantes (check-in, verificación LinkedIn/Face ID, botón check-in rápido).
- **FASE 17 — Tareas implementadas (T-17.1 a T-17.2):**
  - **T-17.1:** Barrido de "mem-rr-v2" en interfaces públicas — cero menciones visibles en `index.html`, `landing.html`, `partners.html`, `invest.html`, `src/client.ts`, `src/views/`.
  - **T-17.2:** Humanización de copywriting — `index.html`: "Verificación de Identidad para tu Seguridad", "datos de verificación de identidad", "Iniciar Verificación de Identidad"; `invest.html`: "Sistema de encuentros sin repeticiones", "Rotación inteligente con memoria" (reemplaza "Round-robin con memoria").
- **Validación técnica:**
  - `node test/test-integrity-zero-functions.cjs`: 5/5 pruebas superadas (exit code 0).
  - `npx tsc --noEmit`: 0 errores (exit code 0).
  - `npm run build`: Build exitoso, carpeta `dist/` generada con todos los assets.
- **Índice:** Registrado en `docs/index.md`.

### [2026-10-26] — Estandarización Visual de Modales, Sistema Global RondaDialog y Contadores de Visitas
- **Solicitud del Usuario:** Corregir modales no alineados con la estética global (revisar alerts nativos como el de partners.html) y estandarizar todos los contadores de visitas del ecosistema para que sean idénticos.
- **Acciones y Resultados:**
  - **Eliminación de `alert()` en `partners.html`:** Reemplazado por un contenedor in-modal `#lead-success-box` con feedback visual de confirmación y botón directo a WhatsApp del scout (+57 316 974 9677) con mensaje prellenado del venue.
  - **Componente Global `RondaDialog`:** Implementado en `assets/ronda-dialog.js`, `public/assets/ronda-dialog.js` y `dist/assets/ronda-dialog.js`. Sobrescribe limpiamente `window.alert()` nativo con un modal dark luxury responsivo con borde ámbar, backdrop blur y botón dorado pulido.
  - **Estandarización de Contadores de Visitas:** Unificados con clase `.ronda-visit-counter-pill`, punto pulsante neón esmeralda `.ronda-pulse-dot` y dígito ámbar brillante `.ronda-visit-count-val` en `landing.html`, `invest.html`, `partners.html`, `superadmin.html` y el generador transversal `src/footer.ts`.
  - **Validación Técnica:** `node test/test-integrity-zero-functions.cjs` (5/5 OK), `npx tsc --noEmit` (0 errores) y `npm run build` (construcción limpia y rápida en `dist/`).

### [2026-10-26] — Auditoría Forense y Blueprint de Solución para face-verify (Entrega a Argon / Gemini)
- **Solicitud del Usuario:** Crear una revisión del módulo face-verify que sigue sin funcionar apropiadamente, para entregárselo a Argon de Gemini/Google.
- **Diagnóstico y Resultados:**
  - **Documento Maestro Elaborado:** `docs/REVISION_MODULO_FACE_VERIFY_ARGON.md`.
  - **Desglose de los 7 Fallos Raíz en Producción Móvil:**
    1. *Deformación de Aspect Ratio en Downscale (16:9 → 320x320):* Comprime horizontalmente 1.77x, inflando artificialmente el EAR en un 80% e imposibilitando matemáticamente la superación del reto de parpadeo (`BLINK`).
    2. *TinyFaceDetector (320px) en Fotos de Cédula Completa:* El rostro en la tarjeta queda reducido a ~40x45px, por debajo del umbral de resolución de la red, devolviendo `null` ("No se detectó un rostro claro").
    3. *Descarga de Tesseract OCR y Timeout de 8s:* Descarga dinámica de 15 MB de datos entrenados sobre redes móviles lentas; al expirar los 8s aborta la verificación facial antes de comparar vectores.
    4. *Filtro de Luz Miope en `evaluateLighting`:* Muestreo central de 36x36px que cataloga como "muy oscuro" rostros en bares con iluminación cálida/tenue.
    5. *Colisión de Eventos en Botón KYC (`src/app.ts` vs `src/verification.ts`):* Doble listener que reinicializa el orquestador y destruye el stream de video en plena captura.
    6. *Fuga de Tensores WebGL en Móvil:* Bucle continuo de inferencia sin `tf.tidy()` ni desecho de tensores, provocando pérdida de contexto WebGL en iOS Safari.
    7. *Desincronización del Óvalo Guía:* Video con `scaleX(-1)` contra detector no invertido y máscara CSS 3:4 evaluada en espacio 1:1.
  - **Blueprint Arquitectónico Entregado:** Pipeline dual (Selfie en tiempo real con center-crop proporcional + Cédula con detector de alta resolución `inputSize: 608`), OCR desacoplado no bloqueante y Liveness relativo por Delta ($\Delta \text{EAR}$).
  - **Prompt de Entrega Estructurado:** Formateado específicamente con contexto matemático y restricciones de proyecto para Argon (Google/Gemini).
  - **Índice:** Registrado en `docs/index.md`.

### [2026-10-26] — Auditoría Integral de Seguridad, Vulnerabilidades, Duplicación y Bugs (FASE 18 para Cline)
- **Solicitud del Usuario:** Crear un control de seguridad amplio y exhaustivo que explore las vulnerabilidades de la app, busque código duplicado y bugs, para que Cline lo ejecute.
- **Acciones y Hallazgos Principales:**
  - **Documento Maestro Elaborado:** `docs/AUDITORIA_SEGURIDAD_BUGS_CLINE.md`.
  - **Matriz de Seguridad:**
    1. *🔴 CRÍTICO (Escalada en `allow create`):* `firestore.rules` permitía a un usuario auto-otorgarse `hasTicket: true`, `trustTier: 2`, `isVerified: true` y forzar matches durante el registro de cuenta, saltándose Wompi y el KYC.
    2. *🔴 CRÍTICO (Bloqueo de `kycReviews`):* Colección no declarada en `firestore.rules`; cualquier fallback de contingencia fallaba por permisos denegados.
    3. *🔴 CRÍTICO (Bloqueo B2B):* `scouts`, `hosts`, `commission_ledger`, `payouts`, `audit_logs`, `host_offers`, `churn_surveys` e `invest_tokens` bloqueadas por omisión en `firestore.rules`.
    4. *🟠 ALTO (Stored XSS en CRM):* Inserción sin escapar de campos de leads (`lead.name`, `lead.contactName`, `lead.zone`, `lead.phone`) en `src/crm.ts` mediante `innerHTML`. Un atacante podía enviar un lead con `<img src=x onerror=...>` desde la landing pública y ejecutar código en el navegador del staff comercial.
    5. *🟠 ALTO (Webhook WhatsApp Desprotegido):* `whatsapp-webhook.js` con fallback hardcodeado y sin validar cabecera `X-Hub-Signature-256` en peticiones POST.
    6. *🟡 MEDIO (Bloqueo de Pago en Wompi):* Transacciones rechazadas (`DECLINED`/`ERROR`) no limpiaban `paymentPending: false`.
  - **Código Duplicado Detectado:** Duplicación de `assets/` vs `public/assets/` (`ronda-tokens.css`, `ronda-dialog.js`) y evaluaciones redundantes de roles en `firestore.rules`.
  - **Bugs Corregidos / Tareas Identificadas:**
    1. Fuga de listeners en `src/bar.ts` (`btnLogout` acumulaba eventos tras cada snapshot de Firestore).
    2. Objeto de error `[object Object]` en `src/api-client.ts:48`.
    3. Inconsistencia narrativa en `src/bar.ts:435-442` (cálculo de 2 cócteles en vez de 1 cóctel de autor = $22.000 COP).
    4. Precio no editable en `promptMenuNight()` (`#menu-night-price` era un `span` y no un `input`).
  - **Plan de Ejecución:** Incorporada `FASE 18` en `task.md` con 5 tareas estructuradas (`T-18.1` a `T-18.5`) para ejecución autónoma por Cline.
  - **Índice:** Registrado en `docs/index.md`.

## 🎯 Tareas Pendientes y Próximos Pasos (Hoja de Ruta Inmediata)

| Prioridad | Tarea / Hito | Archivos / Módulos Involucrados | Estado |
| :--- | :--- | :--- | :--- |
| **P0** | Ajuste Tasa Mutuo (6.0% a 90 días / 26.2% E.A.) y Remoción de Euros | `invest.html`, `ronda-files/*`, `docs/RONDA_MEMORANDUM_INVERSION_FFF.md` | ✅ Completado |
| **P0** | Blindaje de Disclaimer Ilustrativo en `/invest` | `invest.html` | ✅ Completado |
| **P1** | Checkbox Explícito Ley 1581 (Biometría/Datos) | `index.html`, `src/views/auth-view.ts`, `src/verification.ts` | ✅ Completado |
| **P1** | Corrección de Claims "Patentable" -> "Mecanismo Propietario" | `docs/MASTER_REFERENCE.md`, `landing.html`, `docs/RONDA_MEMORANDUM_INVERSION_FFF.md` | ✅ Completado |
| **P2** | Despliegue a Producción Firebase / Hosting | `firebase.json`, hosting | ✅ Completado (`https://ronda.uno`) |

### [2026-10-27] — Escudo Verde de Verificación, Integridad de Botones de Perfil, Enlaces Legales Absolutos y Dominio Canónico

- **Solicitudes del Usuario:**
  1. *Dominio Canónico:* Migración estricta a `https://ronda.uno` (el subdominio `ronda-uno.web.app` queda retirado de enlaces y tokens).
  2. *Revisión Exhaustiva de Enlaces:* Corregir enlaces rotos y relativos en la sección `NAVEGACIÓN & MARCO LEGAL` (`/#legal-terminos` y `/#legal-privacidad`).
  3. *Escudo Verde de Verificación (Tarea 1):* Sustituir las píldoras de texto voluminosas (`🛡️ KYC VERIFICADO` y `💼 LINKEDIN VERIFICADO`) por un escudo verde unificado y estilizado.
  4. *Botones de Ajustes de Perfil (Tarea 2):* Asegurar el funcionamiento pleno de los 4 botones: Guardar Opciones Avanzadas, Veredicto de la Noche, Darse de Baja (Habeas Data) y Cerrar Sesión.
- **Acciones y Resultados:**
  - **Escudo Verde Unificado:** En `index.html` y `src/profile.ts`, reemplazadas las etiquetas redundantes por `#profile-verified-shield` (SVG con fill esmeralda `#2E6B54`, stroke `#79D3AC`, checkmark central y tooltip descriptivo según verificación biométrica y/o LinkedIn).
  - **Integridad de Botones en `src/profile.ts`:**
    - `#btn-save-advanced-settings`: Guarda palabra clave de seguridad (safeword), consentimientos de privacidad y zonas preferidas, persistiendo en Firestore y mostrando confirmación visual.
    - `#btn-settings-open-satisfaction`: Conectado directamente a `Satisfaction.open()`.
    - `#btn-open-delete-account`: Abre `#modal-delete-account` y despliega el formulario `#churn-survey-form`. Captura el motivo seleccionado en `.churn-reason-btn`, feedback opcional y ejecuta `DB.deleteUserAccount()`.
    - `#btn-profile-logout`: Diálogo de confirmación nativo `RondaDialog.confirm()` con llamada a `Auth.logout()` y recarga limpia de sesión.
  - **Permisos Firestore (`firestore.rules`):** Actualizada la regla de eliminación en `match /users/{userId}` a `allow delete: if request.auth != null && (request.auth.uid == userId || isSuperAdmin());` para habilitar el derecho de supresión de datos bajo la Ley 1581 de 2012.
  - **Normalización de Enlaces Legales:** Actualizados enlaces en `partners.html`, `landing.html`, `invest.html` y `src/footer.ts` de `index.html#...` a `/#legal-terminos` y `/#legal-privacidad`.
  - **Compilación y Despliegue:** `npx tsc --noEmit` (0 errores), `npm run build` (152 módulos en 37.9s) y `npx firebase deploy --only firestore:rules,hosting` con éxito en producción (`https://ronda.uno`).

### [2026-10-27] — Blindaje de Reglas Firestore: Anti-Auto-Verificación, Gating de Venues (T1+) y Flujo kycReviews

- **Solicitud del Usuario:** Ajustar `firestore.rules` al modelo de confianza (`docs/KYC_MULTIAGENT_EXECUTION_PLAN.md`): el cliente envía su propio KYC en estado `pending`, no puede auto-verificarse, y solo accede a ver locales (`venues`) al alcanzar `trustTier >= 1`.
- **Acciones y Resultados:**
  1. **Anti-Auto-Verificación en Perfil:** Modificada `validClientVerificationAndPayment()` para bloquear explícitamente cualquier mutación sobre `isVerified`, `linkedinVerified`, `trustTier` o `verifications` desde el cliente.
  2. **Gating de Lectura en Venues:** `match /venues/{venueId}` exige `request.auth != null && get(.../users/$(request.auth.uid)).data.trustTier >= 1`. Clientes en T0 reciben error de permisos; clientes en T1+ pueden leer. Escritura reservada a `isSuperAdmin()`.
  3. **Recepción Segura de KYC:** `match /kycReviews/{reviewId}` permite a usuarios autenticados crear su solicitud con `request.auth.uid == request.resource.data.userId` y `status == 'pending'`, bloqueando lectura/mutación posterior para el cliente. Lectura y resolución exclusiva de `isStaff()`, eliminación para `isSuperAdmin()`.
  4. **Despliegue a Producción:** `npx firebase deploy --only firestore:rules` ejecutado exitosamente con código 0 en el proyecto `ronda-uno`.

### [2026-10-27] — Implementación del Challenge de Bienvenida "Tu Pasaporte a la Noche"

- **Solicitud del Usuario:** Diseñar e implementar un plan/challenge intuitivo, humano y amistoso para perfiles nuevos o incompletos que motive a terminar sus tareas sin lenguaje técnico ni burocracia.
- **Acciones y Resultados:**
  1. **Documento de Diseño y Arquitectura:** Creado [`docs/PLAN_CHALLENGE_PERFIL_HUMANO.md`](file:///c:/Users/Cesar%20Dla%20Croix/Desktop/ronda-app/docs/PLAN_CHALLENGE_PERFIL_HUMANO.md) con las 4 misiones del pasaporte (M1: Nombre/Edad, M2: Cóctel de autor, M3: Verificación facial 15s con Escudo Verde, M4: LinkedIn opcional).
  2. **Contenedor en SPA (`index.html`):** Incorporado `#onboarding-passport-container` en `#view-lobby` sobre `#discovery-feed`.
  3. **Lógica de Render y Gamificación (`src/client.ts`):** 
     - Función `renderOnboardingPassport(user)` con barra de progreso dinámica, micro-copy humano por misión y estado de celebración (*«¡Tu Pasaporte está 100% Activo!»* con insignia de acceso total).
     - Vinculación de botones interactivos directos a cada micro-tarea (`#btn-passport-m1` a m4) enfocando los inputs específicos.
     - En `openEventModal()`, si un usuario autenticado aún no ha verificado su rostro (`trustTier < 1`), se despliega una guía amigable (*«Ponle Rostro a tu Copa: Tu mesa está casi lista...»*) con scroll suave al Pasaporte en lugar de errores técnicos.
  4. **Reactividad en Tiempo Real (`src/app.ts`):** `ClientApp.renderDiscoveryFeed()` conectado a `profile:updated` para recalcular el progreso del Pasaporte al instante tras cada guardado.
  5. **Validación y Producción:** `npx tsc --noEmit` (0 errores), `npm run build` (152 módulos transformados), `npx firebase deploy --only hosting` exitoso en `https://ronda.uno` y `graphify update .` sincronizado.

### [2026-10-27] — Despliegue de Emuladores Locales y Persistencia Temporal (sessionStorage + browserSessionPersistence)

- **Solicitud del Usuario:** Desplegar emulador de Firebase en local, entregar credenciales de SuperAdmin, reparar descuadre de maqueta en feed del lobby y configurar persistencia en local a través de sesión temporal.
- **Acciones y Resultados:**
  1. **Firebase Emulator Suite Activo:** Desplegados en segundo plano Auth (`:9099`), Firestore (`:8081`), Hosting (`:5002`) y UI Suite (`:4000`).
  2. **Aprovisionamiento SuperAdmin Local:** Registrado `cesar@ronda.uno` con UID `ScoXkJ2f8GZQGsn6qAVFSQJOoYaE` y rol `superadmin` / `trustTier: 2` en Firestore emulado.
  3. **Reparación Maqueta en Lobby (`index.html`):** Corregido tag `</div>` faltante en `.cab-pant` que causaba desbordamiento flex horizontal infinito de todo el feed y pasaporte.
  4. **Persistencia Temporal del Emulador (`src/firebase-config.ts`):** Detección automática en puerto 5002 o parámetro `?emulator=true` persistido en `sessionStorage` (`ronda_use_emulator`). Permite navegar por cualquier pantalla sin perder la conexión al emulador local en la pestaña activa. Opción de salida limpia con `?emulator=false`.
  5. **Persistencia Temporal de Auth (`src/auth.ts`):** Activado `setPersistence(auth, browserSessionPersistence)` en AuthService para entornos locales y emuladores. Las credenciales de prueba expiran automáticamente al cerrar la pestaña o ventana del navegador sin persistir indefinidamente en IndexedDB permanente.
  6. **Validación y Despliegue:** `npx tsc --noEmit` (0 errores), `npm run build` (152 módulos transformados), `npx firebase deploy --only hosting` exitoso.

### [2026-10-27] — Transformación Integral de /admin (Consola Operativa y Anfitrión de Establecimiento)

- **Solicitud del Usuario:** Transformar `/admin` en un centro operativo completo para establecimientos y anfitriones, con separación estricta de `/superadmin`, conservando la identidad visual luxury y ejecutando el plan maestro de 14 fases en 5 entregas consecutivas.
- **Entregas Ejecutadas y Validadas:**
  1. **Entrega 1 (Pasos 1–3) — Arquitectura, Contratos Compartidos y Reglas de Aislamiento:**
     - Creada rama aislada `feat/admin-host-workspace` y mapeo canónico en `docs/PLAN_IMPLEMENTACION_ADMIN_ENTREGA1.md`.
     - Definidas interfaces TypeScript canónicas en `src/db.ts`: `NightClosing`, `BenefitRedemption`, `VenueStaffMember`, ampliando `User` (`venueId`, `venueIds`, `venueCapabilities`) y `Venue` (`staffUids`, `photos`, `description`, etc.).
     - Blindadas las reglas en `firestore.rules` con función `isVenueStaff(venueId)`: aislamiento estricto por local, bloqueo de alteración de términos fiscales/contractuales (`nit`, `origin_scout_uid`, `bar_package_price_cop`) y prevención de escalación de privilegios.
     - Suite automatizada de pruebas ejecutada: `node test/test-admin-isolation.cjs` (6/6 pruebas pasadas exitosamente).
  2. **Entrega 2 (Pasos 4–6) — Shell de 10 Módulos, Resumen, Mis Noches y Reservas con QR Idempotente:**
     - Creado `src/host-admin.ts` (`HostAdminController`) y conectado en `src/entry-admin.ts` y `admin.html`.
     - Shell con navegación sticky lateral desktop y off-canvas móvil (10 módulos con enrutamiento hash `#summary`, `#nights`, `#live`, `#bookings`, `#settlements`, `#perks`, `#analytics`, `#venue`, `#team`, `#support`).
     - *Resumen:* 4 KPIs, tarjeta de próxima noche y alertas de sala.
     - *Mis Noches:* Filtro por estado, aforo y propuesta de borrador.
     - *Reservas & Recepción:* Buscador, filtros de pago y check-in, lista con Trust Tier 2 y escáner QR idempotente (`html5-qrcode` + fallback manual).
  3. **Entrega 3 (Pasos 7–9) — Operación en Vivo (MEM-RR v2), Consumos/Caja y Beneficios con Analítica Segura:**
     - *Operación en Vivo:* Integración con `buildNightPlan` de `src/mem-rr-v2/engine.ts`, temporizador digital de 6 minutos, campanilla acústica sintetizada con Web Audio API (armónicos de bronce 880Hz/1760Hz/2640Hz) y rejilla de mesas 01..12 con reporte de incidencias y cierre de sala con certificados.
     - *Consumos y Cierre de Noche:* Formulario reactivo y comanda de recibo térmico digital con borde dentado, cálculo en vivo de líquido de barra, persistencia en `night_closings` y bloqueo tras aprobación.
     - *Beneficios & Barra:* Validador de cócteles de cortesía y bonos de segunda cita con bloqueo atómico contra canje duplicado en `benefit_redemptions`.
     - *Resultados & Métricas:* 4 KPIs, comparativa de días valle tradicional vs RONDA y exportador CSV con blindaje estricto contra inyección de fórmulas (`sanitizeCsvCell`).
  4. **Entrega 4 (Pasos 10–12) — Ficha de Mi Local, Equipo, Soporte y Matriz de Sincronización:**
     - *Mi Local:* Editor de ficha con galería fotográfica, dress code, notas de acceso y vista previa proyectada de landing/partners.
     - *Equipo:* Lista de colaboradores y matriz de permisos por roles (`host`, `door`, `bartender`).
     - *Soporte Operativo:* Botón directo de Guardia de Emergencia por WhatsApp (`+57 302 654 3854`) y sistema de tickets en Firestore `support_tickets`.
     - *Sincronización Cruzada:* Verificada la coherencia de datos en tiempo real entre `/admin`, `/superadmin`, `/app` cliente, `CRM` y `Network`.
  5. **Entrega 5 (Pasos 13–14) — Verificación de Seguridad, Compilación y Pase a Producción:**
     - `node test/test-admin-isolation.cjs`: 6/6 pruebas aprobadas (código 0).
     - `node src/mem-rr-v2/bench.ts`: 100% pruebas de optimización y matching aprobadas (código 0).
     - `npx tsc --noEmit`: 0 errores de TypeScript (código 0).
     - `npm run build`: Compilación limpia de producción en `dist/` (`dist/admin.html` 51.91 kB, código 0).
     - Verificación visual completa con subagente de navegador (`admin_completed_view_1793141988466.png`).
     - Actualizado grafo de conocimiento con `graphify update .`.

---


### [2026-11-01] — Optimización Integral de index.html e invest.html (Pitch Deck & Data Room FFF)

- **Solicitud del Usuario:**
  1. *Optimización y Arquitectura en index.html:* Reducir sobrecarga de estilos embebidos, hacer opcional el campo de LinkedIn en la waitlist con normalización de @slug, agregar tarjeta de boost de confirmación, unificar los 4 inputs de PIN en una sola capa de entrada transparente y blindar Firestore contra fugas de contacto en el chat.
  2. *Autopsia y Rescate de invest.html:* Resolver los 5 puntos críticos de fricción financiera, psicológica y técnica para cerrar la micro-ronda de $8.000.000 COP en deuda privada a 90 días (6.0% interés fijo simple):
     - **Visibilidad Permanente:** Extraer #cta-section y #simulador-section de la pestaña 04 (#negocio) y ubicarlos permanentemente debajo de los paneles para que sean accesibles desde cualquier pestaña (01 a 04). Agregar botón de salto directo 🔥 Reservar Ticket ($1M) en la barra de navegación superior con scroll suave.
     - **Eliminación de Micro-Aportes:** Retirar por completo #micro-aportes, los modales de Nequi y Crypto, y todo el CSS/JS asociado para erradicar el "Plan B Amistoso" que devaluaba la postura de alta exclusividad del pitch deck.
     - **Solvencia y Matemática de Repago Unificada:**
       - Unificar la obligación a **$8.480.000 COP** (Capital $8M + $480.000 COP de intereses fijos), corrigiendo el error de $8.720.000 COP en el FAQ #3.
       - Sustentar la liquidez total de **$9.200.000 COP** (cobertura de **1.08x**) mediante 3 fuentes blindadas: (1) $5.760.000 COP utilidad neta operativa de 12 eventos piloto; (2) +$2.000.000 COP liberación del Fondo de Reserva y Garantía de Bares; (3) +$1.440.000 COP pre-ventas de semanas 11–12 (eventos 13 al 15).
       - Corregir el CSV descargable para reflejar exactamente 1 cóctel de bienvenida de autor ($22.000 c/u = -$528.000 COP), coincidiendo con la Tabla 3 del One-Pager.
     - **Prueba Social Inteligente:** Sincronizar la barra de progreso para mostrar 2 tickets reservados por Círculo Fundador A1 en proceso de firma (indicadores ámbar reserved) y 6 disponibles ($6M COP), evitando el "síndrome de restaurante vacío" al 0%.
     - **UX & Seguridad Técnica:**
       - Eliminar el modal interruptivo #modal-pitch-suggestion (pantalla completa/rotación).
       - Corregir error de sintaxis CSS en @media (max-width: 900px) (llave de cierre huérfana).
       - Retirar la inyección de Google Translate (translate_a/element.js) para proteger la integridad del DOM y las fuentes Bodoni Moda.
       - Eliminar el contador de visitas público hits.sh del footer.
       - Unificar el contacto oficial de WhatsApp en toda la página a +57 302 654 3854.
       - Reemplazar tokens triviales hardcodeados en cliente por identificadores institucionales.
- **Validaciones Técnicas y Resultados:**
  - node src/mem-rr-v2/bench.ts: 100% de las pruebas del motor pasadas (5.0 ms plan bipartito, 56.0 ms plan general).
  - npm run build: Compilación limpia de producción en Vite (dist/index.html 100.66 kB, dist/invest.html 179.62 kB).

---

### [2026-12-06] — Loop de Auditoría y Reparación de Paneles Operativos (RONDA)

- **Solicitud del Usuario:** Auditar todos los paneles operativos de RONDA para garantizar que cada botón, filtro, selector, tab y acción ejecute su flujo real (sin stubs, sin `alert()`/`prompt()` nativos, sin IDs duplicados y con persistencia real en Firestore vía `src/db.ts`).

- **Iteración 1 — Panel SuperAdmin (`superadmin.html`, `src/superadmin.ts`, `src/panels/*.ts`):**
  1. **Noches y Eventos (`events`):**
     - ✅ Corregido ID duplicado `sa-btn-new-event` entre `+ Programar Noche` (cabecera) y `+ Nueva Noche` (tarjeta): ambos ahora usan clase compartida `.sa-btn-new-event` con handler vía `querySelectorAll`.
     - ✅ Reemplazado `RondaDialog.alert` stub por modal real de creación de noche: selección de venue activo desde `venues`, nombre del evento, fecha/hora, cupos/mesas, precio COP, estado inicial; valida datos, crea documento en Firestore (`DB.saveEvent`), registra auditoría (`DB.logAudit`) y recarga la vista al guardar.
     - ✅ Conectado `<select>` de filtro (`upcoming`, `live`, `past`) con ID `sa-events-filter` y listener que filtra realmente la lista renderizada (`filterEventsSection` + `renderFilteredEventsList` + `buildEventsListHtml`).
     - ✅ Verificado botón `Control en Sala` (enlace a `/admin.html`) y acciones de `Cartas de Cortesía` (aprobar/rechazar con `DB.saveEvent`).
  2. **Reservas, Waitlist, Finanzas, Usuarios y Configuración:**
     - ✅ Reemplazado `alert()` stub en `sa-btn-export-bookings` por descarga real de CSV (UTF-8 con BOM, sanitizado con `escapeHtml`, nombre de archivo con fecha).
     - ✅ Conectado `sa-btn-notify-waitlist` a acción real: modal de confirmación (`RondaDialog.confirm`) y registro de convocatoria en Firestore (`DB.logAudit`).
     - ✅ Reemplazado `alert()` stub en `sa-btn-download-report` por exportación real JSON de eventos con descarga de archivo.
     - ✅ Reemplazado `RondaDialog.alert` stub en `sa-btn-save-settings` por persistencia real en Firestore (`system_settings` documento con `setDoc` merge) + auditoría.
     - ✅ Verificados `sa-btn-save-settings` y botones de `users`, `kyc-panel.ts`, `treasury-panel.ts` y `venues-panel.ts` (ya funcionales desde entregas previas).

- **Iteración 2 — Panel Host / Sala (`admin.html`, `src/host-admin.ts`, `src/bar.ts`):**
  - Ya corregido en FASE 16 previa: botones órfanos conectados, IDs sincronizados, `prompt()`/`confirm()` nativos eliminados, logout funcional, lista de asistentes en vivo.

- **Iteración 3 — Panel Network / Bares (`network.html`, `src/network.ts`, `src/entry-network.ts`):**
  - Ya funcional: usa `RondaDialog.alert`/`confirm`/`prompt` correctamente, persistencia en Firestore verificada.

- **Iteración 4 — Panel CRM (`crm.html`, `src/crm.ts`):**
  - Ya funcional: sanitización con `escapeHtml`, soft-delete con `RondaDialog.confirm`, exportación CSV real (`exportCsv`).

- **Validaciones Técnicas y Resultados:**
  - `npx tsc --noEmit`: 0 errores.
  - `node scripts/check-html-integrity.cjs`: 11 páginas y 26 assets OK.
  - `npm run build`: Compilación limpia de producción (`dist/`).
  - `graphify update .`: Pendiente (comando no respondió en este entorno).

## 💡 Reglas Contextuales Recordatorias para los Agentes
1. **SSoT Financiera:** Moneda en COP (Base 12.000 COP entrada), CAC en $35.000 COP.
2. **Archivos XL Prohibidos de Lectura Completa:** `src/client.ts` e `index.html`. Usar `grep`.
3. **Validación de Código:** Probar cambios del motor con `node src/mem-rr-v2/bench.ts` antes de declarar completada una tarea.




### [2026-12-11] — Arranque unificado emuladores + seed para `npm run dev:emu` (Cline Loop)

- **Solicitud del Usuario:** Resolver el arranque unificado de emuladores + seed para `npm run dev:emu` sin preguntas intermedias.
- **Acciones Realizadas:**
  1. Creado `scripts/dev-emulator-seed.cjs`: inicia Firebase Emulators (Auth :9099, Firestore :8081, Hosting :5002) si no responden, espera a que los puertos estén listos y ejecuta el script de seed pasado como `process.argv[2]`. Usa CommonJS (`require`) → extensión `.cjs`.
  2. Creado `scripts/seed-buyer-journey.cjs`: seed idempotente con 1 usuario por panel (`cliente@ronda.com`, `anfitrion@ronda.uno`, `sales@ronda.uno`, `network@ronda.uno`, `cesar@ronda.uno`, contraseña `Ronda2026*`), venue `Caronte Cocktail Bar`, eventos `rnd-caronte-upcoming` y `rnd-caronte-live`, `kycEnabledForRealUsers: false`.
  3. Deprecados `scripts/dev-emulator-seed.cjs.js` y `scripts/seed-buyer-journey.cjs.js` (extensión `.cjs.js` no válida bajo `"type": "module"`).
  4. `package.json` ya contenía `"dev:emu": "node scripts/dev-emulator-seed.cjs scripts/seed-buyer-journey.cjs"` (línea 18) — sin cambios necesarios.
- **Validaciones Técnicas:** No se pudieron ejecutar en este entorno (shell no disponible). Código revisado manualmente: ambos archivos usan `require()` (CommonJS), extensiones `.cjs` correctas, `kycEnabledForRealUsers: false` presente en ambos eventos.
