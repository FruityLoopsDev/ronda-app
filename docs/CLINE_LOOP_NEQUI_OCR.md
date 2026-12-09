# CLINE LOOP — Módulo OCR Asistido para Comprobantes de Pago Nequi (RONDA)

> **Protocolo obligatorio de arranque (Prompt Caching):**
> 1. Lee en este orden exacto: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`.
> 2. **PROHIBIDO** leer completos `src/client.ts` o `index.html` (usa `rg -n` / `Select-String` y lectura por rangos).
> 3. **NO** hagas `git reset --hard`, `git checkout -- .`, `git push` ni despliegues a producción. Trabaja respetando cambios previos en el árbol local y validando exclusivamente contra el **Firebase Local Emulator Suite** (`127.0.0.1:8081` Firestore · `127.0.0.1:9099` Auth · `127.0.0.1:5002` Hosting).

---

## Metadatos de la Tarea

- **ID de tarea:** `S2-NEQUI-OCR`
- **Título:** Implementar lectura OCR no bloqueante de capturas Nequi con autocompletado de referencia, validación cruzada de monto/destino y semáforo para SuperAdmin
- **Frentes:** `A3 (Frontend)` + `A1 (Seguridad Firestore)` + `A4 (QA Emulador)`
- **Responsable asignado:** `Cline (Ejecutor Autónomo)`
- **Revisor independiente:** `A0 (Antigravity)`
- **Prioridad:** `P1 (Alta — Automatización operativa de recaudo $0)`
- **Rama objetivo al cerrar:** `feat/nequi-receipt-ocr`

---

## 1. Contexto y Arquitectura ($0 Costo · Cero Peso en Bundle Inicial)

RONDA opera por defecto con `PAYMENT_MODE = 'nequi_manual'` (`src/config/payment.ts`) y el modal `Payment.openNequiProofCheckout()` (`src/payment.ts`), que comprime el comprobante a JPEG `<= 340 KB` y registra la revisión en `paymentReviews/{reviewId}` vía `DB.submitNequiPaymentReview()` (`src/db.ts`).

Además, RONDA **ya carga dinámicamente `Tesseract.js v5` por CDN** en `src/verification.ts:142-177` (`https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js`) con patrón no bloqueante (`Promise.race` + timeout suave). **NO instales paquetes nuevos en `package.json`**: reutiliza exactamente ese enfoque lazy-loaded por CDN para mantener `0 kB` extra en el bundle inicial.

### Regla Inquebrantable de Seguridad (A1)
El OCR se ejecuta en el navegador del cliente, por lo que **es una señal asistida de UX y pre-auditoría para el operador, NUNCA un auto-otorgador de `hasTicket: true`**.
- El cliente **jamás** puede escribir `hasTicket: true` ni `paymentStatus: 'approved'`.
- Si Tesseract hace timeout en red móvil lenta o no logra leer una fuente estilizada, **nunca debe bloquear el envío del comprobante**: degrada limpiamente a `verdict: 'unreadable'` y permite al usuario enviar la captura para revisión humana.

---

## 2. LOOP DE EJECUCIÓN AUTÓNOMA (Máx. 7 iteraciones)

```text
PARA cada iteración i = 1..7:
  1. Verificar emulador activo: `node scripts/firebase-emulator.cjs status`
     (si algún puerto 8081/9099/5002 está caído, reportar o iniciar emulador local).
  2. Ejecutar la siguiente TAREA PENDIENTE (T0 → T6) que aún esté en [ ].
  3. Tras cada tarea ejecutada, correr la batería de verificación rápida:
     - `node scripts/check-repo-hygiene.cjs`
     - `npx tsc --noEmit` (corregir cualquier error de tipos antes de avanzar)
     - `node test/test-nequi-ocr-parser.cjs` (a partir de T1)
     - `node test/test-nequi-ocr-emulator.mjs` (a partir de T4)
     - `npm run check:html`
  4. Al completar T0..T5, ejecutar validación integral:
     - `npm test`
     - `npx vite build`
     - `graphify update .`
  5. Si TODAS las casillas T0..T6 están en [x] y TODOS los comandos devuelven EXIT 0 → SALIR y emitir la Tabla Final de Evidencias.
```

> **Anti-Reward-Hacking:** Prohibido borrar, saltar o debilitar aserciones de tests o reglas en `firestore.rules` para forzar un `PASS`. Si una regla rechaza un payload, corrige el esquema o la validación exacta manteniendo whitelist estricta.

---

## 3. TAREAS PENDIENTES (Checklist Paso a Paso)

- [ ] **T0 · Saneamiento previo de TypeScript y CSP para Web Worker de Tesseract (`firebase.json`)**
  1. Corre `npx tsc --noEmit`. Si existen errores previos en el working tree (ej. en `src/night-menu.ts`, `src/db.ts`, `src/host-admin.ts` o `src/superadmin.ts`), resuélvelos quirúrgicamente sin revertir la lógica funcional existente hasta dejar `npx tsc --noEmit` en **0 errores**.
  2. En `firebase.json` (encabezado `Content-Security-Policy`), asegúrate de que Tesseract v5 pueda instanciar su Web Worker y descargar `spa.traineddata` sin violación CSP:
     - Añadir `worker-src 'self' blob:;`
     - En `connect-src`, incluir `https://tessdata.projectnaptha.com` (además de `https://cdn.jsdelivr.net` que ya existe).

- [ ] **T1 · Módulo puro de parsing y OCR de comprobantes Nequi (`src/nequi-ocr.ts`) + Suite Unitaria Node (`test/test-nequi-ocr-parser.cjs`)**
  1. Crear `src/nequi-ocr.ts` separando claramente:
     - **Parser determinista puro (sin DOM, 100% testable en Node):**
       `parseNequiReceiptText(rawText: string, expected: { amountCop: number; nequiPhone: string }): NequiOcrSummary`
       Debe extraer y evaluar sobre texto normalizado (tolerante a tildes, saltos de línea y ruido común de OCR como `O`/`0` en montos):
       - `extractedReference`: detectar referencia Nequi real (ej. patrón `\bM\d{6,14}\b` o token alfanumérico tras `Referencia` / `Ref` / `Código`, ignorando palabras genéricas como `MOVIMIENTO`).
       - `extractedAmountCop`: parsear formatos colombianos de Nequi (`$ 55.000,00`, `$55.000`, `$ 55,000.00`, `¿Cuánto? $ 55.000,00`, `Valor: $55000`) descartando los decimales `,00` / `.00` para obtener el entero en COP (`55000`).
       - `extractedPhoneLast4`: detectar el número destino (`316 974 9677`, `3169749677`, `+57 316 974 9677` o máscara `***9677`) y comparar los últimos 4 dígitos (y 10 dígitos si están completos) contra `expected.nequiPhone`.
       - `nequiKeywordsFound`: conteo de señales semánticas (`NEQUI`, `ENVIO`, `EXITOSO`, `MOVIMIENTO`, `CUANTO`, `PARA`, `REFERENCIA`, `DISPONIBLE`, `BRE-B`).
       - `amountMatches`: `extractedAmountCop === expected.amountCop`.
       - `phoneMatches`: coincidencia de teléfono completo o sufijo de 4 dígitos con `NEQUI_PHONE`.
       - `verdict`:
         * `'match'` → `amountMatches && (phoneMatches || Boolean(extractedReference)) && nequiKeywordsFound >= 2`
         * `'mismatch'` → `(extractedAmountCop !== null && !amountMatches)` o `(extractedPhoneLast4 !== null && !phoneMatches)`
         * `'partial'` → detectó al menos 1 dato (`extractedReference`, `amountMatches`, `phoneMatches` o `nequiKeywordsFound >= 2`) sin contradicción de monto/teléfono
         * `'unreadable'` → texto vacío, timeout o `0` señales reconocibles.
     - **Runner OCR en navegador (`scanNequiReceiptImage`):**
       - Carga perezosa única (singleton promise) de `https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js`.
       - Pre-procesamiento en `<canvas>` antes de pasar a Tesseract: escalar a máx. `1280px`, convertir a escala de grises con estiramiento de contraste (para soportar capturas Nequi tanto en **modo claro** como en **modo oscuro** `#200020`).
       - Ejecución con `Promise.race` y timeout no bloqueante de `6500 ms`, garantizando `worker.terminate()` en `finally` (cero fugas de memoria/workers).
  2. Crear `test/test-nequi-ocr-parser.cjs` ( o `.mjs`) con mínimo **10 casos de prueba**:
     - Comprobante Nequi modo claro estándar (`¡Envío exitoso!`, `$ 55.000,00`, `316 974 9677`, `Referencia M19482736`) → `verdict: 'match'`, `extractedAmountCop: 55000`, `extractedReference: 'M19482736'`.
     - Comprobante Nequi detalle de movimiento modo oscuro con saltos de línea y ruido OCR.
     - Transferencia QR / Bre-B con teléfono enmascarado `***9677` y monto exacto → `phoneMatches: true`, `verdict: 'match'`.
     - Monto inferior/distinto (`$ 15.000,00` cuando el evento vale `55000`) → `verdict: 'mismatch'`, `amountMatches: false`.
     - Número destino distinto (`300 111 2233`) → `verdict: 'mismatch'`, `phoneMatches: false`.
     - Imagen ajena (selfie / meme / texto sin keywords ni montos) → `verdict: 'unreadable'`.
     - Timeout simulado → degrada a `verdict: 'unreadable'` sin lanzar excepción.

- [ ] **T2 · Integración UX Reactiva en el Modal de Pago Nequi (`src/payment.ts` y `src/client.ts`)**
  1. En `Payment.openNequiProofCheckout()` (`src/payment.ts`):
     - Al seleccionar archivo en `#nequi-proof-file`, ejecutar en paralelo `compressProofImageToJpeg(file)` y `scanNequiReceiptImage(file, { amountCop, nequiPhone: NEQUI_PHONE })`.
     - Mostrar indicador de estado OCR bajo la vista previa (`🔍 Leyendo datos del comprobante...` → resultado).
     - **Autocompletado inteligente de referencia:** Si `ocr.extractedReference` es válido (`>= 4` chars) y `#nequi-ref-input` aún contiene la referencia sintética inicial (`NEQ-...`) o está vacío, reemplazar automáticamente el valor de `#nequi-ref-input` con `ocr.extractedReference` y resaltarlo sutilmente.
     - **Semáforo visual al usuario (todo sanitizado con `escapeHtml`):**
       * `match`: cápsula verde (`✓ Comprobante verificado por OCR: $XX.XXX COP · Ref ...`).
       * `partial`: cápsula ámbar informativa (`ℹ️ Lectura parcial del comprobante. Nuestro equipo lo validará manualmente.`).
       * `mismatch`: alerta preventiva ámbar/roja (`⚠️ El monto o número detectado en la imagen no coincide con $XX.XXX COP al Nequi ${phoneDisplay}. Verifica que subiste la captura correcta.`) + checkbox de confirmación explícita *"Confirmo que esta captura corresponde a mi pago"* antes de habilitar `#nequi-btn-submit` cuando `verdict === 'mismatch'`.
       * `unreadable`: aviso neutro no bloqueante (`No pudimos leer automáticamente el texto de la imagen; puedes enviarla igualmente para revisión manual.`).
     - Incluir `ocrSummary` en `NequiProofCheckoutResult` y pasarlo desde `src/client.ts` hacia `DB.submitNequiPaymentReview(...)` (tanto en primera reserva como en `#btn-feed-resubmit-nequi`).

- [ ] **T3 · Persistencia Acotada en `src/db.ts` y Blindaje Estricto en `firestore.rules`**
  1. En `src/db.ts`:
     - Añadir interfaz `NequiOcrSummaryData` (sin guardar `rawText` completo por minimización de datos Ley 1581 — guardar únicamente campos estructurados: `verdict`, `confidence`, `extractedReference`, `extractedAmountCop`, `extractedPhoneLast4`, `amountMatches`, `phoneMatches`, `nequiKeywordsFound`, `scannedAt`).
     - Aceptar `ocrSummary?: NequiOcrSummaryData` opcional en `NequiPaymentReviewInput` y persistirlo limpio en `paymentReviews/{reviewId}`.
  2. En `firestore.rules`:
     - Añadir helper `validPaymentReviewOcr(ocr)` que valide:
       * `ocr is map`
       * `ocr.keys().hasOnly(['verdict', 'confidence', 'extractedReference', 'extractedAmountCop', 'extractedPhoneLast4', 'amountMatches', 'phoneMatches', 'nequiKeywordsFound', 'scannedAt'])`
       * `ocr.get('verdict', '') in ['match', 'partial', 'mismatch', 'unreadable']`
       * `ocr.get('confidence', 0) is number && ocr.get('confidence', 0) >= 0 && ocr.get('confidence', 0) <= 100`
       * Límites de longitud en strings (`extractedReference <= 40`, `extractedPhoneLast4 <= 10`, `scannedAt <= 40`) y tipos booleanos/numéricos estrictos.
     - Permitir `'ocrSummary'` opcional dentro de `validPaymentReviewCreate(reviewId)` (`!data.keys().hasAny(['ocrSummary']) || validPaymentReviewOcr(data.ocrSummary)`).
     - Mantener intacta la prohibición de que el cliente escriba `hasTicket == true` o `paymentStatus == 'approved'`.

- [ ] **T4 · Pruebas de Reglas y Flujo Completo en Emulador (`test/test-nequi-ocr-emulator.mjs`)**
  1. Crear `test/test-nequi-ocr-emulator.mjs` que cargue `firestore.rules` actualizadas en `http://127.0.0.1:8081` y verifique:
     - **Caso 1 (OK):** Cliente crea `paymentReviews/{id}` + actualiza `users/{uid}` en `writeBatch` con `ocrSummary` válido (`verdict: 'match'`, `amountMatches: true`) → permitido (`PASS`), verificando que `users/{uid}.hasTicket` sigue en `false`.
     - **Caso 2 (OK retrocompatible):** Cliente crea `paymentReviews/{id}` sin `ocrSummary` → permitido (`PASS`).
     - **Caso 3 (Seguridad A1):** Cliente intenta inyectar campos arbitrarios o texto gigante en `ocrSummary` (ej. `rawText` de 50 KB o `verdict: 'hacked'`) → rechazado con `PERMISSION_DENIED` (`PASS`).
     - **Caso 4 (Seguridad A1):** Cliente intenta ponerse `hasTicket: true` junto con `ocrSummary.verdict = 'match'` → rechazado con `PERMISSION_DENIED` (`PASS`).
     - **Caso 5 (Resolución Staff):** SuperAdmin consulta la revisión con `ocrSummary` y aprueba el pago (`status: 'approved'`, `users/{uid}.hasTicket: true`, `paymentPending: false`) → permitido (`PASS`).

- [ ] **T5 · Semáforo OCR y Acciones Rápidas de Conciliación en SuperAdmin (`src/superadmin.ts`)**
  1. En `src/db.ts`, añadir helper `getPendingPaymentReviews()` / `getPaymentReviewsForEvent(eventId?)` (lectura acotada para staff).
  2. En la vista de Reservas y Asistentes de `src/superadmin.ts` (`renderBookingsSection`):
     - Cruzar cada reserva pendiente (`paymentPending === true` / `paymentReviewId`) con su documento en `paymentReviews`.
     - Mostrar píldora semáforo OCR sanitizada con `escapeHtml()`:
       * `🟢 OCR Match ($55.000 · M...)`
       * `🟡 OCR Parcial`
       * `🔴 OCR Discrepancia ($XX.XXX)`
       * `⚪ Sin lectura OCR`
     - Añadir botón **👁️ Ver comprobante / Aprobar** que abra la imagen `proofImage` junto al resumen OCR y permita ejecutar `DB.resolveNequiPaymentReview(reviewId, 'approved' | 'rejected', adminUid, reason)` en 1 clic refrescando la tabla.

- [ ] **T6 · Documentación, Actualización de Grafo y Cierre Limpio**
  1. Documentar de forma concisa el flujo OCR Nequi y su modelo de seguridad en `docs/HISTORIAL_INTERACCIONES.md`.
  2. Ejecutar `graphify update .` para sincronizar el grafo AST.
  3. Ejecutar `node scripts/check-repo-hygiene.cjs` confirmando `0 corruptos, 0 temporales`.
  4. NO hacer `git push` ni desplegar a producción; dejar todo listo y verificado para revisión de Antigravity/usuario.

---

## 4. Formato Obligatorio del Reporte Final de Cline

| # | Criterio / Gate | Estado (`PASS`/`FAIL`) | Evidencia (Comando exacto y resumen de salida) |
|---|---|---|---|
| 1 | Higiene del repositorio (`check:hygiene`) | | |
| 2 | TypeScript estricto (`npx tsc --noEmit`) | | |
| 3 | Unit tests Parser OCR Nequi (`node test/test-nequi-ocr-parser.cjs`) | | |
| 4 | Reglas Firestore + Batch Emulador (`node test/test-nequi-ocr-emulator.mjs`) | | |
| 5 | Regresión KYC & Integridad HTML (`npm test && npm run check:html`) | | |
| 6 | Build Producción Vite (`npx vite build`) | | |
| 7 | Sincronización Grafo AST (`graphify update .`) | | |
