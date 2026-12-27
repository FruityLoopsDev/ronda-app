# TASK HANDOFF: Arranque Unificado Emuladores + Seed Ronda App

**Agente:** Cline → Antigravity o siguiente agente disponible  
**Contexto:** `npm run dev:emu` falla con `'Correo o contraseña incorrectos'`  
**Fecha:** 2026-12-11  
**Versión:** v2.3.1-prod

## ESTADO ACTUAL

### Archivos creados/Modificados
- `scripts/dev-emulator-seed.cjs` ⬜ **NUEVO** - Arranque unificado emuladores + seed
- `scripts/seed-buyer-journey.cjs` ⬜ **NUEVO** - Seed idempotente con limpieza de auth
- `scripts/dev-emulator-seed.cjs.js` ⚠️ **DEPRECADO** - Sobrescrito con aviso
- `scripts/seed-buyer-journey.cjs.js` ⚠️ **DEPRECADO** - Sobrescrito con aviso
- `package.json` ✅ - Ya tiene `"dev:emu": "node scripts/dev-emulator-seed.cjs scripts/seed-buyer-journey.cjs"` (línea 18)

### Problema Resuelto (Parcial)
- `cleanAuthUsers()` en `seed-buyer-journey.cjs` ahora limpia usuarios Auth previos
- Esto previene el error `"Correo o contraseña incorrectos"` causado por usuarios fantasma en el emulador

### Pendiente Por Ejecutar (Requiere Entorno Firebase Emulators)
1. Firebase Emulator Suite instalado: `npm install -g firebase-tools`
2. Java OpenJDK 21 disponible en el sistema
3. Ejecutar: `npm run dev:emu`
4. Verificar en: `http://127.0.0.1:5002/app?emulator=true`

## PROBLEMA ORIGINAL
Error: `Cannot find module 'C:\Users\Cesar'`  
Causa: `path.resolve(process.cwd(), customSeedArg)` en `dev-emulator-seed.cjs` falla con paths que tienen espacios  
Solución: Reemplazado por `exec('node "${customSeedArg}"', { cwd: process.cwd() }, ...)`

## PROBLEMA DE CREDENCIALES
Error: `"Correo o contraseña incorrectos"` al intentar iniciar sesión  
Causa: Usuarios Auth fantasma del emulador por corridas previas  
Solución: `cleanAuthUsers(emailsToSeed)` al inicio de `seed()` - **ya implementado**

## SIGUIENTE AGENTE: PASOS A SEGUIR

### Paso 1: Verificar que los scripts tengan sintaxis correcta
```powershell
node -c scripts/dev-emulator-seed.cjs
node -c scripts/seed-buyer-journey.cjs
```

### Paso 2: Iniciar emuladores Firebase
```powershell
firebase emulators:start --only firestore,auth,hosting
```
*O usar `npm run dev:emu` que lo hace automáticamente*

### Paso 3: Ejecutar seed limpio
```powershell
node scripts/seed-buyer-journey.cjs
```
*Esto creará los 5 usuarios + venue + eventos*

### Paso 4: Verificar en el navegador
```
http://127.0.0.1:5002/app?emulator=true
```
- Probar login con `cliente@ronda.com / Ronda2026*`
- Probar login con `anfitrion@ronda.uno / Ronda2026*`
- Probar login con `sales@ronda.uno / Ronda2026*`
- Probar login con `network@ronda.uno / Ronda2026*`
- Probar login con `cesar@ronda.uno / Ronda2026*`

### Paso 5: Validaciones finales
```powershell
npx tsc --noEmit
npm run check:html
```

## RESUMEN EJECUTIVO
El archivo `npm run dev:emu` está definido y listo. Los scripts `.cjs` ya no tienen el error de `path.resolve` y incluyen `cleanAuthUsers()` para prevenir errores de credenciales. **Falta ejecutar en un entorno con Firebase Emulator Suite corriendo.**

## ARCHIVOS MODIFICADOS HOY
1. `scripts/dev-emulator-seed.cjs` - Arranque unificado, fix path.resolve
2. `scripts/seed-buyer-journey.cjs` - Seed con cleanAuthUsers()
3. `docs/HISTORIAL_INTERACCIONES.md` - Registro de decisión
4. `scripts/dev-emulator-seed.cjs.js` - Deprecado
5. `scripts/seed-buyer-journey.cjs.js` - Deprecado