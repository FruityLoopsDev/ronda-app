#!/usr/bin/env node
'use strict';

/**
 * seed-emulator-users.cjs
 * Re-crea las credenciales de prueba en el Firebase Local Emulator Suite
 * (Auth puerto 9099 + Firestore puerto 8081).
 *
 * Uso:
 *   npm run emulator:seed
 *   node scripts/seed-emulator-users.cjs
 */

const PROJECT = 'ronda-uno';
const AUTH_URL = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const FIRESTORE_URL = `http://127.0.0.1:8081/v1/projects/${PROJECT}/databases/(default)/documents/users`;
const HEADERS = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer owner',
};

const DEFAULT_PASSWORD = process.env.RONDA_EMULATOR_PASSWORD || 'Ronda2026*';

const TEST_USERS = [
  { email: 'superadmin@ronda.uno', password: DEFAULT_PASSWORD, name: 'SuperAdmin Local', role: 'superadmin' },
  { email: 'admin@ronda.uno', password: DEFAULT_PASSWORD, name: 'Anfitrion Bar Local', role: 'admin' },
  { email: 'sales@ronda.uno', password: DEFAULT_PASSWORD, name: 'Ventas CRM Local', role: 'sales' },
  { email: 'client@ronda.uno', password: DEFAULT_PASSWORD, name: 'Cliente Prueba', role: 'client' },
];

async function ensureAuthUser(u) {
  const createRes = await fetch(`${AUTH_URL}/accounts`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({
      email: u.email,
      password: u.password,
      displayName: u.name,
      emailVerified: true,
    }),
  });

  if (createRes.ok) {
    const data = await createRes.json();
    return data.localId;
  }

  // Si ya existe, buscar su UID
  const lookupRes = await fetch(`${AUTH_URL}/accounts:lookup`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ email: [u.email] }),
  });

  if (!lookupRes.ok) {
    throw new Error(`Auth error para ${u.email}: ${await lookupRes.text()}`);
  }
  const lookupData = await lookupRes.json();
  const uid = lookupData?.users?.[0]?.localId;
  if (!uid) throw new Error(`No se pudo obtener UID para ${u.email}`);
  return uid;
}

async function upsertFirestoreProfile(uid, u) {
  const res = await fetch(`${FIRESTORE_URL}/${uid}`, {
    method: 'PATCH',
    headers: HEADERS,
    body: JSON.stringify({
      fields: {
        uid: { stringValue: uid },
        email: { stringValue: u.email },
        name: { stringValue: u.name },
        role: { stringValue: u.role },
        verified: { booleanValue: true },
        verificationTier: { integerValue: '2' },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Firestore error para ${u.email}: ${await res.text()}`);
  }
}

async function main() {
  try {
    for (const u of TEST_USERS) {
      const uid = await ensureAuthUser(u);
      await upsertFirestoreProfile(uid, u);
      console.log(`✅ ${u.role.padEnd(10)} | ${u.email} | ${u.password} | UID: ${uid}`);
    }
    console.log('\n🚀 Credenciales locales listas en Auth (9099) y Firestore (8081).');
  } catch (err) {
    console.error('❌ Error al sembrar usuarios en el emulador:', err.message);
    console.error('   Asegúrate de que el emulador esté corriendo (npm run emulator:status).');
    process.exit(1);
  }
}

main();
