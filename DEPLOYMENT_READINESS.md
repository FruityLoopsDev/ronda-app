# RONDA — Readiness para Despliegue y Captura de Fundadores

## 1. VALIDACIONES TÉCNICAS (Pre-Despliegue)

### 1.1 TypeScript Typecheck
Comando: npx tsc --noEmit
Resultado esperado: 0 errores de tipado

### 1.2 Integridad de HTML
Comando: node scripts/check-html-integrity.cjs
Resultado esperado: 11 páginas + 26 assets locales OK

### 1.3 Tests Disponibles
npm run test:b2b → 100% OK (19 criterios + 56 verificaciones)
node test/test-crm-commission.cjs → 100% OK
node src/mem-rr-v2/bench.ts → 100% assertions PASSED

## 2. VALORES COMERCIALES APROBADOS (Pendiente de Definición Humana)

Los siguientes valores están marcados como `pending_approval` en `src/commercial-config.ts` y requieren aprobación humana antes de publicarse:

| Campo | Valor Actual | Estado |
|-------|-------------|--------|
| EVENT_CAPACITY.default | 24 | pending_approval |
| PRICING.founderTicket | 250000 COP | pending_approval |
| PRICING.regularTicket | 300000 COP | pending_approval |
| EVENT_DATES.nextEvent | null | no_confirmed_events |
| VENUE_CONFIG.current | null | pending |
| FOUNDER_BENEFITS.status | pending_approval | pending_approval |
| SALES_STATUS.isSalesOpen | false | pending |

Regla: No publicar valores supuestos. Usar "Por confirmar" hasta aprobación humana.

## 3. SISTEMA DE EMBAJADORES (FASE 5)

### 3.1 Archivo: src/embassador.ts

Estructura de datos para embajadores:
- id: UID del embajador (Firebase Auth)
- codigoUnico: Código de invitación único (ej. RND-ABC123)
- enlaceInvitacion: URL de invitación (ej. ronda.uno/invite/RND-ABC123)
- leadsAtribuidos, registrosVerificados, comprasConfirmadas, asistencias
- recompensasPendientes, recompensasAprobadas
- estado: activo | inactivo | suspendido

### 3.2 Reglas de Negocio
- Una recompensa solo es válida cuando cumple condiciones comerciales aprobadas
- Evitar pagos automáticos o premios duplicados
- esElegibleParaRecompensa() valida antes de entregar recompensa
- calcularRecompensaPendiente() calcula monto en COP

### 3.3 Integración Firestore
- Colección: embassadors/{embassadorId}
- Reglas de seguridad: solo staff/superadmin puede crear/editar
- Link con leads a través de campo referred_by