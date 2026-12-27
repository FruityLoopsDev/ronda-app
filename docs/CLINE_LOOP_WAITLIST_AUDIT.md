# CLINE LOOP — Auditoría y Trazabilidad de Registros de Lista de Espera (`landing.html` → Firestore `waitlist` → SuperAdmin)

> **Protocolo obligatorio de arranque (Prompt Caching):**
> 1. Lee en este orden exacto: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`.
> 2. **PROHIBIDO** leer completos `src/client.ts` o `index.html` (usa `rg -n` y rangos).
> 3. **NO** hagas `git push`, no despliegues a producción y no debilites `firestore.rules`. Trabaja contra el emulador local (`127.0.0.1:8081/9099/5002`).

---

## 1. Mapa Actual y Hallazgo Principal

1. **Destino de datos:** `landing.html` (`submitWaitlist()`, líneas `1983–2080`) envía un `POST` REST a la colección **`waitlist`** de Firestore con los campos:
   `name`, `linkedin`, `whatsapp`, `email`, `source: 'landing_modal'`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `referred_by`, `consentAcceptedAt`, `consentVersion`, `createdAt`.
2. **Consola de lectura y gestión:** El panel **SuperAdmin → Lista de Espera** (`src/panels/waitlist-panel.ts`) se suscribe en tiempo real vía `DB.subscribeToWaitlistEntries()` (`src/db.ts`) para listar, filtrar, cambiar estado (`pending` / `notified` / `invited` / `converted` / `archived`), contactar por WhatsApp y exportar CSV.
3. **Brecha detectada en entorno local (`localhost:5002`):** `landing.html:2048` tiene hardcodeado el endpoint de **producción** (`https://firestore.googleapis.com/v1/projects/ronda-uno/databases/(default)/documents/waitlist`) sin detectar el emulador local (`127.0.0.1:8081`), por lo que las pruebas en `localhost:5002/landing` no aparecen en el SuperAdmin del emulador (y escriben en producción si hay red).

---

## 2. LOOP DE EJECUCIÓN AUTÓNOMA (Máx. 4 iteraciones)

```text
PARA cada iteración i = 1..4:
  1. Verificar emulador: `node scripts/firebase-emulator.cjs status`
  2. Ejecutar la siguiente TAREA PENDIENTE (T0 → T3) sin marcar.
  3. Validar tras cada cambio:
     - `npx tsc --noEmit`
     - `npm run check:html`
  4. Al completar T0..T2:
     - `npx vite build`
     - Prueba E2E en Playwright contra `http://127.0.0.1:5002/landing?emulator=true` verificando persistencia en emulador `8081` y visibilidad en `superadmin.html`.
  5. Si T0..T3 están en [x] y la prueba E2E pasa con 0 errores → SALIR y reportar evidencia.
```

---

## 3. TAREAS PENDIENTES

- [ ] **T0 · Inventario completo de puntos de captura de Waitlist (`landing.html`, `index.html`, `src/`)**
  1. Buscar todas las escrituras a `waitlist` (`rg -n "waitlist" landing.html index.html src/`).
  2. Comparar los campos enviados por cada formulario contra la whitelist de `firestore.rules:405-430` (`keys().hasOnly([...])` y `keys().size() <= 15`) y contra la interfaz `WaitlistEntry` en `src/db.ts`.
  3. Documentar cualquier desfase (ej. `interestZone` si aplica, o campos faltantes en `WaitlistPanel`).

- [ ] **T1 · Enrutamiento Emulador vs. Producción en `landing.html` (y otros REST fetches si aplica)**
  1. En `landing.html` (`submitWaitlist()`, líneas `2047–2053`), detectar modo emulador con la misma regla de `src/firebase-config.ts`:
     `window.location.port === '5002' || new URLSearchParams(window.location.search).get('emulator') === 'true' || sessionStorage.getItem('ronda_use_emulator') === 'true'`
  2. Si está en modo emulador, enviar el `POST` a:
     `http://127.0.0.1:8081/v1/projects/ronda-uno/databases/(default)/documents/waitlist`
     En producción, mantener exactamente:
     `https://firestore.googleapis.com/v1/projects/ronda-uno/databases/(default)/documents/waitlist`
  3. Verificar también que el CSP de `firebase.json` permita `http://127.0.0.1:8081` (ya añadido en `connect-src`) y no bloquee la petición local.

- [ ] **T2 · Verificación End-to-End en Emulador (`landing` → `Firestore 8081` → `SuperAdmin`)**
  1. Recompilar con `npx vite build` y ejecutar `npm run check:html`.
  2. Con Playwright sobre `http://127.0.0.1:5002/landing?emulator=true`:
     - Abrir el modal **Lista de Espera**, llenar Nombre, WhatsApp, Correo, marcar consentimiento Ley 1581 y enviar.
     - Confirmar HTTP `200` hacia `127.0.0.1:8081` (nunca hacia `firestore.googleapis.com` en modo emulador) y pantalla de éxito `#wl-success-box` con enlace `?ref=<docId>`.
     - Consultar el documento creado en Firestore Emulator (`127.0.0.1:8081`) o iniciar sesión en `/superadmin.html` (`superadmin@ronda.uno / Ronda2026*`) → sección **Lista de Espera** y verificar que el registro aparece en vivo con `source: 'landing_modal'` y todos sus campos.

- [ ] **T3 · Documentación y Cierre**
  1. Registrar el mapa de flujo y la corrección en `docs/HISTORIAL_INTERACCIONES.md`.
  2. Ejecutar `graphify update .` si se tocaron archivos `.ts`/`.js`.
  3. Entregar tabla final con ruta de datos, campos verificados, comandos ejecutados y captura de evidencia (sin `git push` ni deploy).
