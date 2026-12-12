#!/usr/bin/env node
/**
 * scripts/dev-emulator-seed.cjs
 * Arranque unificado: inicia Firebase Emulators (Auth :9099, Firestore :8081, Hosting :5002)
 * si no responden, espera a que estén listos y ejecuta el script de seed pasado como argv[2].
 * Requiere CommonJS -> extensión .cjs (package.json tiene "type": "module").
 * Mejora: para emuladores previos, espera lista completa y añade retry.
 */
'use strict';

const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const PORTS = [
  { name: 'Auth', host: '127.0.0.1', port: 9099 },
  { name: 'Firestore', host: '127.0.0.1', port: 8081 },
  { name: 'Hosting', host: '127.0.0.1', port: 5002 },
];

const customSeedArg = process.argv[2];

function checkPort(host, port, timeout = 1000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeout);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
    socket.connect(port, host);
  });
}

async function waitForEmulators(timeoutMs = 50000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const checks = await Promise.all(PORTS.map((p) => checkPort(p.host, p.port, 500)));
    if (checks.every(Boolean)) {
      // PequeñaDelay extra para que el emulador termine de inicializar sus APIs
      await new Promise((r) => setTimeout(r, 2000));
      return true;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        FIRESTORE_EMULATOR_HOST: '127.0.0.1:8081',
        FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
        GCLOUD_PROJECT: process.env.GCLOUD_PROJECT || 'ronda-uno',
      },
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} terminó con código ${code}`));
    });
  });
}

// Nueva función: detener emuladores existentes
async function stopExistingEmulators() {
  console.log('🛑 Deteniendo emuladores Firebase previos...');
  try {
    const { execSync } = require('child_process');
    if (process.platform === 'win32') {
      execSync('powershell -Command "Get-NetTCPConnection -LocalPort 9099,8081,5002 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"', { stdio: 'ignore' });
    } else {
      execSync('lsof -ti:9099,8081,5002 | xargs kill -9 2>/dev/null || true', { stdio: 'ignore' });
    }
    // Esperar un momento para que los puertos se liberen
    await new Promise((r) => setTimeout(r, 3000));
    console.log('✅ Emuladores previos detenidos.');
  } catch (err) {
    console.warn('Aviso al detener emuladores anteriores:', err.message);
  }
}

(async () => {
  console.log('🚀 Iniciando Firebase Emulators (Auth :9099, Firestore :8081, Hosting :5002)...');

  // 1. Detener emuladores existentes para evitar conflictos
  await stopExistingEmulators();

  let emulatorProc = null;

  if (!await waitForEmulators(1000)) {
    emulatorProc = spawn('npx', ['firebase', 'emulators:start', '--only', 'auth,firestore,hosting'], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    const cleanup = () => {
      if (emulatorProc && !emulatorProc.killed) emulatorProc.kill('SIGINT');
      process.exit(0);
    };
    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);

    const ready = await waitForEmulators(50000);
    if (!ready) {
      console.error('❌ Tiempo de espera agotado esperando los puertos del emulador.');
      cleanup();
    }
  } else {
    console.log('✅ Emuladores ya estaban corriendo.');
  }

  try {
    if (customSeedArg) {
      console.log(`🔧 Ejecutando script de seed: ${customSeedArg}`);
      // Usar exec directo en lugar de runCommand con path.resolve
      // para evitar errores MODULE_NOT_FOUND con paths que tienen espacios
      const { exec } = require('node:child_process');
      exec(`node "${customSeedArg}"`, { cwd: process.cwd() }, (error, stdout, stderr) => {
        if (error) {
          console.error('❌ Error en script de seed:', error.message);
          if (emulatorProc) emulatorProc.kill('SIGINT');
          process.exit(1);
        }
        if (stderr) console.error('stderr:', stderr);
        console.log('✅ Script de seed completado');
      });
      // Continuar para mostrar el mensaje de entorno listo
    } else {
      console.log('ℹ️ No se pasó script de seed; emuladores listos.');
    }
    console.log('\n✨ Entorno listo en: http://127.0.0.1:5002/app?emulator=true');
  } catch (err) {
    console.error('❌ Falló el seed:', err.message);
    if (emulatorProc) emulatorProc.kill('SIGINT');
    process.exit(1);
  }
})();