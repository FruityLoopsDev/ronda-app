/**
 * RONDA — Suite de pruebas de reglas de Firestore (Emulator Suite)
 * Valida las prioridades de seguridad y reglas de check-in / acceso.
 *
 * Ejecución:
 *   node test/rules.test.cjs
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const PROJECT_ID = 'ronda-uno';
const RULES_FILE = path.resolve(__dirname, '../firestore.rules');

const admin = require('firebase-admin');
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8081';
if (!admin.apps.length) {
  admin.initializeApp({ projectId: PROJECT_ID });
}
const adminDb = admin.firestore();

let testEnv;

async function beforeAll() {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_FILE, 'utf8'),
      host: '127.0.0.1',
      port: 8081
    }
  });
}

async function afterAll() {
  if (testEnv) {
    await testEnv.cleanup();
  }
}

function authedApp(uid, email = '', role = 'client') {
  return testEnv.authenticatedContext(uid, { email, role }).firestore();
}

async function seedUser(docId, overrides = {}) {
  const base = {
    uid: docId, role: 'client', name: 'Usuario Test',
    email: `user_${docId}@test.com`, trustTier: 0, isVerified: false,
    hasTicket: false, matches: [], venueId: '', venueIds: [],
    venueCapabilities: [], kycStatus: 'pending', createdAt: new Date(),
  };
  await adminDb.collection('users').doc(docId).set({ ...base, ...overrides });
}

async function seedEvent(docId, overrides = {}) {
  const base = {
    id: docId, venueId: 'venue-a', venueName: 'Venue A', status: 'waiting',
    participants: [], currentRound: 0, tables: 12, price: 45000,
    dayDate: 'Martes 20:00', createdAt: new Date(),
  };
  await adminDb.collection('events').doc(docId).set({ ...base, ...overrides });
}

async function seedVenue(docId, overrides = {}) {
  const base = {
    id: docId, name: 'Venue Test', zone: 'Zona G', status: 'active',
    tablesCount: 12, createdAt: new Date(),
  };
  await adminDb.collection('venues').doc(docId).set({ ...base, ...overrides });
}

// ---------- P1: Usuario no modifica check-in ni verificación propia ----------
async function p1_tests() {
  const db = authedApp('user-p1', 'p1@test.com', 'client');
  await seedUser('user-p1');
  await assertFails(db.collection('users').doc('user-p1').update({ checkedIn: true }));
  await assertFails(db.collection('users').doc('user-p1').update({ isVerified: true }));
  await assertFails(db.collection('users').doc('user-p1').update({ trustTier: 2 }));
  await assertFails(db.collection('users').doc('user-p1').update({ hasTicket: true }));

  await seedUser('user-p1-other');
  await assertFails(db.collection('users').doc('user-p1-other').update({ checkedIn: true }));
}

// ---------- P2: Admin de venue solo opera sobre sus venues autorizados ----------
async function p2_tests() {
  const dbAdminApp = authedApp('admin-a', 'admin@test.com', 'admin');
  await seedUser('admin-a', { role: 'admin', venueId: 'venue-a' });
  await seedVenue('venue-b');
  await assertFails(dbAdminApp.collection('venues').doc('venue-b').update({ name: 'Hackeado' }));

  await seedVenue('venue-a', { name: 'Original', nit: '900.000.000-1' });
  await assertFails(dbAdminApp.collection('venues').doc('venue-a').update({ nit: '800.000.000-0' }));

  // Intento de mutar participants directo en event de su venue (prohibido)
  await seedEvent('evt-a', { venueId: 'venue-a', participants: [] });
  await assertFails(dbAdminApp.collection('events').doc('evt-a').update({ participants: ['hacker'] }));
}

// ---------- P3: Participantes no modifican metadatos de chat ----------
async function p3_tests() {
  const dbA = authedApp('user-c1', 'c1@test.com', 'client');
  await seedUser('user-c1', { matches: ['user-c2'] });
  await seedUser('user-c2', { matches: ['user-c1'] });

  await assertFails(dbA.collection('chats').doc('chat-c1').set({
    participants: ['user-c1', 'user-c2', 'user-c3'],
    expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
  }));
}

// ---------- P4: No crear chats sin match mutuo verificado ----------
async function p4_tests() {
  const dbA = authedApp('user-nm1', 'nm1@test.com', 'client');
  await seedUser('user-nm1', { matches: [] });
  await seedUser('user-nm2', { matches: [] });
  await assertFails(dbA.collection('chats').doc('chat-nm').set({
    participants: ['user-nm1', 'user-nm2'],
    expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
  }));
}

// ---------- P5: Lectura de /events restringida ----------
async function p5_tests() {
  const dbA = authedApp('user-ev1', 'ev1@test.com', 'client');
  await seedUser('user-ev1');
  await seedEvent('evt-sec-x', { venueId: 'venue-x', participants: ['user-b', 'user-c'] });
  await assertFails(dbA.collection('events').doc('evt-sec-x').get());

  const dbUn = testEnv.unauthenticatedContext().firestore();
  await assertFails(dbUn.collection('events').doc('evt-sec-x').get());
}

// ---------- P6: Lista blanca de campos editables en /users/{userId} ----------
async function p6_tests() {
  const dbA = authedApp('user-wl1', 'wl1@test.com', 'client');
  await seedUser('user-wl1');
  await assertFails(dbA.collection('users').doc('user-wl1').update({ role: 'admin' }));
  await assertFails(dbA.collection('users').doc('user-wl1').update({ matches: ['hacker'] }));
  await assertFails(dbA.collection('users').doc('user-wl1').update({ secretAdminToken: 'evil' }));

  const dbStaff = authedApp('staff-wl1', 'staff@test.com', 'admin');
  await seedUser('staff-wl1', { role: 'admin' });
  await assertFails(dbStaff.collection('users').doc('user-wl1').update({
    checkedIn: true,
    isVerified: true,
    trustTier: 2,
  }));
}

async function main() {
  await beforeAll();
  try {
    console.log('=== P1 — Usuario no modifica check-in ni verificación propia ===');
    await p1_tests();
    console.log('✓ P1 validado');

    console.log('\n=== P2 — Admin de venue solo opera sobre sus venues autorizados y sin alterar participants ===');
    await p2_tests();
    console.log('✓ P2 validado');

    console.log('\n=== P3 — Participantes no modifican metadatos de chat ===');
    await p3_tests();
    console.log('✓ P3 validado');

    console.log('\n=== P4 — No crear chats sin match mutuo verificado ===');
    await p4_tests();
    console.log('✓ P4 validado');

    console.log('\n=== P5 — Lectura de /events sin exposición de participantes ===');
    await p5_tests();
    console.log('✓ P5 validado');

    console.log('\n=== P6 — Listas explícitas de campos permitidos en /users/{userId} ===');
    await p6_tests();
    console.log('✓ P6 validado');

    console.log('\n✅ Todas las pruebas de reglas pasaron exitosamente.');
  } catch (err) {
    console.error(`\n❌ Error crítico en reglas: ${err.message}`);
    process.exit(1);
  } finally {
    await afterAll();
  }
}

main();
