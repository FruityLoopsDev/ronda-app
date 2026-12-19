# TASK LOOP — Llevar Gestor de Correos (`ronda-mailer` + `ronda-mail-studio`) a Producción

Sigue estrictamente las reglas de `AGENTS.md`. Ejecuta las tareas en orden (T0 → T5) y NO avances de fase si falla un check. **Prohibido** commitear secretos (`WORKER_API_KEY`, `RESEND_API_KEY`, `FIREBASE_PRIVATE_KEY`).

## T0 — Corrección de pruebas y limpieza de código
1. En `test/test-mailer-security.cjs`, corrige `simulateRequireAuth` para que valide que el token después de `'Bearer '` no esté vacío (`!headerValue.slice(7).trim()`).
2. Ejecuta `node test/test-mailer-security.cjs` y verifica `exit code 0` (todas las aserciones `PASS`).
3. Verifica en `ronda-mailer/src/index.js` y `ronda-mailer/src/firestore.js` que no queden credenciales hardcodeadas.

## T1 — Verificación de DNS de Resend (Gate de producción)
1. Ejecuta:
   ```powershell
   Resolve-DnsName -Name resend._domainkey.ronda.uno -Type TXT -Server 1.1.1.1 -ErrorAction SilentlyContinue
   Resolve-DnsName -Name send.ronda.uno -Type MX -Server 1.1.1.1 -ErrorAction SilentlyContinue
   ```
2. **SI vienen vacíos:** DETENTE en este punto de dominio, mantén `onboarding@resend.dev` temporalmente y reporta al usuario los registros faltantes en Cloudflare para que los agregue y verifique en `https://resend.com/domains`.
3. **SI ya resuelven:** elimina `pureEmail === "onboarding@resend.dev"` de `ronda-mailer/src/resend.js` y deja solo `@ronda.uno` y `fallbackEmail`.

## T2 — Hardening y despliegue del Worker (`ronda-mailer`)
1. Dentro de `ronda-mailer/`, verifica secretos requeridos con `npx wrangler secret list`:
   - `RESEND_API_KEY` (debe existir)
   - `WORKER_API_KEY` (debe existir)
   - `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY` (si faltan, pedir al usuario cargarlos con `npx wrangler secret put` sin escribirlos en el repo).
2. En `ronda-mailer/wrangler.jsonc`, confirma `ALLOWED_ORIGIN` con el origen productivo (`https://ronda.uno`, más el dominio de Pages donde se aloje `ronda-mail-studio` si aplica; quitar `http://localhost:5175` cuando ya no se pruebe en local).
3. Ejecuta `Set-Location ronda-mailer; npx wrangler deploy`.
4. Prueba un `POST` a `https://ronda-mailer.ronda-uno.workers.dev/` con `X-Ronda-Key` inválido y verifica que responda `401`.

## T3 — Despliegue de Reglas Firestore
1. Verifica que `firestore.rules` incluya `match /inbox_emails/{emailId}` y no tenga sentencias `if (...) return ...;`.
2. Despliega únicamente las reglas (previa confirmación explícita del usuario):
   ```powershell
   firebase deploy --only firestore:rules
   ```

## T4 — Build final de `ronda-mail-studio` y documentación
1. Ejecuta `npm run build --prefix ronda-mail-studio` y confirma `exit code 0`.
2. Ejecuta `node scripts/check-repo-hygiene.cjs` (y `npx tsc --noEmit` en la raíz si hubo cambios en `src/`).
3. Actualiza `docs/RONDA_MAIL_STUDIO.md` reflejando:
   - Login Firebase Auth + RBAC (`superadmin`, `admin`, `sales`).
   - Módulo **Recibidos** (`inbox_emails` + Cloudflare Email Routing).
   - Selector múltiple / eliminación masiva en **Enviados** y **Recibidos**.
   - Modales unificados (`ModalShell.jsx` y `ConfirmModal.jsx`).
4. Ejecuta `graphify update .`.

## T5 — Checklist manual final para reportar al usuario
Entrega tabla compacta de estado (✅/⚠️/🔴) con:
- Resultado de `node test/test-mailer-security.cjs`.
- Estado DNS de `ronda.uno` en `1.1.1.1` y Resend.
- Resultado de `wrangler deploy` (Version ID) y secretos presentes (solo nombres, nunca valores).
- Estado de `firebase deploy --only firestore:rules`.
- Estado de `npm run build --prefix ronda-mail-studio`.
- Recordatorio manual si falta: activar **Cloudflare → `ronda.uno` → Email → Email Routing** apuntando `@ronda.uno` al Worker **`ronda-mailer`**, y publicar `ronda-mail-studio/dist/` en Cloudflare Pages (o integrarlo en SuperAdmin).
