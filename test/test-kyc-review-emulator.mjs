import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc, runTransaction, deleteField, deleteDoc } from 'firebase/firestore';
import { randomUUID } from 'node:crypto';

const projectId = 'demo-ronda-kyc';
const app = initializeApp({ apiKey: 'demo-key', authDomain: projectId + '.firebaseapp.com', projectId });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8081);

const denied = (operation) => assert.rejects(operation, /permission-denied|insufficient permissions/i);
const suffix = Date.now().toString();
const clientEmail = 'kyc-client-' + suffix + '@ronda.test';
const clientPassword = randomUUID() + 'Aa1!';
const uid = (await createUserWithEmailAndPassword(auth, clientEmail, clientPassword)).user.uid;
const reviewRef = doc(db, 'kycReviews', 'emulator-client-' + suffix);
const images = {
  selfie: 'data:image/jpeg;base64,AA==',
  docFront: 'data:image/jpeg;base64,AA=='
};

try {
  await setDoc(reviewRef, {
    uid, userId: uid, reason: 'emulator_owner_test', status: 'pending',
    imageUrls: images, createdAt: new Date().toISOString(),
    ocrText: 'OCR privado de prueba', ocrHits: ['nombre_detectado'],
    reasonsForManual: ['coincidencia_dudosa'], userName: 'Usuario de prueba',
    userEmail: 'kyc-test@ronda.test', registeredBirthDate: '1990-01-01',
    metrics: { livenessPassed: false, faceDistance: 0.42 },
    distance: 0.42, threshold: 0.6, baselineEar: 0.3, minEarObserved: 0.2, dropRatio: 0.33
  });
  console.log('PASS: authenticated client can create own pending KYC review with bounded JPEG evidence');

  await denied(() => getDoc(reviewRef));
  console.log('PASS: client cannot read KYC evidence after submission');

  await denied(() => updateDoc(reviewRef, { status: 'approved' }));
  console.log('PASS: client cannot approve or modify its KYC review');

  await denied(() => setDoc(doc(db, 'kycReviews', 'emulator-mismatch-' + suffix), {
    uid, userId: 'different-user', reason: 'uid_mismatch', status: 'pending', imageUrls: images
  }));
  console.log('PASS: client cannot create a KYC review for another UID');

  const oversized = 'data:image/jpeg;base64,' + 'A'.repeat(350001);
  await denied(() => setDoc(doc(db, 'kycReviews', 'emulator-oversized-' + suffix), {
    uid, userId: uid, reason: 'oversized_image', status: 'pending',
    imageUrls: { selfie: oversized, docFront: images.docFront }
  }));
  console.log('PASS: Firestore rules reject oversized KYC evidence');

  // Seed role documents through the emergency SuperAdmin identity in the Auth emulator.
  await signOut(auth);
  const testPassword = randomUUID() + 'Aa1!';
  await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', testPassword);
  const roleAccounts = [];
  for (const role of ['sales', 'admin', 'network', 'superadmin']) {
    await signOut(auth);
    const email = 'kyc-' + role + '-' + suffix + '@ronda.test';
    const account = await createUserWithEmailAndPassword(auth, email, testPassword);
    roleAccounts.push({ role, email, uid: account.user.uid });
  }
  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', testPassword);
  const profileRef = doc(db, 'users', uid);
  await setDoc(profileRef, {
    uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false,
    isPendingManualReview: true, kycStatus: 'pending_manual', kycReviewId: reviewRef.id
  });
  for (const account of roleAccounts) {
    await setDoc(doc(db, 'users', account.uid), {
      uid: account.uid, role: account.role, hasTicket: false, trustTier: 0, isVerified: false
    });
  }
  console.log('PASS: SuperAdmin can provision role fixtures for authorization matrix');

  for (const role of ['sales', 'admin', 'network']) {
    const account = roleAccounts.find((entry) => entry.role === role);
    await signOut(auth);
    await signInWithEmailAndPassword(auth, account.email, testPassword);
    await denied(() => getDoc(reviewRef));
    await denied(() => updateDoc(reviewRef, { status: 'rejected' }));
    await denied(() => deleteDoc(reviewRef));
    await denied(() => updateDoc(profileRef, { kycStatus: 'approved' }));
    console.log('PASS: ' + role + ' cannot read, resolve, delete reviews, or alter profile KYC state');
  }

  const superadmin = roleAccounts.find((entry) => entry.role === 'superadmin');
  await signOut(auth);
  await signInWithEmailAndPassword(auth, superadmin.email, testPassword);
  await runTransaction(db, async (transaction) => {
    const reviewSnapshot = await transaction.get(reviewRef);
    const profileSnapshot = await transaction.get(profileRef);
    assert.equal(reviewSnapshot.data().status, 'pending');
    assert.equal(profileSnapshot.data().kycStatus, 'pending_manual');
    transaction.update(reviewRef, {
      status: 'rejected', reviewedBy: superadmin.uid, reviewedAt: new Date().toISOString(),
      decisionReasonCode: 'documento_no_reconocido', reason: deleteField(), adminNotes: deleteField(),
      imageUrls: deleteField(), ocrText: deleteField(), ocrHits: deleteField(),
      reasonsForManual: deleteField(), userName: deleteField(), userEmail: deleteField(),
      registeredBirthDate: deleteField(), metrics: deleteField(), distance: deleteField(),
      threshold: deleteField(), baselineEar: deleteField(), minEarObserved: deleteField(),
      dropRatio: deleteField()
    });
    transaction.update(profileRef, {
      isPendingManualReview: false, kycStatus: 'rejected', kycReviewId: deleteField()
    });
  });
  const resolvedReview = (await getDoc(reviewRef)).data();
  assert.equal(resolvedReview.status, 'rejected');
  assert.equal(resolvedReview.reviewedBy, superadmin.uid);
  assert.equal(resolvedReview.decisionReasonCode, 'documento_no_reconocido');
  for (const field of ['reason', 'adminNotes', 'imageUrls', 'ocrText', 'ocrHits', 'reasonsForManual', 'userName', 'userEmail', 'registeredBirthDate', 'metrics', 'distance', 'threshold', 'baselineEar', 'minEarObserved', 'dropRatio']) {
    assert.equal(field in resolvedReview, false, 'resolved review retains sensitive field: ' + field);
  }
  assert.equal((await getDoc(profileRef)).data().kycStatus, 'rejected');
  console.log('PASS: SuperAdmin can reject transactionally and purge identity and biometric evidence');

  await signOut(auth);
  await signInWithEmailAndPassword(auth, clientEmail, clientPassword);
  await denied(() => updateDoc(profileRef, {
    isPendingManualReview: false, kycStatus: 'unverified', kycReviewId: deleteField()
  }));
  const approvalRef = doc(db, 'kycReviews', 'emulator-approve-' + suffix);
  await setDoc(approvalRef, {
    uid, userId: uid, reason: 'emulator_approval_test', status: 'pending',
    imageUrls: images, ocrText: 'OCR aprobación', userName: 'Usuario aprobación',
    metrics: { livenessPassed: true }, createdAt: new Date().toISOString()
  });
  await updateDoc(profileRef, {
    isPendingManualReview: true, kycStatus: 'pending_manual', kycReviewId: approvalRef.id
  });
  console.log('PASS: client cannot self-clear a KYC decision and can only link own pending case');

  await signOut(auth);
  await signInWithEmailAndPassword(auth, superadmin.email, testPassword);
  await runTransaction(db, async (transaction) => {
    const reviewSnapshot = await transaction.get(approvalRef);
    const profileSnapshot = await transaction.get(profileRef);
    assert.equal(reviewSnapshot.data().status, 'pending');
    assert.equal(profileSnapshot.data().kycStatus, 'pending_manual');
    transaction.update(profileRef, {
      trustTier: 2, isVerified: true, isPendingManualReview: false,
      kycStatus: 'approved', kycReviewId: deleteField(),
      verifications: { identity: { method: 'manual_admin', reviewerUid: superadmin.uid } }
    });
    transaction.update(approvalRef, {
      status: 'approved', reviewedBy: superadmin.uid, reviewedAt: new Date().toISOString(),
      reason: deleteField(), imageUrls: deleteField(), ocrText: deleteField(),
      userName: deleteField(), metrics: deleteField()
    });
  });
  const approvedReview = (await getDoc(approvalRef)).data();
  assert.equal(approvedReview.status, 'approved');
  assert.equal(approvedReview.reviewedBy, superadmin.uid);
  for (const field of ['reason', 'imageUrls', 'ocrText', 'userName', 'metrics']) {
    assert.equal(field in approvedReview, false, 'approved review retains sensitive field: ' + field);
  }
  const approvedProfile = (await getDoc(profileRef)).data();
  assert.equal(approvedProfile.trustTier, 2);
  assert.equal(approvedProfile.isVerified, true);
  console.log('PASS: SuperAdmin can approve transactionally and purge identity and biometric evidence');

  await deleteDoc(reviewRef);
  console.log('PASS: SuperAdmin can delete a resolved KYC review');
} finally {
  try { await signOut(auth); } catch {}
  await deleteApp(app);
}
