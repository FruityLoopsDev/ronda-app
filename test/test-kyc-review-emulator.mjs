import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc, runTransaction, deleteField, deleteDoc } from 'firebase/firestore';

// This suite runs only in the Firebase Emulator Suite with a demo project.
const projectId = 'demo-ronda-kyc';
const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8081);

const unique = Date.now().toString();
const denied = (operation) => assert.rejects(operation, /permission-denied|insufficient permissions/i);
const validImages = {
  selfie: 'data:image/jpeg;base64,AA==',
  docFront: 'data:image/jpeg;base64,AA=='
};

try {
  const { user } = await signInAnonymously(auth);
  const uid = user.uid;
  const profileRef = doc(db, 'users', uid);
  await setDoc(profileRef, { uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false });

  // A user cannot self-flag as manual review without a real linked pending queue document.
  await denied(() => updateDoc(profileRef, {
    isPendingManualReview: true,
    kycStatus: 'pending_manual',
    kycReviewId: 'missing-review'
  }));
  console.log('PASS: client cannot self-set pending manual review without a linked case');

  // Review creation requires image evidence and bounded data URLs.
  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_missing_images_${unique}`), {
    uid, userId: uid, reason: 'missing_images', status: 'pending',
    metrics: { livenessPassed: false }
  }));
  console.log('PASS: review cannot be created without selfie and document evidence');

  const oversized = 'data:image/jpeg;base64,' + 'A'.repeat(350001);
  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_oversized_${unique}`), {
    uid, userId: uid, reason: 'oversized_image', status: 'pending',
    metrics: { livenessPassed: false },
    imageUrls: { selfie: oversized, docFront: validImages.docFront }
  }));
  console.log('PASS: Firestore rules reject oversized KYC images');

  const reviewRef = doc(db, 'kycReviews', `emulator_own_${unique}`);
  await setDoc(reviewRef, {
    uid, userId: uid, reason: 'emulator_auth_rule_test', status: 'pending',
    metrics: { livenessPassed: false, faceDistance: 0.42, ocrExtractedNumber: '123456789' }, imageUrls: validImages,
    ocrText: 'texto OCR de prueba', ocrHits: ['nombre_detectado'], reasonsForManual: ['coincidencia_dudosa'],
    userName: 'Usuario de prueba', userEmail: 'kyc-test@ronda.test', registeredBirthDate: '1990-01-01',
    distance: 0.42, threshold: 0.6, baselineEar: 0.3, minEarObserved: 0.2, dropRatio: 0.33,
    createdAt: new Date().toISOString()
  });
  console.log('PASS: authenticated user can create own pending review with bounded evidence');

  await updateDoc(profileRef, {
    isPendingManualReview: true,
    kycStatus: 'pending_manual',
    kycReviewId: reviewRef.id
  });
  const profileSnapshot = await getDoc(profileRef);
  assert.equal(profileSnapshot.data().isPendingManualReview, true);
  assert.equal(profileSnapshot.data().kycStatus, 'pending_manual');
  assert.equal(profileSnapshot.data().kycReviewId, reviewRef.id);
  console.log('PASS: profile pending flag requires and accepts a linked own pending review');

  await denied(() => updateDoc(profileRef, { kycStatus: 'approved' }));
  console.log('PASS: client cannot self-approve profile KYC');

  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_mismatch_${unique}`), {
    uid, userId: 'different-user', reason: 'user_id_mismatch', status: 'pending',
    metrics: { livenessPassed: false }, imageUrls: validImages
  }));
  console.log('PASS: authenticated client cannot create a review for another UID');

  await denied(() => getDoc(reviewRef));
  console.log('PASS: regular client cannot read the staff-only review queue');
  await denied(() => updateDoc(reviewRef, { status: 'approved' }));
  console.log('PASS: regular client cannot approve or change its queued review');

  // Solo el correo maestro SuperAdmin puede aprobar/rechazar; las decisiones son transaccionales.
  await signOut(auth);
  const masterCredential = await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  const masterUid = masterCredential.user.uid;

  // KYC evidence is confidential: operational staff cannot read, decide, or delete cases.
  for (const role of ['sales', 'admin', 'network']) {
    const email = `kyc-${role}-${unique}@ronda.test`;
    await signOut(auth);
    const staffCredential = await createUserWithEmailAndPassword(auth, email, 'KycEmulator!2026');
    const staffUid = staffCredential.user.uid;
    await signOut(auth);
    await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
    await setDoc(doc(db, 'users', staffUid), {
      uid: staffUid, role, hasTicket: false, trustTier: 0, isVerified: false
    });
    await signOut(auth);
    await signInWithEmailAndPassword(auth, email, 'KycEmulator!2026');
    await denied(() => getDoc(reviewRef));
    await denied(() => updateDoc(reviewRef, { status: 'approved', reviewedBy: staffUid }));
    await denied(() => deleteDoc(reviewRef));
    console.log(`PASS: ${role} cannot read KYC evidence, approve, reject, or delete reviews`);
  }

  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  await runTransaction(db, async (transaction) => {
    const userSnap = await transaction.get(profileRef);
    const reviewSnap = await transaction.get(reviewRef);
    assert.equal(userSnap.exists(), true);
    assert.equal(reviewSnap.data().status, 'pending');
    transaction.update(profileRef, {
      trustTier: 2, isVerified: true, isPendingManualReview: false,
      kycStatus: 'approved', kycReviewId: deleteField(),
      verifications: { identity: { method: 'manual_admin', reviewerUid: masterUid } }
    });
    transaction.update(reviewRef, {
      status: 'approved', reviewedBy: masterUid, reviewedAt: new Date().toISOString(),
      imageUrls: deleteField(), metrics: deleteField(),
      ocrText: deleteField(), ocrHits: deleteField(), reasonsForManual: deleteField(),
      userName: deleteField(), userEmail: deleteField(), registeredBirthDate: deleteField(),
      distance: deleteField(), threshold: deleteField(), baselineEar: deleteField(),
      minEarObserved: deleteField(), dropRatio: deleteField()
    });
  });
  const approvedReview = (await getDoc(reviewRef)).data();
  const approvedProfile = (await getDoc(profileRef)).data();
  assert.equal(approvedReview.status, 'approved');
  assert.equal(approvedReview.reviewedBy, masterUid);
  for (const field of ['imageUrls', 'metrics', 'ocrText', 'ocrHits', 'reasonsForManual', 'userName', 'userEmail', 'registeredBirthDate', 'distance', 'threshold', 'baselineEar', 'minEarObserved', 'dropRatio']) {
    assert.equal(field in approvedReview, false, `approved review retains sensitive field: ${field}`);
  }
  assert.equal(approvedProfile.trustTier, 2);
  assert.equal(approvedProfile.isVerified, true);
  console.log('PASS: SuperAdmin approval transaction elevates profile, records reviewer, and purges evidence');

  await signOut(auth);
  const rejectOwner = (await signInAnonymously(auth)).user;
  const rejectProfileRef = doc(db, 'users', rejectOwner.uid);
  const rejectReviewRef = doc(db, 'kycReviews', `emulator_reject_${unique}`);
  await setDoc(rejectProfileRef, { uid: rejectOwner.uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false });
  await setDoc(rejectReviewRef, {
    uid: rejectOwner.uid, userId: rejectOwner.uid, reason: 'admin_rejection_test',
    status: 'pending', imageUrls: validImages,
    metrics: { livenessPassed: false, faceDistance: 0.51, ocrExtractedNumber: '987654321' },
    ocrText: 'texto OCR rechazo', ocrHits: ['documento_ilegible'], reasonsForManual: ['documento_no_reconocido'],
    userName: 'Usuario rechazo', userEmail: 'reject-test@ronda.test', registeredBirthDate: '1988-02-02',
    distance: 0.51, threshold: 0.6, baselineEar: 0.31, minEarObserved: 0.19, dropRatio: 0.39
  });
  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  await runTransaction(db, async (transaction) => {
    const userSnap = await transaction.get(rejectProfileRef);
    const reviewSnap = await transaction.get(rejectReviewRef);
    assert.equal(userSnap.exists(), true);
    assert.equal(reviewSnap.data().status, 'pending');
    transaction.update(rejectReviewRef, {
      status: 'rejected', reviewedBy: masterUid, reviewedAt: new Date().toISOString(),
      adminNotes: 'documento_no_reconocido', imageUrls: deleteField(), metrics: deleteField()
    });
    transaction.update(rejectProfileRef, {
      isPendingManualReview: false, kycStatus: 'rejected', kycReviewId: deleteField()
    });
  });
  const rejectedReview = (await getDoc(rejectReviewRef)).data();
  const rejectedProfile = (await getDoc(rejectProfileRef)).data();
  assert.equal(rejectedReview.status, 'rejected');
  assert.equal(rejectedReview.reviewedBy, masterUid);
  for (const field of ['imageUrls', 'metrics', 'ocrText', 'ocrHits', 'reasonsForManual', 'userName', 'userEmail', 'registeredBirthDate', 'distance', 'threshold', 'baselineEar', 'minEarObserved', 'dropRatio']) {
    assert.equal(field in rejectedReview, false, `rejected review retains sensitive field: ${field}`);
  }
  assert.equal(rejectedProfile.kycStatus, 'rejected');
  console.log('PASS: SuperAdmin rejection transaction clears pending state, records audit, and purges evidence');

  await signOut(auth);
  const freshUser = (await signInAnonymously(auth)).user;
  await denied(() => setDoc(doc(db, 'users', freshUser.uid), {
    uid: freshUser.uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false,
    isPendingManualReview: true, kycStatus: 'pending_manual'
  }));
  console.log('PASS: client cannot create a profile already marked manual-review pending');
  await signOut(auth);
  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_unauth_${unique}`), {
    uid: 'no-auth', userId: 'no-auth', reason: 'unauthenticated', status: 'pending',
    metrics: { livenessPassed: false }, imageUrls: validImages
  }));
  console.log('PASS: unauthenticated client cannot create a review');
} finally {
  try { await signOut(auth); } catch {}
  await deleteApp(app);
}
