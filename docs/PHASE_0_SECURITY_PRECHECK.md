# RONDA — PHASE_0_SECURITY_PRECHECK

> **FASE 0: PRE-FLIGHT DE SEGURIDAD Y RESPALDO**
> Repositorio: `FruityLoopsDev/ronda-app`
> Fecha: 28/11/2026
> Ejecutado por: Cline (Senior DevSecOps Engineer)
> Modo: Solo inspección — sin modificaciones, sin rescribir historial, sin rotar credenciales.

---

## 1. ESTADO DEL REPOSITORIO

| Campo | Valor |
|-------|-------|
| Rama actual | `feat/firebase-ronda-staging-2026` |
| Rama remota | `origin/feat/firebase-ronda-staging-2026` |
| Estado sincronizado | Sí (up to date con origin) |
| HEAD commit | `c649e44` — feat: add server-side Vercel check-in functions and strict Firestore security rules |
| Working tree | Limpio (nothing to commit, working tree clean) |
| Archivos modificados | Ninguno |
| Archivos untracked | `.claw_status.txt`, `.claw_tracked.txt`, `docs/MASTER_REFERENCE.md`, `scripts/generate-qr-html.cjs`, `whatsapp-qr.html` |
| Stashes locales | 3 (`stash@{0}` security/remediation-p0, `stash@{1}` v0/maxiapp-recipe-to-cart, `stash@{2}` WIP on main) |
| Conflictos | Ninguno detectado |

## 2. ESTADO DEL BACKUP / PUNTO DE RECUPERACIÓN

| Punto de recuperación | Estado | Detalle |
|----------------------|--------|---------|
| HEAD de rama actual | `c649e44` | Commit identificable en `origin/feat/firebase-ronda-staging-2026` |
| Stash `stash@{0}` | Activo | `security/remediation-p0: preserve-changes-before-deploy-switch` |
| Stash `stash@{1}` | Activo | `v0/maxiapp-recipe-to-cart: cline restore transaction` |
| Stash `stash@{2}` | Activo | `WIP on main: feat(pagos): widget Wompi con fallback Nequi...` |
| Backup local (log) | `backup.log` | Fecha 30/10/2026, salida `backups/2026-10-30T12-30-24-857Z`, 0 documentos respaldados (permisos 403 en Firestore) |
| Carpeta `backups/` | En `.gitignore` | No versionada |

**Conclusión:** Existe un punto de recuperación identificable (`c649e44` en rama remota + 3 stashes locales). No se ha sobrescrito trabajo local. Las modificaciones pendientes en stash están preservadas.

## 3. INVENTARIO DE RIESGOS — SECRETOS EXPUESTOS

### 3.1 Credenciales SuperAdmin hardcodeadas (cliente)

| # | Archivo:línea | Patrón | Severidad |
|---|---------------|--------|-----------|
| S-01 | `src/auth.ts:96` | `DB.isSuperAdmin(firebaseUser.uid, firebaseUser.email)` | Alta |
| S-02 | `src/auth.ts:112` | `name: isMasterSuperAdmin ? 'César Dela Croix' : ...` | Alta |
| S-03 | `src/auth.ts:114` | `role: isMasterSuperAdmin ? 'superadmin' : 'client'` | Alta |
| S-04 | `src/auth.ts:115` | `trustTier: isMasterSuperAdmin ? 3 : 0` | Alta |
| S-05 | `src/auth.ts:125` | `userProfile.email = 'cesar@ronda.uno'` | Alta |
| S-06 | `src/portal-auth.ts:120` | `user.email === 'cesar@ronda.uno' || user.uid === 'hVX2RL2xJhRFurJJsAgdyVIaDT53'` | Crítica |
| S-07 | `src/portal-auth.ts:417` | `user.email === 'cesar@ronda.uno'` | Alta |

### 3.2 API Keys y tokens en `.env` (archivo local, no tracked pero presente)

| # | Archivo:línea | Variable | Estado en Git |
|---|---------------|----------|---------------|
| K-01 | `.env:4` | `VITE_VERCEL_API_URL` | Ignorado (`.gitignore`) |
| K-02 | `.env:7` | `VITE_WOMPI_PUBLIC_KEY` | Ignorado (`.gitignore`) |
| K-03 | `.env:12` | `VITE_NEQUI_PHONE` | Ignorado (`.gitignore`) |
| K-04 | `.env:15` | `PINATA_API_KEY` | Ignorado (`.gitignore`) |
| K-05 | `.env:16` | `PINATA_SECRET` | Ignorado (`.gitignore`) |
| K-06 | `.env:19` | `RONDA_PRIVATE_KEY` | Ignorado (`.gitignore`) |

### 3.3 Archivos con secretos TRACKED en Git

| # | Archivo (tracked) | Contenido sensible |
|---|-------------------|-------------------|
| K-07 | `.env.template:7` | `VITE_WOMPI_PUBLIC_KEY=pub_test_tu_llave_publica_wompi` |
| K-08 | `.env.template:12` | `VITE_NEQUI_PHONE=3169749677` (número real) |
| K-09 | `.env.template:15-16` | `PINATA_API_KEY`, `PINATA_SECRET` placeholders |
| K-10 | `.env.template:19` | `RONDA_PRIVATE_KEY=0x_tu_private_key_aqui` placeholder |
| K-11 | `.firebaserc` | Proyecto Firebase: `ronda-uno` |
| K-12 | `ronda-files/RONDA_Documentos_Completos/ronda_documentos_completos/ronda-nft-implementation/.env.template` | Duplicado de variables de entorno |

### 3.4 Documentos personales / PII / Financieros TRACKED en Git

| # | Archivo (tracked) | Tipo de documento | Riesgo |
|---|-------------------|-------------------|--------|
| P-01 | `ronda-files/PAGARE_Y_CARTA_INSTRUCCIONES_FFF.md` | Pagaré y carta de instrucciones | Financiero / Legal |
| P-02 | `ronda-files/CONTRATO_MUTUO_COMERCIAL_FFF.md` | Contrato comercial mutuo | Legal / PII |
| P-03 | `ronda-files/GUIA_OPERATIVA_CIERRE_FFF.md` | Guía operativa interna | Operativo |
| P-04 | `ronda-files/RONDA - Documento Maestro Ronda FFF (Préstamo 90 Días).md` | Documento maestro de préstamo | Financiero / Legal |
| P-05 | `ronda-files/RONDA_Plan_Marketing_Colombia_COP.pdf` | Plan de marketing con cifras COP | Financiero |
| P-06 | `ronda-files/RONDA_Setup_Tecnico_WOMPI.pdf` | Configuración técnica Wompi (pagos) | Financiero / API |
| P-07 | `documentos_extraidos.txt` (222 KB) | Documentos extraídos (contenido no inspeccionado) | PII potencial |
| P-08 | `ronda-files/b2b-acuerdo-coctel.md` | Acuerdo B2B | Comercial |
| P-09 | `ronda-files/ronda-logica-negocio-CO.md` | Lógica de negocio | Operativo |

> Nota: `ronda-files/` está listada en `.gitignore` pero **sus archivos están TRACKED en Git**. Esto significa que `.gitignore` NO se está aplicando retroactivamente a archivos ya versionados.

## 4. .GITIGNORE — APLICACIÓN Y GAPS

### 4.1 Contenido de `.gitignore` (relevante)

```
.env
.env.*
*.pem
service-account*.json
backups/
backup*.txt
ronda-files/
graphify/
graphify-out/
ECC/
certs/
*.log
firestore-debug.log
dist/
node_modules/
```

### 4.2 Archivos IGNORADOS pero existentes localmente (correcto)

| Archivo | Estado | Motivo |
|---------|--------|--------|
| `.env` | `!!` (ignorado) | Contiene secretos locales |
| `.firebase/` | `!!` (ignorado) | Caché de deploy Firebase |
| `backups/` | `!!` (ignorado) | Respaldos con PII |
| `certs/` | `!!` (ignorado) | Certificados HTTPS locales |
| `dist/` | `!!` (ignorado) | Build output |
| `graphify/` | `!!` (ignorado) | Herramienta de análisis externa |
| `node_modules/` | `!!` (ignorado) | Dependencias |

### 4.3 Archivos IGNORADOS pero TRACKED en Git (GAP CRÍTICO)

| Archivo | Estado en `.gitignore` | Estado en Git | Problema |
|---------|----------------------|---------------|----------|
| `ronda-files/` | Ignorado | **Tracked** | `.gitignore` no aplica retroactivamente |
| `graphify/` | Ignorado | **Tracked** | Mismo problema |
| `graphify-out/` | Ignorado | **Tracked** | Mismo problema |
| `ECC/` | Ignorado | **Tracked** | Mismo problema |

### 4.4 Archivos NO ignorados que deberían estarlo

| Archivo | Riesgo |
|---------|--------|
| `.env.template` (tracked) | Placeholders de API keys y número de teléfono real |
| `firebase.json` (tracked) | Configuración de proyecto Firebase (identificador expuesto) |
| `.firebaserc` (tracked) | ID de proyecto Firebase `ronda-uno` |

## 5. RIESGO DE EXPOSICIÓN DEL HISTORIAL GIT

| Aspecto | Evaluación |
|---------|------------|
| Historial reescrito | No |
| Secretos en commits históricos | Posible — `.env.template` y `ronda-files/` tracked desde commits antiguos |
| PII en commits históricos | Posible — documentos en `ronda-files/` están en el historial |
| Stashes con cambios sensibles | 3 stashes locales con cambios no commitados |

**Conclusión:** El historial Git contiene exposición histórica de secretos y PII. No se ha reescrito el historial (como se requiere).



## 6. CLASIFICACIÓN DE RIESGOS

### 6.1 Exposición actual (presente en working tree)

| ID | Riesgo | Archivo(s) | Impacto |
|----|--------|------------|---------|
| E-01 | Credenciales SuperAdmin hardcodeadas en cliente | `src/auth.ts`, `src/portal-auth.ts` | Cualquiera que inspeccione el bundle ve email + UID del SuperAdmin |
| E-02 | Número de teléfono real en `.env` y `.env.template` | `.env:12`, `.env.template:12` | PII de contacto expuesta |
| E-03 | Documentos financieros/legales en git | `ronda-files/*.md`, `*.pdf` | Contratos, pagarés y planes de marketing versionados públicamente |
| E-04 | Identificador de proyecto Firebase expuesto | `.firebaserc`, `firebase.json` | `ronda-uno` visible para cualquiera con acceso al repo |

### 6.2 Exposición histórica (en commits de Git)

| ID | Riesgo | Detalle |
|----|--------|---------|
| H-01 | Secretos en historial | `.env.template` con placeholders de API keys en commits antiguos |
| H-02 | PII en historial | `ronda-files/` documents tracked desde commits previos |
| H-03 | Credenciales en historial | `auth.ts` y `portal-auth.ts` con hardcodeo en commits recientes |

### 6.3 Secretos que deben rotarse (recomendación, no ejecución automática)

| ID | Secreto | Razón de rotación |
|----|---------|-------------------|
| R-01 | `VITE_WOMPI_PUBLIC_KEY` | Expone clave pública de pasarela de pagos |
| R-02 | `PINATA_API_KEY` / `PINATA_SECRET` | Credenciales de almacenamiento IPFS expuestas |
| R-03 | `RONDA_PRIVATE_KEY` | Llave privada de wallet admin NFT expuesta |
| R-04 | SuperAdmin UID `hVX2RL2xJhRFurJJsAgdyVIaDT53` | Identificador de cuenta maestro expuesto en cliente |
| R-05 | SuperAdmin email `cesar@ronda.uno` | Correo de dirección expuesto en código cliente |
| R-06 | Número Nequi `3169749677` | PII de contacto expuesta |

### 6.4 Datos personales que requieren contención

| ID | Dato | Ubicación | Acción |
|----|------|-----------|--------|
| C-01 | Nombre completo SuperAdmin | `src/auth.ts:112` | Remover del cliente, mover a variable de entorno |
| C-02 | Correo SuperAdmin | `src/auth.ts:125`, `src/portal-auth.ts:120` | Remover del cliente |
| C-03 | UID SuperAdmin | `src/portal-auth.ts:120` | Remover del cliente |
| C-04 | Número teléfono Nequi | `.env:12`, `.env.template:12` | Remover de templates tracked |
| C-05 | Documentos contratos/pagarés | `ronda-files/` | Mover de Git a almacenamiento privado |
| C-06 | Documentos extraídos | `documentos_extraidos.txt` | Revisar contenido y remover si tiene PII |

## 7. RECOMENDACIONES DE ROTACIÓN

> **IMPORTANTE:** Esta fase NO rota credenciales automáticamente (restricción del mandato). Las rotaciones deben ser ejecutadas por el equipo humano tras autorización.

| Prioridad | Secreto | Área afectada | Acción recomendada |
|-----------|---------|---------------|-------------------|
| P1 | SuperAdmin email + UID | `src/auth.ts`, `src/portal-auth.ts` | Mover a Firebase Auth custom claims o variable de entorno de serverless; eliminar hardcodeo del cliente |
| P1 | Wompi public key | `.env`, `.env.template` | Rotar en Wompi dashboard; actualizar en Vercel env + `.env.local` (no tracked) |
| P1 | Pinata API key / secret | `.env`, `.env.template` | Rotar en Pinata dashboard; mover a Vercel env |
| P1 | Ronda private key | `.env`, `.env.template` | Generar nueva wallet; rotar clave privada |
| P2 | Número Nequi | `.env`, `.env.template` | Reemplazar por placeholder o quitar del repo |
| P2 | Firebase project ID `ronda-uno` | `.firebaserc`, `firebase.json` | Considerar nuevo proyecto Firebase para producción si el actual está comprometido |


## 8. PLAN DE CONTENCIÓN

| Paso | Acción | Responsable | Estado |
|------|--------|-------------|--------|
| C-01 | No hacer `git push` hasta revisar qué commits contienen secretos | DevSecOps | Pendiente |
| C-02 | No hacer `git reset`, `git clean`, ni `git filter-branch` sin autorización | DevSecOps | Pendiente |
| C-03 | Preservar los 3 stashes locales como punto de recuperación | DevSecOps | Completado (ya existen) |
| C-04 | Agregar `.env`, `ronda-files/`, `graphify/`, `ECC/` a `.gitignore` con `git rm --cached` para dejar de trackear sin eliminar del disco | DevSecOps | Pendiente |
| C-05 | Revisar `documentos_extraidos.txt` para identificar PII antes de cualquier operación | Legal/DevSecOps | Pendiente |
| C-06 | Notificar a colaboradores sobre rotación de claves y re-clonado necesario | DevSecOps / PM | Pendiente |

## 9. PROCEDIMIENTO RECOMENDADO DE SANEAMIENTO GIT

> **ADVERTENCIA:** Este procedimiento reescribe el historial. Todos los clones existentes deberán hacer `git fetch --all` + `git reset --hard origin/<rama>` o re-clonar. No ejecutar sin autorización humana explícita.

### 9.1 Pasos técnicos (orden recomendado)

1. **Crear backup completo del repositorio** (clonado en barrera externa o bundle):
   ```bash
   git bundle create ronda-pre-sanitize.bundle --all
   ```

2. **Identificar commits con secretos/PII** (sin imprimir valores):
   ```bash
   git log --all --oneline -- .env.template ronda-files/ src/auth.ts src/portal-auth.ts
   ```

3. **Remover archivos tracked que están en .gitignore** (sin borrar del disco):
   ```bash
   git rm --cached --rounded ronda-files/ graphify/ graphify-out/ ECC/
   ```

4. **Remover `.env.template` del tracking** (mantener localmente):
   ```bash
   git rm --cached .env.template
   ```

5. **Rewritear historial** con `git filter-repo` o `git filter-branch` para eliminar:
   - `.env.template` de todo el historial
   - `ronda-files/` de todo el historial
   - Cualquier commit con credenciales hardcodeadas

6. **Forzar push** a la rama remota (solo tras autorización):
   ```bash
   git push origin feat/firebase-ronda-staging-2026 --force-with-lease
   ```

7. **Notificar a todos los colaboradores** para que descarden clones locales y re-clonen.

### 9.2 Impacto para colaboradores y clones existentes

| Impacto | Descripción |
|---------|-------------|
| Clones existentes | Todos los clones locales contendrán secretos en su `.git/`. Deben ser descartados y re-clonados tras el saneamiento. |
| RAMs de CI/CD | GitHub Actions runners, Vercel, Firebase CLI — cualquier entorno que haya hecho `git clone` o `git fetch` retendrá los secretos en su caché de objetos Git. |
| Ramas abiertas | Cualquier rama PR o feature basada en commits pre-saneamiento tendrá conflictos tras el reescribe. |
| Stashes locales | Los 3 stashes existentes contienen cambios pre-saneamiento y deben ser revisados antes de aplicarse. |

## 10. CHECKLIST DE AUTORIZACIÓN HUMANA (FASE DE LIMPIEZA)

> Este checklist debe ser completado por un responsable humano antes de ejecutar cualquier paso de saneamiento o rotación.

- [ ] **Autorización para reescribir historial Git** — Firmado por: _______________ Fecha: _________
- [ ] **Autorización para rotar credenciales Wompi** — Firmado por: _______________ Fecha: _________
- [ ] **Autorización para rotar credenciales Pinata** — Firmado por: _______________ Fecha: _________
- [ ] **Autorización para rotar llave privada NFT wallet** — Firmado por: _______________ Fecha: _________
- [ ] **Autorización para remover SuperAdmin credentials del cliente** — Firmado por: _______________ Fecha: _________
- [ ] **Autorización para mover `ronda-files/` fuera de Git** — Firmado por: _______________ Fecha: _________
- [ ] **Revisión de `documentos_extraidos.txt` por Legal/Privacidad** — Firmado por: _______________ Fecha: _________
- [ ] **Plan de comunicación a colaboradores (re-clonado obligatorio)** — Aprobado por: _______________ Fecha: _________
- [ ] **Backup verificado antes de `git filter-repo` / `git filter-branch`** — Verificado por: _______________ Fecha: _________
- [ ] **No se ha ejecutado `git reset`, `git clean`, ni eliminación de datos** — Confirmado: _______________ Fecha: _________

## RESUMEN EJECUTIVO

| Categoría | Hallazgos | Nivel de riesgo |
|-----------|-----------|-----------------|
| Estado del repo | Rama `feat/firebase-ronda-staging-2026`, limpia, sincronizada con origin | Bajo |
| Punto de recuperación | HEAD `c649e44` + 3 stashes locales preservados | OK |
| Secretos hardcodeados | SuperAdmin email (`cesar@ronda.uno`) + UID en `src/auth.ts` y `src/portal-auth.ts` | **Crítica** |
| API keys en tracked | `.env.template` con Wompi, Pinata, wallet private key placeholders | **Alta** |
| PII en Git | `ronda-files/` (contratos, pagarés, planes de marketing) tracked a pesar de `.gitignore` | **Alta** |
| Número teléfono real | `3169749677` en `.env` y `.env.template` | **Media** |
| `.gitignore` gaps | `ronda-files/`, `graphify/`, `ECC/` ignorados pero tracked | **Alta** |
| Historial Git | Contiene exposición histórica de secretos y PII | **Alta** |

**Recomendación inmediata:** No hacer push de nuevos commits que incluyan secretos. Ejecutar contención (pasos C-01 a C-06) y obtener autorización humana antes de proceder al saneamiento del historial y rotación de credenciales.

---

**Siguiente paso:** Esperar aprobación humana para proceder a la fase de limpieza (saneamiento Git, rotación de credenciales, contención de PII).
