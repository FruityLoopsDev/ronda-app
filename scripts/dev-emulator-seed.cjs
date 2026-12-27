#!/usr/bin/env node
/**
 * scripts/dev-emulator-seed.cjs
 * Arranque unificado del entorno local completo de RONDA:
 * - Firebase Emulators (Auth :9099, Firestore :8081, Hosting :5001, Functions :5002, UI :4000)
 * - RONDA Mail Studio (Vite :5175)
 * - Seed idempotente (argv[2] o scripts/seed-buyer-journey.cjs por defecto)
 *
 * Requiere CommonJS -> extensión .cjs (package.json tiene "type": "module").
 */
'use strict';

const { spawn, execSync } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const EMULATOR_PORTS = [
  { name: 'Auth', host: '127.0.0.1', port: 9099 },
  { name: 'Firestore', host: '127.0.0.1', port: 8081 },
  { name: 'Hosting', host: '127.0.0.1', port: 5001 },
  { name: 'Functions', host: '127.0.0.1', port: 5002 },
];

const MAIL_STUDIO_PORT = { name: 'Mail Studio', host: '127.0.0.1', port: 5175 };
const ALL_MANAGED_PORTS = [9099, 8081, 5001, 5002, 4000, 5175];

const customSeedArg = process.argv[2] || 'scripts/seed-buyer-journey.cjs';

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

async function waitForPorts(ports, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const checks = await Promise.all(ports.map((p) => checkPort(p.host, p.port, 500)));
    if (checks.every(Boolean)) {
      await new Promise((r) => setTimeout(r, 1500));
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

async function stopExistingServices() {
  console.log('🛑 Deteniendo emuladores y Mail Studio previos (puertos 9099, 8081, 5001, 5002, 4000, 5175)...');
  try {
    const portList = ALL_MANAGED_PORTS.join(',');
    if (process.platform === 'win32') {
      execSync(
        `powershell -Command "Get-NetTCPConnection -LocalPort ${portList} -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"`,
        { stdio: 'ignore' }
      );
    } else {
      execSync(`lsof -ti:${portList} | xargs kill -9 2>/dev/null || true`, { stdio: 'ignore' });
    }
    await new Promise((r) => setTimeout(r, 2000));
    console.log('✅ Puertos liberados.');
  } catch (err) {
    console.warn('Aviso al detener procesos previos:', err.message);
  }
}

(async () => {
  console.log('🚀 Levantando entorno completo RONDA:');
  console.log('   • Firebase Emulators: Auth :9099 | Firestore :8081 | Hosting :5001 | Functions :5002 | UI :4000');
  console.log('   • Gestor de Correos : RONDA Mail Studio :5175');

  await stopExistingServices();

  const children = [];
  const cleanup = (exitCode = 0) => {
    for (const child of children) {
      if (child && !child.killed) {
        try {
          child.kill('SIGINT');
        } catch {
          // ignore
        }
      }
    }
    process.exit(exitCode);
  };

  process.on('SIGINT', () => cleanup(0));
  process.on('SIGTERM', () => cleanup(0));

  // 1. Iniciar todos los emuladores de Firebase (auth, firestore, hosting, functions)
  const emulatorProc = spawn(
    'npx',
    ['firebase', 'emulators:start', '--only', 'auth,firestore,hosting,functions'],
    {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    }
  );
  children.push(emulatorProc);

  // 2. Iniciar RONDA Mail Studio (Vite en :5175)
  const mailProc = spawn('npm', ['--prefix', 'ronda-mail-studio', 'run', 'dev'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      VITE_USE_FIREBASE_EMULATOR: 'true',
    },
  });
  children.push(mailProc);

  const emulatorsReady = await waitForPorts(EMULATOR_PORTS, 75000);
  if (!emulatorsReady) {
    const statuses = await Promise.all(
      EMULATOR_PORTS.map(async (p) => `${p.name}:${p.port}=${(await checkPort(p.host, p.port, 500)) ? 'ON' : 'OFF'}`)
    );
    console.error(`❌ Tiempo de espera agotado esperando emuladores (${statuses.join(', ')}).`);
    cleanup(1);
  }

  const mailReady = await waitForPorts([MAIL_STUDIO_PORT], 30000);
  if (!mailReady) {
    console.warn('⚠️ RONDA Mail Studio (:5175) no respondió a tiempo; continuando con el seed.');
  }

  try {
    console.log(`\n🔧 Ejecutando seed: ${customSeedArg}`);
    const seedPath = path.isAbsolute(customSeedArg)
      ? customSeedArg
      : path.join(process.cwd(), customSeedArg);
    const nodeArg = process.platform === 'win32' ? `"${seedPath}"` : seedPath;
    await runCommand('node', [nodeArg]);
  } catch (err) {
    console.error('❌ Falló el seed:', err.message);
    cleanup(1);
  }

  console.log('\n=================================================================');
  console.log('✨ ENTORNO LOCAL COMPLETO LISTO');
  console.log('=================================================================');
  console.log('  • Web App (Cliente)   : http://127.0.0.1:5001/app?emulator=true');
  console.log('  • Admin / Anfitrión   : http://127.0.0.1:5001/admin?emulator=true');
  console.log('  • SuperAdmin          : http://127.0.0.1:5001/superadmin?emulator=true');
  console.log('  • CRM / Sales         : http://127.0.0.1:5001/crm?emulator=true');
  console.log('  • Network / B2B       : http://127.0.0.1:5001/network?emulator=true');
  console.log('  • RONDA Mail Studio   : http://127.0.0.1:5175/?emulator=true');
  console.log('  • Firebase UI         : http://127.0.0.1:4000');
  console.log('  • Functions Emulator  : http://127.0.0.1:5002');
  console.log('-----------------------------------------------------------------');
  console.log('  🔑 Password común     : Ronda2026*');
  console.log('  • cliente@ronda.com         → Noche completada + Día Después (sobre sellado, 2 matches)');
  console.log('  • valeria.match@ronda.com   → Día Después abierto (chat activo 48h + 2ª cita)');
  console.log('  • anfitrion@ronda.uno       → Admin / Anfitrión (Caronte)');
  console.log('  • cesar@ronda.uno           → SuperAdmin');
  console.log('  • sales@ronda.uno           → CRM / Sales');
  console.log('  • network@ronda.uno         → Network / B2B');
  console.log('=================================================================\n');
})();
