# 🔥 Reporte de Evidencia: Stress Test & Concurrencia Pre-Producción (Fase 23)

> **Fecha de Ejecución:** 2026-12-18  
> **Versión:** `v2.3.1-prod`  
> **Comando Ejecutado:** `firebase emulators:exec --only firestore,auth "npm run test:stress"`  
> **Exit Code:** `0`  
> **Veredicto Final:** `✅ STRESS TEST OK — APTO PARA PRODUCCIÓN`

---

## 1. Benchmark Base (`node src/mem-rr-v2/bench.ts`)

* **Validación contra fuerza bruta:** Bipartito (400 casos, 0 discrepancias) · DP exacto (200 casos, 0 discrepancias) · Búsqueda local (296 casos, 92.6% óptimos coincidentes).
* **Restricciones duras y re-optimización:** 0 violaciones de pares bloqueados · 0 referencias a ausentes tras no-shows · 0 repeticiones en re-planificación intra-noche (`alreadyMet`).
* **Mesas de 4 y grafo espacial:** 36 mesas 2+2 (100% cobertura) · `δ·D` verificado (`Δ=1.0000`).
* **Rendimiento base:** Bipartito 12+12 × 9 rondas en `1.0 ms` (`0.03 ms/ronda`) · General 20 personas × 6 rondas en `21.0 ms`.

---

## 2. Stress Test Algorítmico (`node scripts/stress-test.ts`)

| Escenario | p50 (ms) | p95 (ms) | Max (ms) | SLA (ms) | Heap (MB) | Cobertura | Resultado |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. Sala Estándar (12M + 12H × 9 rondas)** | 0.93 | 8.16 | 8.16 | < 50 | 10.6 | 100% | ✅ PASS |
| **2. Alta Densidad de Bloqueos (20M + 20H, 40% historial/vetos)** | 16.98 | 40.28 | 40.28 | < 250 | 10.0 | 100% | ✅ PASS (0 violaciones en 70 vetos) |
| **3. Caída Intra-Noche / No-Shows (15M + 15H, -4 en ronda 4)** | 4.36 | 6.98 | 6.98 | < 100 | 11.0 | 100% | ✅ PASS (0 ausentes, 0 repeticiones) |
| **4. Mesas de 4 + Grafo Espacial (`tableSize: 4`, `delta: 0.35`)** | 1.45 | 3.48 | 3.48 | < 250 | 10.6 | 100% | ✅ PASS (`distTotal=9.20`) |
| **5. Macro-Gala VIP (60M + 60H × 10 rondas)** | 8.70 | 14.87 | 14.87 | < 1500 | 9.9 | 100% | ✅ PASS (60 mesas/ronda) |

* **Memoria RAM pico observada:** `11.0 MB` (`heapUsed`).

---

## 3. Concurrencia y Condiciones de Carrera en Emulador (`node test/test-stress-concurrency.cjs`)

Ejecutado contra **Firebase Local Emulator Suite** (`Firestore 127.0.0.1:8081` + `Auth 127.0.0.1:9099`, costo `$0`):

| Vector de Prueba | Latencia Total (ms) | Tasa de Éxito / Idempotencia | Verificación |
| :--- | :---: | :---: | :--- |
| **1. Ráfaga en Puerta (40 check-ins simultáneos)** | 2361.7 | 100% (40/40) | ✅ Todos los participantes registrados vía `arrayUnion`. |
| **2. Ataque Doble Escaneo QR (10x simultáneos `usr-stress-01`)** | 357.9 | 100% (1 ocurrencia) | ✅ Idempotencia atómica verificada (41 participantes totales). |
| **3. Tormenta de Votos en Campanazo Final (24 concurrentes)** | 940.5 | 100% (24/24) | ✅ 0 pérdida de votos · 6/6 matches mutuos calculados. |
| **4. Cierre de Caja Concurrente (`night_closings/{venueId}_{eventId}`)** | 1272.4 | 100% (1 creado, 1 dedup) | ✅ Transacción idempotente; total bar `$600.000 COP` sin duplicación. |
| **5. Aislamiento de Voto por UID (`firestore.rules`)** | — | 100% | ✅ Cliente anónimo bloqueado al intentar sobrescribir voto ajeno (`PERMISSION_DENIED`). |

---

**Veredicto:** `✅ STRESS TEST OK — APTO PARA PRODUCCIÓN`
