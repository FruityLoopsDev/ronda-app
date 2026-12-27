/**
 * test-client-flow-reengineering.mjs
 * Integración contra el Firebase Local Emulator Suite (Firestore 8081 + Auth 9099).
 * Valida el recorrido cliente re-diseñado: catálogo anónimo, registro único,
 * perfil por diff, política de verificación configurable por operador y
 * ciclo de decisión trazable (needs_info → approved / rejected) sin auto-aprobación.
 *
 * Uso: node test/test-client-flow-reengineering.mjs   (emulador debe estar corriendo)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, updateDoc, collection } from 'firebase/firestore';
import { applyKycDecision } from '../src/kyc-review-decision.js';

const projectId = 'ronda-uno';
const FS = `http://127.0.0.1:8081/v1/projects/${projectId}/databases/(default)/documents`;
const AUTH_ADMIN = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
const OWNER = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
const denied = (op, msg) => assert.rejects(op, /permission-denied|insufficient permissions/i, msg);
const unique = Date.now().toString(36);
let passed = 0;
const pass = (m) => { passed++; console.log(`PASS: ${m}`); };

// 1) Cargar las reglas actuales en el emulador (nunca producción).
const rulesRes = await fetch(`http://127.0.0.1:8081/emulator/v1/projects/${projectId}:securityRules`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: fs.readFileSync('firestore.rules', 'utf8') }] } })
});
assert.equal(rulesRes.ok, true, 'No se pudieron cargar firestore.rules en el emulador');

// Datos base sembrados con privilegios de owner (bypass de reglas, solo emulador).
async function ownerPatch(path, fields) {
  const r = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  assert.equal(r.ok, true, `ownerPatch ${path}: ${await r.text()}`);
}
await ownerPatch(`events/flow-evt-${unique}`, {
  name: { stringValue: 'Noche Test' }, status: { stringValue: 'upcoming' }, zone: { stringValue: 'Zona G' },
  participants: { arrayValue: { values: [] } }, currentRound: { integerValue: '0' },
  verificationPolicy: { mapValue: { fields: { requirement: { stringValue: 'required_before_booking' }, allowedMethods: { arrayValue: { values: [{ stringValue: 'linkedin_review' }] } } } } }
});

function mkApp(name) {
  const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, name);
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8081);
  return { app, auth, db };
}

const apps = [];
try {
  // ---------- ETAPA A: visitante anónimo ----------
  const anon = mkApp(`anon-${unique}`); apps.push(anon.app);
  const evSnap = await getDocs(collection(anon.db, 'events'));
  assert.ok(evSnap.size >= 1, 'El visitante debe ver eventos');
  pass('A · visitante anónimo lista /events sin registrarse');
  await getDoc(doc(anon.db, 'platform_settings', 'verification'));
  pass('A · visitante anónimo lee la política pública de verificación');
  await denied(() => getDocs(collection(anon.db, 'users')));
  await denied(() => getDocs(collection(anon.db, `events/flow-evt-${unique}/likes`)));
  pass('A · visitante anónimo NO lee /users ni /events/{id}/likes');
  await denied(() => setDoc(doc(anon.db, 'events', `hack-${unique}`), { name: 'x', status: 'upcoming' }));
  pass('A · visitante anónimo NO escribe eventos');

  // ---------- SuperAdmin (operador) ----------
  const saEmail = `sa-${unique}@ronda.test`;
  const saRes = await fetch(`${AUTH_ADMIN}/accounts`, { method: 'POST', headers: OWNER, body: JSON.stringify({ email: saEmail, password: 'FlowTest!2026', emailVerified: true }) });
  assert.equal(saRes.ok, true);
  const saUid = (await saRes.json()).localId;
  await ownerPatch(`users/${saUid}`, { uid: { stringValue: saUid }, email: { stringValue: saEmail }, role: { stringValue: 'superadmin' } });
  const sa = mkApp(`sa-${unique}`); apps.push(sa.app);
  await signInWithEmailAndPassword(sa.auth, saEmail, 'FlowTest!2026');

  // ---------- ETAPA B: registro único ----------
  const cli = mkApp(`cli-${unique}`); apps.push(cli.app);
  const cliEmail = `client-${unique}@ronda.test`;
  const cred = await createUserWithEmailAndPassword(cli.auth, cliEmail, 'FlowTest!2026');
  const uid = cred.user.uid;
  const userRef = doc(cli.db, 'users', uid);

  await denied(() => setDoc(userRef, { uid, email: cliEmail, name: 'X', role: 'client', isVerified: true }), 'auto-verificación en alta');
  await denied(() => setDoc(userRef, { uid, email: cliEmail, name: 'X', role: 'client', kycStatus: 'approved' }), 'kyc approved en alta');
  await denied(() => setDoc(userRef, { uid, email: cliEmail, name: 'X', role: 'client', verificationReviewedBy: 'me' }), 'trazabilidad falsa en alta');
  await denied(() => setDoc(userRef, { uid, email: cliEmail, name: 'X', role: 'superadmin' }), 'escalada de rol en alta');
  pass('B · el alta rechaza auto-verificación, trazabilidad falsa y escalada de rol');

  await setDoc(userRef, {
    uid, email: cred.user.email, name: 'Laura Test', birthDate: '1994-05-10', gender: 'Mujer',
    orientation: 'Hombres', role: 'client', kycStatus: 'not_started', isVerified: false, trustTier: 0,
    createdAt: new Date().toISOString()
  });
  const created = (await getDoc(userRef)).data();
  assert.equal(created.email, cliEmail);
  assert.equal(created.kycStatus, 'not_started');
  pass('B · registro único crea users/{uid} con email = token de Auth y kycStatus not_started');

  // ---------- ETAPA C: perfil por diff ----------
  await updateDoc(userRef, { profession: 'Arquitecta', updatedAt: new Date().toISOString() });
  const afterDiff = (await getDoc(userRef)).data();
  assert.equal(afterDiff.name, 'Laura Test');
  assert.equal(afterDiff.birthDate, '1994-05-10');
  assert.equal(afterDiff.profession, 'Arquitecta');
  pass('C · edición por diff conserva datos existentes (sin perfil duplicado)');

  await denied(() => updateDoc(userRef, { email: `otro-${unique}@ronda.test` }), 'email desincronizado');
  pass('C · el cliente NO puede desincronizar email del token de Auth');
  await denied(() => updateDoc(userRef, { isVerified: true }));
  await denied(() => updateDoc(userRef, { kycStatus: 'approved' }));
  await denied(() => updateDoc(userRef, { trustTier: 2 }));
  await denied(() => updateDoc(userRef, { verificationReviewedBy: uid, verificationReviewedAt: new Date().toISOString() }));
  await denied(() => updateDoc(userRef, { role: 'superadmin' }));
  pass('C · el cliente NO puede autoaprobarse (isVerified/kycStatus/trustTier/trazabilidad/rol)');

  // ---------- Política del operador ----------
  await denied(() => setDoc(doc(cli.db, 'platform_settings', 'verification'), { requirement: 'not_required' }));
  pass('E · el cliente NO modifica la política de verificación');
  await setDoc(doc(sa.db, 'platform_settings', 'verification'), {
    requirement: 'at_door', allowedMethods: ['in_person_id', 'linkedin_review', 'professional_manual'],
    instructions: 'Test', updatedAt: new Date().toISOString(), updatedBy: saUid
  }, { merge: true });
  const pol = (await getDoc(doc(anon.db, 'platform_settings', 'verification'))).data();
  assert.deepEqual(pol.allowedMethods, ['in_person_id', 'linkedin_review', 'professional_manual']);
  pass('E · SuperAdmin configura métodos y el visitante ve la política actualizada');

  // ---------- ETAPA E: solicitud no biométrica (sin fotos) ----------
  const submit = async (db, u, method, info) => {
    const reviewId = `kyc_${u}_${Date.now()}`;
    await setDoc(doc(db, 'kycReviews', reviewId), {
      uid: u, userId: u, reason: `operator_method_${method}`, method, submittedInfo: info,
      threshold: 0.6, ocrText: '', ocrHits: [], livenessPassed: false, baselineEar: null, dropRatio: 0,
      userName: 'Laura Test', userEmail: cliEmail, registeredBirthDate: '1994-05-10',
      reasonsForManual: [`operator_method_${method}`], metrics: { livenessPassed: false },
      imageUrls: { selfie: '', docFront: '' }, consentAcceptedAt: new Date().toISOString(),
      consentVersion: 'v2.4', createdAt: new Date().toISOString(), status: 'pending'
    }, { merge: true });
    await updateDoc(doc(db, 'users', u), { isPendingManualReview: true, kycStatus: 'pending_manual', kycReviewId: reviewId, verificationMethod: method });
    return reviewId;
  };

  await denied(() => setDoc(doc(cli.db, 'kycReviews', `kyc_bad_${unique}`), {
    uid, userId: uid, reason: 'x', method: 'biometric_selfie', imageUrls: { selfie: '', docFront: '' }, status: 'pending'
  }), 'biométrico sin evidencia');
  await denied(() => setDoc(doc(cli.db, 'kycReviews', `kyc_bad2_${unique}`), {
    uid, userId: uid, reason: 'x', method: 'linkedin_review', imageUrls: {}, status: 'approved'
  }), 'solicitud autoaprobada');
  pass('E · se rechazan solicitudes biométricas sin evidencia y solicitudes autoaprobadas');

  const r1 = await submit(cli.db, uid, 'linkedin_review', 'https://www.linkedin.com/in/laura-test');
  const pend = (await getDoc(userRef)).data();
  assert.equal(pend.kycStatus, 'pending_manual');
  assert.equal(pend.isVerified, false);
  pass('E · solicitud LinkedIn queda pendiente sin fotos y sin aprobar');
  await denied(() => getDoc(doc(cli.db, 'kycReviews', r1)));
  pass('E · el cliente NO puede leer la cola kycReviews');

  // needs_info
  await applyKycDecision(sa.db, { reviewId: r1, userId: uid, reviewerUid: saUid, decision: 'needs_info', adminNotes: 'Perfil privado, hazlo público' });
  const ni = (await getDoc(userRef)).data();
  assert.equal(ni.kycStatus, 'needs_info');
  assert.equal(ni.verificationNotes, 'Perfil privado, hazlo público');
  assert.equal(ni.verificationReviewedBy, saUid);
  assert.ok(ni.verificationReviewedAt);
  const r1doc = (await getDoc(doc(sa.db, 'kycReviews', r1))).data();
  assert.equal(r1doc.status, 'needs_info');
  assert.equal(r1doc.reviewedBy, saUid);
  assert.equal(r1doc.method, 'linkedin_review');
  assert.equal(r1doc.imageUrls, undefined);
  pass('E · needs_info registra nota, responsable, fecha y método; purga datos sensibles');

  // reenvío + aprobación
  const r2 = await submit(cli.db, uid, 'in_person_id', 'Cédula en recepción');
  await applyKycDecision(sa.db, { reviewId: r2, userId: uid, reviewerUid: saUid, decision: 'approved' });
  const ok = (await getDoc(userRef)).data();
  assert.equal(ok.kycStatus, 'approved');
  assert.equal(ok.isVerified, true);
  assert.equal(ok.verifications.identity.method, 'in_person_id');
  assert.equal(ok.verifications.identity.reviewerUid, saUid);
  pass('E · reenvío tras needs_info y aprobación con trazabilidad (método, responsable, fecha)');

  // rechazo con otro cliente
  const cli2 = mkApp(`cli2-${unique}`); apps.push(cli2.app);
  const c2 = await createUserWithEmailAndPassword(cli2.auth, `client2-${unique}@ronda.test`, 'FlowTest!2026');
  await setDoc(doc(cli2.db, 'users', c2.user.uid), { uid: c2.user.uid, email: c2.user.email, name: 'Pedro', role: 'client', kycStatus: 'not_started' });
  const r3 = await submit(cli2.db, c2.user.uid, 'professional_manual', 'Ingeniero en Empresa X');
  await applyKycDecision(sa.db, { reviewId: r3, userId: c2.user.uid, reviewerUid: saUid, decision: 'rejected', adminNotes: 'no_coincide' });
  const rj = (await getDoc(doc(cli2.db, 'users', c2.user.uid))).data();
  assert.equal(rj.kycStatus, 'rejected');
  assert.equal(rj.isVerified ?? false, false);
  assert.equal(rj.verificationNotes, 'no_coincide');
  pass('E · rechazo trazable sin otorgar verificación');

  // Rechazado puede volver a intentar (no queda bloqueado)
  await submit(cli2.db, c2.user.uid, 'in_person_id', '');
  pass('E · usuario rechazado puede enviar una nueva solicitud con otro método');

  // Regresión Null value error: usuario sin doc users/{uid} en Firestore
  const cli3 = mkApp(`cli3-${unique}`); apps.push(cli3.app);
  const c3 = await createUserWithEmailAndPassword(cli3.auth, `nodoc-${unique}@ronda.test`, 'FlowTest!2026');
  const u3Ref = doc(cli3.db, 'users', c3.user.uid);
  let updateErrMsg = '';
  try {
    await updateDoc(u3Ref, { name: 'Sin Doc Previo' });
    assert.fail('updateDoc sobre doc inexistente debe denegarse');
  } catch (err) {
    updateErrMsg = String(err?.message || '');
  }
  assert.equal(/Null value error/i.test(updateErrMsg), false, `No debe ocurrir Null value error: ${updateErrMsg}`);
  const snap3 = await getDoc(u3Ref);
  assert.equal(snap3.exists(), false);
  await setDoc(u3Ref, {
    uid: c3.user.uid, email: c3.user.email, name: 'Sin Doc Previo',
    role: 'client', hasTicket: false, trustTier: 0, isVerified: false,
    isPendingManualReview: false, kycStatus: 'not_started', createdAt: new Date().toISOString()
  });
  await updateDoc(u3Ref, { profession: 'Diseñadora' });
  assert.equal((await getDoc(u3Ref)).data().profession, 'Diseñadora');
  pass('C · updateDoc sobre doc inexistente no lanza Null value error y el fallback create+update recupera el perfil');

  console.log(`\nClient flow re-engineering emulator checks: ${passed}/${passed} passed`);
} catch (err) {
  console.error('FAIL:', err);
  process.exitCode = 1;
} finally {
  for (const a of apps) await deleteApp(a).catch(() => {});
}
