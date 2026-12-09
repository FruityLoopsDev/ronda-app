# CLINE LOOP — Ordenamiento Visual de Tarjetas y Botones en Lobby (`renderDiscoveryFeed`)

> **Protocolo obligatorio de arranque (Prompt Caching):**
> 1. Lee en este orden exacto: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`.
> 2. **PROHIBIDO** leer completos `src/client.ts` o `index.html` (usa `rg -n` y lectura por rangos: `src/client.ts` líneas `665–710`).
> 3. **NO** hagas `git push`, no despliegues a producción y no modifiques `firestore.rules`. Trabaja solo contra el emulador local (`127.0.0.1:5002`).

---

## 1. Problema Detectado (Evidencia Visual)

En `src/client.ts` (`renderDiscoveryFeed()`, líneas `675–694`):
1. La tarjeta **⏳ Pago Nequi en verificación manual** usa `display: flex; justify-content: space-between; align-items: center;` en el contenedor padre. En viewports móviles (`390px`), los dos botones (`#btn-feed-resubmit-nequi` y `#btn-feed-wa-nequi`) comprimen el texto de la izquierda en 5–6 líneas estrechas y, al heredar `.btn { flex: 1; width: 100%; }` + `border-radius: 999px`, se deforman en dos óvalos altos con texto en 2 líneas.
2. La tarjeta **🎟️ Reserva confirmada** muestra el botón `#btn-feed-manage-res` (`Gestionar`) flotando a la derecha sin alineación uniforme con la tarjeta superior.

---

## 2. LOOP DE EJECUCIÓN AUTÓNOMA (Máx. 4 iteraciones)

```text
PARA cada iteración i = 1..4:
  1. Ejecutar la siguiente TAREA PENDIENTE (T0 → T3) sin marcar.
  2. Validar tras cada cambio:
     - `node scripts/check-repo-hygiene.cjs`
     - `npx tsc --noEmit`
     - `npm run check:html`
  3. Al completar T0..T2, ejecutar `npx vite build` y verificar visualmente en Playwright (`390x844` y `1440x900`) sobre `http://127.0.0.1:5002/app?emulator=true`.
  4. Si T0..T3 están en [x] y todas las validaciones retornan EXIT 0 → SALIR y reportar evidencia.
```

---

## 3. TAREAS PENDIENTES

- [ ] **T0 · Clases CSS modulares para banners de estado (`public/css/styles.css`)**
  1. Añadir en `public/css/styles.css` clases dedicadas (sin estilos inline kilométricos):
     - `.feed-status-card`: layout vertical limpio (`display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 16px; margin-bottom: 14px;`), variantes `.is-pending` (ámbar) e `.is-confirmed` (verde/ámbar sutil).
     - `.feed-status-header`: cabecera con kicker mono (`10.5px`), título limpio en una línea/sin quiebres forzados (`Referencia: NEQ-...` con `white-space: nowrap` o `word-break: keep-all`) y subtítulo descriptivo con ancho completo (`100%`).
     - `.feed-status-actions`: fila inferior ordenada (`display: flex; flex-wrap: wrap; gap: 8px; width: 100%;`) donde los botones ocupan espacio equilibrado (`flex: 1 1 140px; min-height: 38px; padding: 9px 14px; border-radius: 10px; font-size: 12px; font-weight: 700; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 6px;`).
     - En desktop (`@media (min-width: 640px)`), permitir opcionalmente que `.feed-status-card--compact` (como *Reserva confirmada* con 1 solo botón) alinee cabecera a la izquierda y botón único a la derecha, mientras que en móvil (`390px`) ambos queden perfectamente alineados en bloque inferior o fila ordenada sin apretar el texto.

- [ ] **T1 · Refactorizar HTML de los banners en `src/client.ts` (solo rango líneas `670–700`)**
  1. Reemplazar los estilos inline de los dos banners (`paymentPending && user?.paymentReference` y `hasActiveBooking`) por las clases `.feed-status-card`, `.feed-status-header` y `.feed-status-actions`.
  2. Mantener **exactamente los mismos IDs** (`#btn-feed-resubmit-nequi`, `#btn-feed-wa-nequi`, `#btn-feed-manage-res`) y sanitización con `escapeHtml()`.
  3. Verificar que cuando `paymentPending` y `hasActiveBooking` están activos al tiempo, el espaciado vertical entre tarjetas y textos sea uniforme y sin solapamientos con `.wa-float` ni el footer.

- [ ] **T2 · Verificación Visual (Playwright) y Puertas de Calidad**
  1. Correr `node scripts/check-repo-hygiene.cjs`, `npx tsc --noEmit`, `npm run check:html` y `npx vite build`.
  2. Capturar screenshot en `390x844` y `1440x900` de ambos banners renderizados en `docs/bench-results/banner-layout-check.png` y confirmar:
     - Cero texto comprimido en columnas angostas.
     - Botones en una sola línea (`white-space: nowrap`), altura uniforme (`38px`) y bordes consistentes (`10px`).
     - Cero errores de consola.

- [ ] **T3 · Cierre**
  1. Actualizar `graphify update .` y registrar el ajuste visual en `docs/HISTORIAL_INTERACCIONES.md`.
  2. Reportar tabla final de evidencias (sin `git push` ni deploy).
