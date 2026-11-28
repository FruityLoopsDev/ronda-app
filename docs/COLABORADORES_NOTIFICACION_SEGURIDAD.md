# NOTIFICACIÓN DE SEGURIDAD A COLABORADORES — RONDA APP

> **Fecha:** 28/11/2026  
> **Remitente:** DevSecOps (Cline)  
> **Repositorio:** `FruityLoopsDev/ronda-app`  
> **Rama afectada:** `feat/firebase-ronda-staging-2026` (y todas las ramas derivadas)

## 1. RESUMEN

Se han identificado secretos y datos personales expuestos en el historial Git del repositorio RONDA. Es necesario realizar un saneamiento del historial y rotación de credenciales. **Todos los colaboradores deben re-clonar el repositorio tras el saneamiento.**

## 2. QUÉ FUE EXPUESTO

| Categoría | Detalle | Archivos afectados |
|-----------|---------|-------------------|
| Credenciales SuperAdmin | Email y UID hardcodeados en código cliente | `src/auth.ts`, `src/portal-auth.ts` |
| API Keys | Wompi, Pinata, wallet privada (placeholders en `.env.template`) | `.env.template` (tracked) |
| Identificador Firebase | Project ID `ronda-uno` | `.firebaserc`, `firebase.json` |
| Documentos PII/Financieros | Contratos, pagarés, planes de marketing | `ronda-files/` (tracked a pesar de `.gitignore`) |
| Teléfono personal | Número Nequi real | `.env`, `.env.template` |

## 3. ACCIONES REQUERIDAS POR COLABORADOR

| # | Acción | Comando | Urgencia |
|---|--------|---------|----------|
| 1 | Descartar cualquier clone local existente | `rm -rf <ronda-app-local>` | Inmediata |
| 2 | No hacer `git pull` en clones existentes | — | Inmediata |
| 3 | Re-clonar el repositorio tras el saneamiento | `git clone https://github.com/FruityLoopsDev/ronda-app.git` | Tras saneamiento |
| 4 | Crear rama nueva desde `origin/feat/firebase-ronda-staging-2026` | `git checkout -b <tu-rama> origin/feat/firebase-ronda-staging-2026` | Tras saneamiento |
| 5 | Revisar y rotar cualquier secreto local que haya copiado | `.env`, claves locales | Inmediata |

## 4. IMPACTO EN RAMAS ABIERTAS

- Cualquier rama PR o feature basada en commits pre-saneamiento tendrá conflictos tras el reescribe del historial.
- Se recomienda fusionar o cerrar ramas abiertas antes del saneamiento.
- Los 3 stashes locales existentes contienen cambios pre-saneamiento y deben ser revisados antes de aplicarse.

## 5. CRONOGRAMA PROPUESTO

| Fase | Acción | Responsable | Fecha estimada |
|------|--------|-------------|----------------|
| 1 | Backup completo del repositorio | DevSecOps | Inmediato |
| 2 | Rotación de credenciales (Wompi, Pinata, wallet) | Equipo de operaciones | 24-48h |
| 3 | Saneamiento de historial Git | DevSecOps | Tras rotación |
| 4 | Force push a rama remota | DevSecOps | Tras saneamiento |
| 5 | Notificación y re-clonado por colaboradores | Todos | Tras force push |

## 6. CONTACTO

Para dudas sobre este procedimiento, contactar al responsable de DevSecOps antes de ejecutar cualquier acción en el repositorio.

---

**No imprimir este documento en canales públicos. Contiene referencias a archivos sensibles del repositorio.**
