// test/test-stress-concurrency.cjs — Suite de Concurrencia y Condiciones de Carrera (Fase 23, T-23.2)
// Requiere Firebase Local Emulator Suite activo: Firestore (127.0.0.1:8081) y Auth (127.0.0.1:9099).
// Ejecutar: node test/test-stress-concurrency.cjs

const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInAnonymously
} = require('firebase/auth');
const {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  arrayUnion,
  collection,
  getDocs,
  runTransaction
} = require('firebase/firestore');

const PROJECT_ID = 'ronda-uno';
const FIRESTORE_HOST = '127.0.0.1';
const FIRESTORE_PORT = 8081;
const AUTH_URL = 'http://127.0.0.1:9099';

async function ensureEmulatorUp() {
  try {
    const res = await fetch(`http://${FIRESTORE_HOST}:${FIRESTORE_PORT}/`);
    if (!res.ok && res.status !== 404) {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err) {
    console.error('❌ Firestore Emulator no responde en 127.0.0.1:8081.');
    console.error('   Inicia el emulador o ejecuta con: firebase emulators:exec --only firestore,auth "node test/test-stress-concurrency.cjs"');
    process.exit(1);
  }
}

async function signInMasterAdmin(auth, db) {
  const email = 'cesar@ronda.uno';
  const pass = 'RondaStressTest!2026';
  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, email, pass);
  } catch {
    try {
      cred = await createUserWithEmailAndPassword(auth, email, pass);
    } catch {
      // Si ya existía con otra clave en una sesión previa del emulador, usar cuenta @ronda.uno única
      const fallbackEmail = `stress-admin-${Date.now()}@ronda.uno`;
      cred = await createUserWithEmailAndPassword(auth, fallbackEmail, pass);
    }
  }
  const uid = cred.user.uid;
  const docsBase = `http://${FIRESTORE_HOST}:${FIRESTORE_PORT}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
  const patchRes = await fetch(`${docsBase}/users/${uid}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner'
    },
    body: JSON.stringify({
      fields: {
        uid: { stringValue: uid },
        email: { stringValue: cred.user.email || email },
        role: { stringValue: 'superadmin' },
        trustTier: { integerValue: '3' },
        isVerified: { booleanValue: true },
        hasTicket: { booleanValue: false }
      }
    })
  });
  if (!patchRes.ok) {
    throw new Error(`No se pudo aprovisionar superadmin en emulador: ${await patchRes.text()}`);
  }
  return cred.user;
}

async function run() {
  await ensureEmulatorUp();

  const app = initializeApp({
    apiKey: 'demo-key',
    authDomain: `${PROJECT_ID}.firebaseapp.com`,
    projectId: PROJECT_ID
  });
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, AUTH_URL, { disableWarnings: true });
  connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);

  const runId = `stress_${Date.now()}`;
  const eventId = `evt_${runId}`;
  const venueId = `venue_${runId}`;

  console.log('=== RONDA APP: SUITE DE CONCURRENCIA EN EMULADOR (T-23.2) ===\n');

  try {
    await signInMasterAdmin(auth, db);

    // Preparar evento base en estado activo (con corte de votos en el futuro)
    const futureCutoff = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const eventRef = doc(db, 'events', eventId);
    await setDoc(eventRef, {
      id: eventId,
      venueId,
      title: 'Stress Test Night',
      status: 'active',
      participants: [],
      voteCutoffAt: futureCutoff,
      createdAt: new Date().toISOString()
    });

    // -------------------------------------------------------------------------
    // VECTOR 1: Ráfaga en Puerta (40 Check-ins Simultáneos)
    // -------------------------------------------------------------------------
    const doorUids = Array.from({ length: 40 }, (_, i) => `usr-door-${runId}-${i}`);
    const t1 = performance.now();
    await Promise.all(
      doorUids.map((uid) =>
        updateDoc(eventRef, {
          participants: arrayUnion(uid)
        })
      )
    );
    const ms1 = performance.now() - t1;
    const evtSnap1 = await getDoc(eventRef);
    const participants1 = evtSnap1.data().participants || [];
    assert.equal(participants1.length, 40, `Se esperaban 40 participantes, obtenidos ${participants1.length}`);
    for (const uid of doorUids) {
      assert.ok(participants1.includes(uid), `Falta participante ${uid}`);
    }
    console.log(`✅ 1. Ráfaga en Puerta (40 check-ins simultáneos): ${ms1.toFixed(1)} ms | 40/40 registrados`);

    // -------------------------------------------------------------------------
    // VECTOR 2: Ataque de Doble Escaneo QR (10 peticiones idempotentes para usr-stress-01)
    // -------------------------------------------------------------------------
    const targetQrUid = 'usr-stress-01';
    const t2 = performance.now();
    await Promise.all(
      Array.from({ length: 10 }, () =>
        updateDoc(eventRef, {
          participants: arrayUnion(targetQrUid)
        })
      )
    );
    const ms2 = performance.now() - t2;
    const evtSnap2 = await getDoc(eventRef);
    const participants2 = evtSnap2.data().participants || [];
    const occurrences = participants2.filter((u) => u === targetQrUid).length;
    assert.equal(occurrences, 1, `usr-stress-01 debe aparecer exactamente 1 vez, apareció ${occurrences}`);
    assert.equal(participants2.length, 41, `Total participantes esperado 41, obtenido ${participants2.length}`);
    console.log(`✅ 2. Ataque Doble Escaneo QR (10x simultáneos): ${ms2.toFixed(1)} ms | ocurrencias=${occurrences} (idempotencia 100%)`);

    // -------------------------------------------------------------------------
    // VECTOR 3: Tormenta de Votos en Campanazo Final (24 Usuarios Concurrentes)
    // -------------------------------------------------------------------------
    // 12 mujeres (F0..F11) y 12 hombres (M0..M11).
    // Pares 0..5 votan mutuo 'yes' (6 matches mutuos esperados).
    // Pares 6..11: F vota 'yes', M vota 'no' (0 matches mutuos).
    const voteWrites = [];
    for (let i = 0; i < 12; i++) {
      const fUid = `F${i}`;
      const mUid = `M${i}`;
      voteWrites.push({
        id: `${fUid}_${mUid}`,
        from: fUid,
        to: mUid,
        vote: 'yes'
      });
      voteWrites.push({
        id: `${mUid}_${fUid}`,
        from: mUid,
        to: fUid,
        vote: i < 6 ? 'yes' : 'no'
      });
    }
    assert.equal(voteWrites.length, 24);

    const t3 = performance.now();
    await Promise.all(
      voteWrites.map((v) =>
        setDoc(doc(db, 'events', eventId, 'likes', v.id), {
          from: v.from,
          to: v.to,
          vote: v.vote,
          createdAt: new Date().toISOString()
        })
      )
    );
    const ms3 = performance.now() - t3;

    const likesSnap = await getDocs(collection(db, 'events', eventId, 'likes'));
    assert.equal(likesSnap.size, 24, `Se esperaban 24 votos persistidos, obtenidos ${likesSnap.size}`);

    // Calcular matches mutuos desde los documentos persistidos
    const yesPairs = new Set();
    const mutualMatches = [];
    likesSnap.forEach((d) => {
      const data = d.data();
      if (data.vote === 'yes') {
        yesPairs.add(`${data.from}|${data.to}`);
      }
    });
    for (let i = 0; i < 12; i++) {
      if (yesPairs.has(`F${i}|M${i}`) && yesPairs.has(`M${i}|F${i}`)) {
        mutualMatches.push(`F${i}<->M${i}`);
      }
    }
    assert.equal(mutualMatches.length, 6, `Se esperaban 6 matches mutuos, obtenidos ${mutualMatches.length}`);
    console.log(`✅ 3. Tormenta de Votos (24 escrituras concurrentes): ${ms3.toFixed(1)} ms | 24/24 votos | 6/6 matches mutuos`);

    // -------------------------------------------------------------------------
    // VECTOR 4: Cierre de Caja Concurrente (/admin -> night_closings/{venueId}_{eventId})
    // -------------------------------------------------------------------------
    const closingId = `${venueId}_${eventId}`;
    const closingRef = doc(db, 'night_closings', closingId);

    const submitClosingIdempotent = async (attemptIdx) => {
      return runTransaction(db, async (tx) => {
        const existing = await tx.get(closingRef);
        if (existing.exists() && existing.data().status === 'submitted') {
          return { deduplicated: true, attemptIdx };
        }
        tx.set(closingRef, {
          id: closingId,
          venueId,
          eventId,
          includedDrinks: 24,
          extraDrinksCop: 360000,
          foodCop: 240000,
          totalBarCop: 600000,
          status: 'submitted',
          updatedAt: new Date().toISOString()
        });
        return { deduplicated: false, attemptIdx };
      });
    };

    const t4 = performance.now();
    const closingResults = await Promise.all([
      submitClosingIdempotent(1),
      submitClosingIdempotent(2)
    ]);
    const ms4 = performance.now() - t4;

    const closingSnap = await getDoc(closingRef);
    assert.ok(closingSnap.exists(), 'El cierre de caja debe existir');
    assert.equal(closingSnap.data().totalBarCop, 600000, 'El total de barra no debe duplicarse');
    const createdCount = closingResults.filter((r) => !r.deduplicated).length;
    const dedupCount = closingResults.filter((r) => r.deduplicated).length;
    assert.equal(createdCount, 1, `Solo 1 transacción debe crear el cierre, creadas=${createdCount}`);
    assert.equal(dedupCount, 1, `La segunda transacción debe deduplicarse, dedup=${dedupCount}`);
    console.log(`✅ 4. Cierre de Caja Concurrente (2x transaccional): ${ms4.toFixed(1)} ms | 1 creado, 1 deduplicado | total=$600.000 COP`);

    // Validación extra de regla real de usuario anónimo en likes (smoke test de seguridad)
    const anonApp = initializeApp({ apiKey: 'demo-key', projectId: PROJECT_ID }, 'anon-check');
    const anonAuth = getAuth(anonApp);
    const anonDb = getFirestore(anonApp);
    connectAuthEmulator(anonAuth, AUTH_URL, { disableWarnings: true });
    connectFirestoreEmulator(anonDb, FIRESTORE_HOST, FIRESTORE_PORT);
    const anonCred = await signInAnonymously(anonAuth);
    await setDoc(doc(anonDb, 'events', eventId, 'likes', `${anonCred.user.uid}_M0`), {
      from: anonCred.user.uid,
      to: 'M0',
      vote: 'yes'
    });
    await assert.rejects(
      setDoc(doc(anonDb, 'events', eventId, 'likes', `F0_M0`), { from: 'F0', to: 'M0', vote: 'no' }),
      /permission-denied|insufficient permissions/i
    );
    await deleteApp(anonApp);
    console.log('✅ 5. Aislamiento de Voto por UID verificado (cliente no puede sobrescribir voto ajeno)');

    console.log('\n✅ RESUMEN T-23.2: 4/4 vectores de concurrencia + aislamiento aprobados (100% idempotencia).');
  } finally {
    await deleteApp(app);
  }
}

run().catch((err) => {
  console.error('\n❌ FALLO EN SUITE DE CONCURRENCIA:', err);
  process.exit(1);
});
