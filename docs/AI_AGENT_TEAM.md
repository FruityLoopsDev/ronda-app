# RONDA — Equipo de agentes IA y modelo de ejecución

Repositorio: https://github.com/FruityLoopsDev/ronda-app  
Rama base: main  
Rama de documentación: chore/ai-agent-team-foundation

## 1. Stack real del proyecto (fuente: AGENTS.md, docs/index.md y docs/MASTER_REFERENCE.md)

No reemplazar el stack actual por Firebase-only ni introducir Codex como dependencia obligatoria. El stack documentado de RONDA es:
- Antigravity IDE Agent: arquitecto y orquestador; produce implementation_plan.md, task.md y walkthrough.md.
- Cline en VS Code: ejecutor autónomo local; modifica código, ejecuta comandos, tests y builds siguiendo las tareas aprobadas.
- Perplexity vía OmniRoute/MCP: investigación externa y verificación de documentación de terceros antes de integrar APIs.
- DeepSeek Harness vía OmniRoute/MCP: razonamiento matemático especializado para src/mem-rr-v2/.
- OmniRoute/MCP: capa de herramientas descrita por el proyecto; validar que esté disponible antes de depender de ella.
- Frontend: Vanilla TypeScript + Vite, SPA multi-vista y Firebase Hosting.
- Identidad/datos: Firebase Authentication + Cloud Firestore.
- Backend serverless: Vercel Functions en functions-vercel/api/.
- Pagos: Wompi Web Checkout; fallback Nequi QR/manual según el flujo existente.
- Web3: Polygon/ERC-721 y pruebas de existencia descritas en el repositorio.
- QA: TypeScript compiler, Vite build, scripts del proyecto, Firebase Emulator cuando aplique y Chrome/Playwright para flujos E2E si está configurado.

## 2. Equipo funcional — siete responsabilidades

Las siguientes son responsabilidades de trabajo, no siete agentes autónomos ya desplegados. Antigravity distribuye las tareas y Cline ejecuta los cambios locales; Perplexity y DeepSeek se usan como especialistas cuando corresponda.

| ID | Especialidad | Responsable operativo | Entregable |
|---|---|---|---|
| A0 | Arquitectura y orquestación | Antigravity | implementation_plan.md, task.md, decisiones y walkthrough.md |
| A1 | Seguridad Firebase / privacidad | Cline, con revisión de Antigravity | Reglas, Auth, KYC, Storage si aplica, auditoría y pruebas negativas |
| A2 | Backend serverless / datos | Cline | APIs Vercel, contratos Firestore, webhooks, idempotencia |
| A3 | Frontend / UX | Cline | Vistas SPA, landing y paneles conectados a los contratos reales |
| A4 | QA / release | Cline ejecuta; Antigravity valida | tsc, tests, build, integridad HTML/assets y E2E |
| A5 | Algoritmo y experiencia del evento | DeepSeek Harness para matemática; Cline integra | mem-rr-v2, rotaciones, check-in, matching mutuo |
| A6 | Producto, research y operaciones | Antigravity + Perplexity | criterios de aceptación, eventos, aliados, operación y documentación |

## 3. Protocolo obligatorio de inicio de sesión

Los agentes deben leer, en este orden, el bloque estático definido por el repositorio:
1. AGENTS.md
2. docs/index.md
3. docs/HISTORIAL_INTERACCIONES.md

Después leer solo los módulos relevantes indicados por docs/index.md. No leer completos los archivos XL prohibidos por AGENTS.md; localizar símbolos y abrir rangos pequeños. Respetar el protocolo de prompt caching y no repetir lecturas innecesarias.

## 4. Líneas de trabajo y asignaciones

### Sprint 0 — Verdad del repositorio
- A0: actualizar el mapa de PR, issues, commits y estado real de main; reconciliar los reportes anteriores que mencionaban PR #1–#12 con el estado actual.
- A4: reproducir baseline con npx tsc --noEmit, npm run build, node scripts/check-html-integrity.cjs y los tests definidos en package.json.
- A1: revisar firestore.rules, firebase.json y los endpoints sensibles contra el historial de seguridad; comprobar que los hallazgos reportados como corregidos siguen corregidos.
- A2: mapear contratos entre src/payment.ts, src/api-client.ts y functions-vercel/api/.
- A5: ejecutar node src/mem-rr-v2/bench.ts y documentar resultados actuales.
- A6: revisar flujos funcionales en landing.html, partners.html, network.html y superadmin.html sin asumir que las pantallas equivalen a funcionalidad backend.

### Sprint 1 — Seguridad, pagos y operación confiable
- A1/A2: revisar permisos, KYC, webhooks Wompi, secretos, validación de precio, firma, estados VOIDED y protección de endpoints.
- A4: pruebas de autorización positiva/negativa, idempotencia de webhook, pagos duplicados y regresiones.
- A0: ordenar bloqueos P0/P1 y aprobar el plan antes de cambios amplios.

### Sprint 2 — Eventos, reservas y check-in
- A2/A3: verificar publicación de eventos, cupos, reserva y sincronización de paneles.
- A5: revisar replanificación ante no-show, check-in y el contrato del motor mem-rr-v2.
- A4: probar concurrencia, desconexión, reintentos y flujos de staff/cliente.

### Sprint 3 — Matching, postevento y operación B2B
- A5: validar privacidad de votos, matching mutuo, historial y chats efímeros.
- A6: verificar venues, CRM, hosts, comisiones, tesorería y conciliación.
- A4: pruebas de aceptación del flujo completo y evidencia de piloto.

## 5. Stack de herramientas y disciplina de cambios

- GitHub es la fuente de verdad de código, issues, ramas y PR.
- Antigravity crea planes y tareas acotadas; Cline ejecuta localmente.
- Perplexity investiga documentación actual de proveedores; sus resultados se verifican contra documentación oficial.
- DeepSeek Harness se limita al razonamiento del algoritmo mem-rr-v2; no modifica reglas de negocio ni datos sensibles.
- Firebase Emulator se usa solo cuando el proyecto/configuración lo soporta; nunca apuntar tests al proyecto productivo.
- No introducir Playwright, Codex, otra base de datos, framework o proveedor de pago como requisito sin verificar configuración existente y aprobar una decisión de arquitectura.

## 6. Reglas de ejecución

1. Nunca trabajar directamente sobre main.
2. Una tarea acotada por rama/PR; evitar que agentes editen simultáneamente los mismos archivos.
3. Antes de modificar, leer el contexto estático y los archivos específicos.
4. No inventar estado: ejecutar tests y reportar exactamente qué se ejecutó.
5. No incluir secretos, tokens, datos personales ni documentos KYC en fixtures, logs o PR.
6. Cambios en reglas, autenticación, KYC, pagos y webhooks requieren revisión independiente.
7. No integrar ni desplegar sin aprobación humana.
8. Documentar migraciones, variables de entorno, rollback y riesgos.
9. No activar cobros reales ni usar usuarios reales durante QA.
10. Actualizar docs/HISTORIAL_INTERACCIONES.md al cerrar hitos y actualizar docs/index.md si cambian los puntos de entrada.

## 7. Definition of Done

- Criterios de aceptación cubiertos.
- npx tsc --noEmit sin errores.
- Tests relevantes ejecutados y aprobados.
- npm run build correcto.
- node scripts/check-html-integrity.cjs correcto cuando se toquen páginas/assets.
- Bench del motor aprobado cuando se toque mem-rr-v2.
- Revisión de seguridad cuando se toquen auth, reglas, KYC, pagos o endpoints.
- Walkthrough con evidencia, limitaciones y rollback.
- Aprobación humana antes de merge/deploy.

## 8. Criterio de piloto

RONDA no se declara lista por tener paneles o documentación. El piloto requiere evidencia reproducible de registro, publicación de evento, reserva, pago de prueba, confirmación server-side, ticket, QR, check-in, rotaciones, preferencias privadas, match mutuo y conciliación operativa. Los controles de privacidad y seguridad son bloqueadores, no tareas opcionales.
