# CLINE LOOP — Módulo OCR Asistido para Comprobantes de Pago Nequi (RONDA)

> **Protocolo obligatorio de arranque (Prompt Caching):**
> 1. Lee en este orden exacto: `AGENTS.md` → `docs/index.md` → `docs/HISTORIAL_INTERACCIONES.md`.
> 2. **PROHIBIDO** leer completos `src/client.ts` o `index.html` (usa `rg -n` / `Select-String` y lectura por rangos).
> 3. **NO** hagas `git reset --hard`, `git checkout -- .`, `git push` ni despliegues a producción. Trabaja respetando cambios previos en el árbol local y validando exclusivamente contra el **Firebase Local Emulator Suite** (`127.0.0.1:8081` Firestore · `127.0.0.1:9099` Auth · `127.0.0.1:5002` Hosting).

---

## Metadatos de la Tarea

- **ID de tarea:** `S2-NEQUI-OCR`
- **Título:** Automatizar la pre-validación de comprobantes Nequi mediante OCR en navegador (extracción de monto, referencia, fecha y número destino + semáforo en Panel de Pagos SuperAdmin)
- **Frentes:** `A3 (Frontend)` + `A1 (Seguridad Firestore)` + `A4 (QA Emulador)`
- **Responsable asignado:** `Cline (Ejecutor Autónomo)`
- **Revisor independiente:** `A0 (Antigravity)`
- **Prioridad:** `P1 (Alta — Automatización operativa de recaudo $0)`
- **Rama objetivo al cerrar:** `feat/nequi-receipt-ocr`

---

## 1. Contexto y Arquitectura ($0 Costo · 0 kB en Bundle Inicial)

RONDA opera por defecto con `PAYMENT_MODE = 'nequi_manual'` (`src/config/payment.ts`), capturando comprobantes en `Payment.openNequiProofCheckout()` (`src/payment.ts`), persistiendo en `paymentReviews/{reviewId}` vía `DB.submitNequiPaymentReview()` (`src/db.ts`) y auditando en tiempo real desde **`src/panels/nequi-payments-panel.ts`** (Historial y Verificación de Pagos en SuperAdmin).

RONDA **ya usa `Tesseract.js v5` lazy-loaded por CDN** (`https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js`) y `firebase.json` ya incluye `worker-src 'self' blob:;` y `https://tessdata.projectnaptha.com` en el CSP.
- **NO instales paquetes nuevos en `package.json`**: reutiliza la carga perezosa por CDN (singleton promise) para mantener `0 kB` extra en el bundle inicial.

### Regla Inquebrantable de Seguridad (A1)
El OCR corre en el navegador del cliente, por lo que **es una señal asistida de UX y pre-auditoría para SuperAdmin, NUNCA un auto-otorgador de `hasTicket: true`**.
- El cliente **jamás** puede escribir `hasTicket: true` ni `paymentStatus: 'approved'`.
- Si Tesseract hace timeout o no logra leer una captura, **nunca debe bloquear el envío del comprobante**: degrada limpiamente a `verdict: 'unreadable'` y permite enviarlo a revisión humana.
- Por minimización de datos (Ley 1581), **NO** persistir `rawText` completo en Firestore; guardar únicamente campos estructurados en `ocrSummary`.

---

## 2. LOOP DE EJECUCIÓN AUTÓNOMA (Máx. 7 iteraciones)

```text
PARA cada iteración i = 1..7:
  1. Verificar emulador activo: `node scripts/firebase-emulator.cjs status`
     (si algún puerto 8081/9099/5002 está caído, reportar o iniciar emulador local).
  2. Ejecutar la siguiente TAREA PENDIENTE (T0 → T6) que aún esté en [ ].
  3. Tras cada tarea ejecutada, correr verificación rápida:
     - `node scripts/check-repo-hygiene.cjs`
     - `npx tsc --noEmit` (corregir cualquier error de tipos en archivos tocados antes de avanzar)
     - `node test/test-nequi-ocr-parser.cjs` (a partir de T1)
     - `node test/test-nequi-ocr-emulator.mjs` (a partir de T4)
     - `npm run check:html`
  4. Al completar T0..T5, ejecutar validación integral:
     - `npm test`
     - `npm run build` (actualiza dist/ para 127.0.0.1:5002)
     - `graphify update .`
  5. Si TODAS las casillas T0..T6 están en [x] y TODOS los comandos devuelven EXIT 0 → SALIR y emitir la Tabla Final de Evidencias.
```

> **Anti-Reward-Hacking:** Prohibido borrar, saltar o debilitar aserciones de tests o reglas en `firestore.rules` para forzar un `PASS`. Si una regla rechaza un payload, corrige el esquema o la validación manteniendo whitelist estricta.

---

## 3. TAREAS PENDIENTES (Checklist Paso a Paso)

- [ ] **T0 · Verificación de CSP (`firebase.json`) y estado base de tipos**
  1. Confirmar que `firebase.json` mantiene en `Content-Security-Policy`: `worker-src 'self' blob:;` y `https://tessdata.projectnaptha.com` + `https://cdn.jsdelivr.net` en `connect-src`.
  2. Ejecutar `npx tsc --noEmit` para identificar si existen errores previos antes de editar (si hay un error trivial bloqueante en archivos del working tree, reportarlo o resolverlo sin revertir lógica existente).

- [ ] **T1 · Módulo puro de parsing + runner OCR (`src/nequi-ocr.ts`) y Suite Unitaria (`test/test-nequi-ocr-parser.cjs`)**
  1. Crear `src/nequi-ocr.ts` separando claramente:
     - **Tipos exportados (`NequiOcrVerdict`, `NequiOcrSummary`):**
       - `verdict`: `'match' | 'partial' | 'mismatch' | 'unreadable'`
       - `confidence`: `number` (0–100)
       - `extractedReference`: `string | null`
       - `extractedAmountCop`: `number | null`
       - `extractedPhoneLast4`: `string | null`
       - `extractedDateText`: `string | null` (ej. fecha/hora leída del comprobante, máx. 40 chars)
       - `amountMatches`: `boolean`
       - `phoneMatches`: `boolean`
       - `nequiKeywordsFound`: `number`
       - `scannedAt`: `string` (ISO 8601)
     - **Parser determinista puro (sin DOM, 100% testable en Node):**
       `parseNequiReceiptText(rawText: string, expected: { amountCop: number; nequiPhone: string }): NequiOcrSummary`
       Debe normalizar tildes, saltos de línea y ruido OCR común (`O`/`0`, `I`/`1` en montos/números) y extraer:
       - `extractedReference`: patrón `\bM\d{6,14}\b` o token alfanumérico tras `Referencia` / `Ref` / `Código` (ignorando palabras genéricas como `MOVIMIENTO` o `EXITOSO`).
       - `extractedAmountCop`: formatos colombianos Nequi (`$ 55.000,00`, `$55.000`, `$ 55,000.00`, `¿Cuánto? $ 55.000,00`, `Valor: $55000`), descartando decimales `,00`/`.00` → entero COP (`55000`).
       - `extractedPhoneLast4`: detectar teléfono destino (`316 974 9677`, `3169749677`, `+57 316 974 9677` o enmascarado `***9677`) y validar contra `expected.nequiPhone`.
       - `extractedDateText`: detectar fecha/hora si aparece (ej. `10 de diciembre de 2026`, `10/12/2026`, `09:43 a. m.`), truncada a máx. 40 chars.
       - `nequiKeywordsFound`: conteo de señales (`NEQUI`, `ENVIO`, `EXITOSO`, `MOVIMIENTO`, `CUANTO`, `PARA`, `REFERENCIA`, `DISPONIBLE`, `BRE-B`).
       - Reglas de `verdict`:
         * `'match'` → `amountMatches && (phoneMatches || Boolean(extractedReference)) && nequiKeywordsFound >= 2`
         * `'mismatch'` → `(extractedAmountCop !== null && !amountMatches)` o `(extractedPhoneLast4 !== null && !phoneMatches)`
         * `'partial'` → al menos 1 dato útil (`extractedReference`, `amountMatches`, `phoneMatches` o `nequiKeywordsFound >= 2`) sin contradicción de monto ni teléfono
         * `'unreadable'` → texto vacío, timeout o `0` señales reconocibles.
     - **Runner OCR en navegador (`scanNequiReceiptImage`):**
       - Carga perezosa única (singleton promise) de `https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js`.
       - Pre-procesamiento en `<canvas>`: escalar a máx. `1280px`, escala de grises + estiramiento de contraste e inversión automática si el fondo promedio es oscuro (para soportar comprobantes Nequi en **modo claro** y **modo oscuro** `#200020`).
       - Ejecución con `Promise.race` y timeout no bloqueante de `6500 ms`, garantizando `worker.terminate()` en `finally`.
  2. Crear `test/test-nequi-ocr-parser.cjs` con mínimo **10 casos de prueba** (modo claro, modo oscuro con ruido OCR, QR/Bre-B con `***9677`, monto distinto → `mismatch`, teléfono destino distinto → `mismatch`, imagen sin texto/ajena → `unreadable`, timeout degradado sin excepción, etc.).

- [ ] **T2 · Integración UX Reactiva en el Modal de Pago Nequi (`src/payment.ts` y `src/client.ts`)**
  1. En `Payment.openNequiProofCheckout()` (`src/payment.ts`):
     - Al seleccionar archivo en `#nequi-proof-file`, ejecutar en paralelo `compressProofImageToJpeg(file)` y `scanNequiReceiptImage(file, { amountCop, nequiPhone: NEQUI_PHONE })`.
     - Mostrar estado en vivo bajo la vista previa (`🔍 Leyendo datos del comprobante...` → resultado).
     - **Autocompletado inteligente de referencia:** si `ocr.extractedReference` tiene `>= 4` chars y `#nequi-ref-input` está vacío o mantiene la referencia sintética `NEQ-...`, rellenar automáticamente con `ocr.extractedReference` y resaltarlo sutilmente.
     - **Semáforo visual sanitizado con `escapeHtml`:**
       * `match`: cápsula verde (`✓ Comprobante leído por OCR: $XX.XXX COP · Ref ...`).
       * `partial`: cápsula ámbar (`ℹ️ Lectura parcial. Nuestro equipo verificará el comprobante manualmente.`).
       * `mismatch`: alerta preventiva ámbar/roja (`⚠️ El monto o número destino detectado no coincide con $XX.XXX COP al Nequi ${phoneDisplay}.`) + checkbox obligatorio *"Confirmo que esta captura corresponde a mi pago"* antes de habilitar `#nequi-btn-submit`.
       * `unreadable`: aviso neutro no bloqueante que permite enviar igualmente para revisión manual.
     - Incluir `ocrSummary` en `NequiProofCheckoutResult` y propagarlo en `src/client.ts` hacia `DB.submitNequiPaymentReview(...)` (tanto en flujo principal como en `#btn-feed-resubmit-nequi`).

- [ ] **T3 · Persistencia Tipada en `src/db.ts` y Blindaje Estricto en `firestore.rules`**
  1. En `src/db.ts`:
     - Definir `NequiOcrSummaryData` (sin `rawText`) y tipar `ocrSummary?: NequiOcrSummaryData` en `NequiPaymentReviewInput` y `NequiPaymentReview` (reemplazando `ocrSummary?: string`).
     - En `submitNequiPaymentReview`, persistir `ocrSummary` sanitizado solo cuando exista.
  2. En `firestore.rules`:
     - Añadir helper `validPaymentReviewOcr(ocr)` con whitelist estricta:
       * `ocr is map`
       * `ocr.keys().hasOnly(['verdict', 'confidence', 'extractedReference', 'extractedAmountCop', 'extractedPhoneLast4', 'extractedDateText', 'amountMatches', 'phoneMatches', 'nequiKeywordsFound', 'scannedAt'])`
       * `ocr.get('verdict', '') in ['match', 'partial', 'mismatch', 'unreadable']`
       * `ocr.get('confidence', 0) is number && ocr.get('confidence', 0) >= 0 && ocr.get('confidence', 0) <= 100`
       * Validación de tipos/longitudes (`extractedReference <= 40`, `extractedPhoneLast4 <= 10`, `extractedDateText <= 40`, `scannedAt <= 40`, booleanos y números).
     - Permitir `'ocrSummary'` opcional en `validPaymentReviewCreate(reviewId)` (`!data.keys().hasAny(['ocrSummary']) || validPaymentReviewOcr(data.ocrSummary)`).
     - Mantener intacta la prohibición de que el cliente escriba `hasTicket == true` o `paymentStatus == 'approved'`.

- [ ] **T4 · Pruebas de Reglas y Flujo Completo en Emulador (`test/test-nequi-ocr-emulator.mjs`)**
  1. Crear `test/test-nequi-ocr-emulator.mjs` contra `http://127.0.0.1:8081` validando 5 casos:
     - **Caso 1 (OK):** Cliente crea `paymentReviews/{id}` + actualiza `users/{uid}` en `writeBatch` con `ocrSummary` válido (`verdict: 'match'`) → `PASS` y `hasTicket` permanece `false`.
     - **Caso 2 (Retrocompatible):** Cliente crea `paymentReviews/{id}` sin `ocrSummary` → `PASS`.
     - **Caso 3 (Seguridad A1):** Cliente intenta inyectar `rawText` o `verdict: 'hacked'` en `ocrSummary` → `PERMISSION_DENIED` (`PASS`).
     - **Caso 4 (Seguridad A1):** Cliente intenta setear `hasTicket: true` junto con `ocrSummary.verdict = 'match'` → `PERMISSION_DENIED` (`PASS`).
     - **Caso 5 (Resolución Staff):** SuperAdmin lee `ocrSummary` y aprueba el pago (`status: 'approved'`, `users/{uid}.hasTicket: true`, `paymentPending: false`) → `PASS`.

- [ ] **T5 · Semáforo OCR y Datos Extraídos en el Panel de Pagos (`src/panels/nequi-payments-panel.ts`)**
  1. En `src/panels/nequi-payments-panel.ts`:
     - Mostrar píldora semáforo OCR sanitizada con `escapeHtml()` en cada fila de la tabla de pagos:
       * `🟢 OCR Match` (con monto/ref detectada en tooltip o subtítulo)
       * `🟡 OCR Parcial`
       * `🔴 OCR Discrepancia`
       * `⚪ Sin OCR` (para registros previos o `unreadable`)
     - Añadir filtro rápido opcional por veredicto OCR (o integrarlo limpiamente en la barra de filtros existente).
     - En `openProofModal(review)` (manteniendo `formatDateTime(review.createdAt)`), mostrar una tarjeta de **Lectura OCR del Comprobante** junto a la imagen `proofImage` con:
       * Veredicto + Confianza (`%`)
       * Monto leído vs. Monto esperado (resaltado en verde si coincide, rojo si discrepa)
       * Referencia leída
       * Últimos 4 dígitos del Nequi destino (verde/rojo)
       * Fecha leída en el comprobante (si existe)
     - Mantener los botones `✓ Aprobar y Confirmar Cupo` y `✕ Rechazar Pago` operando con `DB.resolveNequiPaymentReview(...)`.

- [ ] **T6 · Documentación, Build, Grafo AST y Cierre Limpio**
  1. Documentar el flujo OCR Nequi y su modelo de seguridad A1 en `docs/HISTORIAL_INTERACCIONES.md`.
  2. Ejecutar `npm run build` para regenerar `dist/` (verificando `127.0.0.1:5002/superadmin`).
  3. Ejecutar `graphify update .` para sincronizar el grafo AST.
  4. Ejecutar `node scripts/check-repo-hygiene.cjs` confirmando `0 corruptos, 0 temporales`.
  5. NO hacer `git push` ni desplegar a producción.

---

## 4. Formato Obligatorio del Reporte Final de Cline

| # | Criterio / Gate | Estado (`PASS`/`FAIL`) | Evidencia (Comando exacto y resumen de salida) |
|---|---|---|---|
| 1 | Higiene del repositorio (`check:hygiene`) | | |
| 2 | TypeScript estricto (`npx tsc --noEmit`) | | |
| 3 | Unit tests Parser OCR Nequi (`node test/test-nequi-ocr-parser.cjs`) | | |
| 4 | Reglas Firestore + Batch Emulador (`node test/test-nequi-ocr-emulator.mjs`) | | |
| 5 | Regresión KYC & Integridad HTML (`npm test && npm run check:html`) | | |
| 6 | Build Producción Vite (`npm run build`) | | |
| 7 | Sincronización Grafo AST (`graphify update .`) | | |
