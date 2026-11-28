/**
 * RONDA — Test Suite Completo de Check-in y Validación de Escenarios
 * Ejecuta los 7 escenarios obligatorios contra el emulador de Firebase
 * y el endpoint /api/checkin (functions-vercel/api/checkin.js).
 */

const assert = require('assert');
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8081';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.GCLOUD_PROJECT = 'ronda-uno';

const admin = require('firebase-admin');
const checkinHandler = require('../functions-vercel/api/checkin.js');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'ronda-uno' });
}
const db = admin.firestore();
const auth = admin.auth();

// Mock response object para invocar handlers estilo Express/Vercel
function createMockRes() {
  const res = {
    _status: 200,
    _data: null,
    _headers: {},
    status(code) {
      this._status = code;
      return this;
    },
    setHeader(key, val) {
      this._headers[key] = val;
      return this;
    },
    json(data) {
      this._data = data;
      return this;
    },
    send(data) {
      this._data = data;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

// Genera un token mockeado o válido de Auth emulator
async function getAuthHeaderForUid(uid) {
  // En Firebase Auth Emulator, los ID tokens se pueden generar creando custom token
  // o emulando signInWithCustomToken vía REST:
  const customToken = await auth.createCustomToken(uid);
  const resp = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true })
  });
  const data = await resp.json();
  if (!data.idToken) {
    throw new Error('No se pudo obtener idToken de auth emulator: ' + JSON.stringify(data));
  }
  return `Bearer ${data.idToken}`;
}

async function runTests() {
  console.log('================================================================');
  console.log(' RONDA — VERIFICACIÓN DE ESCENARIOS DE CHECK-IN (FIREBASE EMULATOR)');
  console.log('================================================================\n');

  // Limpiar colecciones de prueba
  const runId = Date.now();
  const eventId = `evt-test-checkin-${runId}`;
  const venueIdA = `venue-test-a-${runId}`;
  const venueIdB = `venue-test-b-${runId}`;

  // 1. Configurar Venue y Evento
  await db.collection('venues').doc(venueIdA).set({
    id: venueIdA,
    name: 'Venue Test A',
    status: 'active'
  });
  await db.collection('venues').doc(venueIdB).set({
    id: venueIdB,
    name: 'Venue Test B',
    status: 'active'
  });

  await db.collection('events').doc(eventId).set({
    id: eventId,
    venueId: venueIdA,
    venueName: 'Venue Test A',
    status: 'waiting',
    participants: [],
    updatedAt: new Date().toISOString()
  });

  // 2. Configurar Operadores (Admin de Venue A, Admin de Venue B)
  const opAdminAUid = 'admin-venue-a';
  const opAdminBUid = 'admin-venue-b';

  await db.collection('users').doc(opAdminAUid).set({
    uid: opAdminAUid,
    role: 'admin',
    venueId: venueIdA,
    venueIds: [venueIdA],
    name: 'Admin Venue A'
  });
  await db.collection('users').doc(opAdminBUid).set({
    uid: opAdminBUid,
    role: 'admin',
    venueId: venueIdB,
    venueIds: [venueIdB],
    name: 'Admin Venue B'
  });

  const authHeaderAdminA = await getAuthHeaderForUid(opAdminAUid);
  const authHeaderAdminB = await getAuthHeaderForUid(opAdminBUid);

  console.log('✓ Infraestructura y operadores inicializados correctamente.');

  // -------------------------------------------------------------
  // ESCENARIO 1: Ticket válido ✅
  // -------------------------------------------------------------
  console.log('\n--- Escenario 1: Ticket válido ---');
  const user1Uid = 'user-valid-ticket';
  await db.collection('users').doc(user1Uid).set({
    uid: user1Uid,
    role: 'client',
    name: 'Usuario Valido',
    activeEventId: eventId,
    hasTicket: true,
    paymentPending: false,
    checkedIn: false,
    trustTier: 1
  });

  const req1 = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: user1Uid, method: 'qr_scanner' }
  };
  const res1 = createMockRes();
  await checkinHandler(req1, res1);

  assert.strictEqual(res1._status, 200, `Debe responder 200 OK, recibido ${res1._status}: ${JSON.stringify(res1._data)}`);
  assert.strictEqual(res1._data.success, true, 'Debe devolver success: true');

  // Verificar en Firestore
  const eventAfter1 = (await db.collection('events').doc(eventId).get()).data();
  const userAfter1 = (await db.collection('users').doc(user1Uid).get()).data();
  const checkinDoc1 = (await db.collection('events').doc(eventId).collection('checkins').doc(user1Uid).get()).data();

  assert(eventAfter1.participants.includes(user1Uid), 'events.participants debe incluir al usuario');
  assert.strictEqual(userAfter1.checkedIn, true, 'users.checkedIn debe ser true');
  assert.strictEqual(userAfter1.checkedInEventId, eventId, 'users.checkedInEventId debe coincidir');
  assert.strictEqual(checkinDoc1.userId, user1Uid, 'checkinDoc.userId debe coincidir');
  console.log('✅ Escenario 1 superado: Ticket válido procesado y registrado atómicamente.');

  // -------------------------------------------------------------
  // ESCENARIO 2: Ticket inexistente ❌ (404)
  // -------------------------------------------------------------
  console.log('\n--- Escenario 2: Ticket inexistente ---');
  const req2 = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: 'usuario-inexistente-999', method: 'qr_scanner' }
  };
  const res2 = createMockRes();
  await checkinHandler(req2, res2);

  assert.strictEqual(res2._status, 404, `Debe responder 404, recibido ${res2._status}`);
  assert.strictEqual(res2._data.error.message, 'Usuario no encontrado.');
  console.log('✅ Escenario 2 superado: Usuario inexistente rechazado con 404.');

  // -------------------------------------------------------------
  // ESCENARIO 3: Ticket de otro evento ❌ (409)
  // -------------------------------------------------------------
  console.log('\n--- Escenario 3: Ticket de otro evento ---');
  const user3Uid = 'user-other-event';
  await db.collection('users').doc(user3Uid).set({
    uid: user3Uid,
    role: 'client',
    name: 'Usuario Otro Evento',
    activeEventId: 'evt-otro-distinto-999',
    hasTicket: true,
    paymentPending: false,
    checkedIn: false
  });

  const req3 = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: user3Uid, method: 'qr_scanner' }
  };
  const res3 = createMockRes();
  await checkinHandler(req3, res3);

  assert.strictEqual(res3._status, 409, `Debe responder 409, recibido ${res3._status}`);
  assert.strictEqual(res3._data.error.message, 'El ticket no pertenece a este evento.');
  console.log('✅ Escenario 3 superado: Ticket de otro evento rechazado con 409.');

  // -------------------------------------------------------------
  // ESCENARIO 4: Ticket ya utilizado ❌ (409 - Idempotencia)
  // -------------------------------------------------------------
  console.log('\n--- Escenario 4: Ticket ya utilizado (idempotencia) ---');
  // Intentar hacer check-in de nuevo con user1Uid
  const req4 = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: user1Uid, method: 'qr_scanner' }
  };
  const res4 = createMockRes();
  await checkinHandler(req4, res4);

  assert.strictEqual(res4._status, 409, `Debe responder 409, recibido ${res4._status}`);
  console.log(`✅ Escenario 4 superado: Reintento duplicado rechazado con 409 (${res4._data.error.message}).`);

  // -------------------------------------------------------------
  // ESCENARIO 5: Pago pendiente sin autorizar ⚠️ (402) y con autorización
  // -------------------------------------------------------------
  console.log('\n--- Escenario 5: Pago pendiente ---');
  const user5Uid = 'user-pending-payment';
  await db.collection('users').doc(user5Uid).set({
    uid: user5Uid,
    role: 'client',
    name: 'Usuario Pago Pendiente',
    activeEventId: eventId,
    hasTicket: true,
    paymentPending: true,
    checkedIn: false
  });

  // Intento 5a: Sin autorización de pago en puerta
  const req5a = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: user5Uid, method: 'manual_entry', doorPaymentAuthorized: false }
  };
  const res5a = createMockRes();
  await checkinHandler(req5a, res5a);

  assert.strictEqual(res5a._status, 402, `Debe responder 402 Payment Required, recibido ${res5a._status}`);
  console.log('✓ Pago pendiente sin autorización bloqueado con 402.');

  // Intento 5b: Con autorización de pago en puerta explícita
  const req5b = {
    method: 'POST',
    headers: { authorization: authHeaderAdminA, 'content-type': 'application/json' },
    body: { eventId, userId: user5Uid, method: 'manual_entry', doorPaymentAuthorized: true }
  };
  const res5b = createMockRes();
  await checkinHandler(req5b, res5b);

  assert.strictEqual(res5b._status, 200, `Con doorPaymentAuthorized=true debe responder 200, recibido ${res5b._status}`);
  assert.strictEqual(res5b._data.success, true);
  console.log('✅ Escenario 5 superado: 402 preventivo y aprobación autorizada en puerta.');

  // -------------------------------------------------------------
  // ESCENARIO 6: Operador de otro venue ❌ (403)
  // -------------------------------------------------------------
  console.log('\n--- Escenario 6: Operador de otro venue ---');
  const user6Uid = 'user-test-venue-b';
  await db.collection('users').doc(user6Uid).set({
    uid: user6Uid,
    role: 'client',
    name: 'Usuario Venue A',
    activeEventId: eventId,
    hasTicket: true,
    paymentPending: false,
    checkedIn: false
  });

  // Admin B intenta registrar en evento de Venue A
  const req6 = {
    method: 'POST',
    headers: { authorization: authHeaderAdminB, 'content-type': 'application/json' },
    body: { eventId, userId: user6Uid, method: 'qr_scanner' }
  };
  const res6 = createMockRes();
  await checkinHandler(req6, res6);

  assert.strictEqual(res6._status, 403, `Debe responder 403 Forbidden, recibido ${res6._status}`);
  assert.strictEqual(res6._data.error.message, 'No tienes autorización para operar en este venue.');
  console.log('✅ Escenario 6 superado: Aislamiento estricto de operador por venue respetado (403).');

  // -------------------------------------------------------------
  // ESCENARIO 7: Reglas de Firestore bloquean alteración directa ❌
  // -------------------------------------------------------------
  console.log('\n--- Escenario 7: Reglas Firestore bloquean manipulación directa ---');
  // Usar @firebase/rules-unit-testing para simular cliente y admin intentando escribir directo
  const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
  const fs = require('fs');

  const testEnv = await initializeTestEnvironment({
    projectId: 'ronda-uno',
    firestore: {
      host: '127.0.0.1',
      port: 8081,
      rules: fs.readFileSync('firestore.rules', 'utf8')
    }
  });

  const user7Uid = 'user-not-checkedin';
  await db.collection('users').doc(user7Uid).set({
    uid: user7Uid,
    role: 'client',
    name: 'Usuario Sin Checkin',
    activeEventId: eventId,
    hasTicket: true,
    paymentPending: false,
    checkedIn: false,
    trustTier: 0
  });

  // 7a. Cliente intenta marcarse checkedIn: true
  const clientDb = testEnv.authenticatedContext(user7Uid).firestore();
  await assertFails(clientDb.collection('users').doc(user7Uid).update({ checkedIn: true }));
  console.log('✓ Regla 7a: Cliente no puede auto-otorgarse checkedIn en /users/{userId}.');

  // 7b. Cliente intenta agregarse a participants en /events/{eventId}
  await assertFails(clientDb.collection('events').doc(eventId).update({
    participants: ['hacker-uid']
  }));
  console.log('✓ Regla 7b: Cliente no puede alterar participants en /events/{eventId}.');

  // 7c. Admin intenta alterar participants directamente en /events/{eventId} (debe pasar por backend)
  const adminDb = testEnv.authenticatedContext(opAdminAUid, { role: 'admin' }).firestore();
  await assertFails(adminDb.collection('events').doc(eventId).update({
    participants: ['injected-uid']
  }));
  console.log('✓ Regla 7c: Admin tiene bloqueada la mutación directa de participants (exclusivo backend).');

  // 7d. Admin intenta mutar checkedIn directamente en /users/{userId}
  await assertFails(adminDb.collection('users').doc(user7Uid).update({
    checkedIn: true
  }));
  console.log('✓ Regla 7d: Admin tiene bloqueada la mutación directa de checkedIn en /users.');

  await testEnv.cleanup();
  console.log('✅ Escenario 7 superado: Todas las escrituras directas son rechazadas por firestore.rules.');

  console.log('\n================================================================');
  console.log(' 🎉 TODOS LOS 7 ESCENARIOS DE VALIDACIÓN PASARON EXITOSAMENTE!');
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('\n❌ ERROR EN PRUEBAS:', err);
  process.exit(1);
});
