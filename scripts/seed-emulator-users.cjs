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

// Eventos de prueba SOLO para el emulador local (nunca producción).
// Cubren las 3 políticas de verificación por evento para pruebas E2E del catálogo.
const EVENTS_URL = `http://127.0.0.1:8081/v1/projects/${PROJECT}/databases/(default)/documents/events`;
const TEST_EVENTS = [
  { id: 'emu-evt-zona-g', name: 'Noche Zona G', venueName: 'Bar Aliado Zona G', zone: 'Zona G', dayDate: 'Jueves · 20:00', price: 55000, capacity: 20, requirement: 'at_door', methods: ['in_person_id', 'host_validation'] },
  { id: 'emu-evt-chapinero', name: 'Noche Chapinero Alto', venueName: 'Bar Aliado Chapinero', zone: 'Chapinero Alto', dayDate: 'Viernes · 20:00', price: 65000, capacity: 20, requirement: 'required_before_booking', methods: ['linkedin_review', 'professional_manual', 'biometric_selfie'] },
  { id: 'emu-evt-quinta', name: 'Noche Quinta Camacho', venueName: 'Bar Aliado Quinta Camacho', zone: 'Quinta Camacho', dayDate: 'Sábado · 20:00', price: 45000, capacity: 20, requirement: 'not_required', methods: ['in_person_id'] },
];

async function upsertEvent(e) {
  const res = await fetch(`${EVENTS_URL}/${e.id}`, {
    method: 'PATCH',
    headers: HEADERS,
    body: JSON.stringify({
      fields: {
        name: { stringValue: e.name },
        venueName: { stringValue: e.venueName },
        zone: { stringValue: e.zone },
        dayDate: { stringValue: e.dayDate },
        status: { stringValue: 'upcoming' },
        price: { integerValue: String(e.price) },
        capacity: { integerValue: String(e.capacity) },
        tables: { integerValue: '10' },
        currentRound: { integerValue: '0' },
        participants: { arrayValue: { values: [] } },
        verificationPolicy: {
          mapValue: {
            fields: {
              requirement: { stringValue: e.requirement },
              allowedMethods: { arrayValue: { values: e.methods.map((m) => ({ stringValue: m })) } },
            },
          },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore error evento ${e.id}: ${await res.text()}`);
}

async function main() {
  try {
    for (const u of TEST_USERS) {
      const uid = await ensureAuthUser(u);
      await upsertFirestoreProfile(uid, u);
      console.log(`✅ ${u.role.padEnd(10)} | ${u.email} | ${u.password} | UID: ${uid}`);
    }
    for (const e of TEST_EVENTS) {
      await upsertEvent(e);
      console.log(`🎟️  evento     | ${e.id} | ${e.zone} | ${e.requirement}`);
    }
    console.log('\n🚀 Credenciales locales listas en Auth (9099) y Firestore (8081).');
  } catch (err) {
    console.error('❌ Error al sembrar usuarios en el emulador:', err.message);
    console.error('   Asegúrate de que el emulador esté corriendo (npm run emulator:status).');
    process.exit(1);
  }
}

main();
