import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc, runTransaction, deleteField, deleteDoc } from 'firebase/firestore';
import { applyKycDecision } from '../src/kyc-review-decision.js';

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

  // Crear maestro SuperAdmin con email verificado (manejo idempotente de email-already-in-use)
  await signOut(auth);
  const authAdminUrl = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
  const adminHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
  const lookupRes = await fetch(`${authAdminUrl}/accounts:lookup`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email: ['cesar@ronda.uno'] })
  });
  if (lookupRes.ok) {
    const lookupData = await lookupRes.json();
    const existingUid = lookupData?.users?.[0]?.localId;
    if (existingUid) {
      await fetch(`${authAdminUrl}/accounts:delete`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ localId: existingUid })
      });
    }
  }
  let masterUid;
  let createMasterRes = await fetch(`${authAdminUrl}/accounts`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email: 'cesar@ronda.uno', password: 'KycEmulator!2026', emailVerified: true })
  });
  if (!createMasterRes.ok) {
    const errorData = await createMasterRes.json();
    // Si el usuario ya existe (email-already-in-use), intentar sign in directamente
    if (errorData.error?.message === 'EMAIL_EXISTS') {
      const masterCredential = await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
      masterUid = masterCredential.user.uid;
      console.log('PASS: master usuario existente recuperado por signIn');
    } else {
      throw new Error(`No se pudo crear maestro SuperAdmin: ${JSON.stringify(errorData)}`);
    }
  } else {
    const masterCredential = await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
    masterUid = masterCredential.user.uid;
    console.log('PASS: master SuperAdmin verificado creado');
  }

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
  await applyKycDecision(db, { reviewId: reviewRef.id, userId: uid, reviewerUid: masterUid, decision: 'approved' });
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
  await applyKycDecision(db, { reviewId: rejectReviewRef.id, userId: rejectOwner.uid, reviewerUid: masterUid, decision: 'rejected', adminNotes: 'documento_no_reconocido' });
  const rejectedReview = (await getDoc(rejectReviewRef)).data();
  const rejectedProfile = (await getDoc(rejectProfileRef)).data();
  assert.equal(rejectedReview.status, 'rejected');
  assert.equal(rejectedReview.reviewedBy, masterUid);
  for (const field of ['imageUrls', 'metrics', 'ocrText', 'ocrHits', 'reasonsForManual', 'userName', 'userEmail', 'registeredBirthDate', 'distance', 'threshold', 'baselineEar', 'minEarObserved', 'dropRatio']) {
    assert.equal(field in rejectedReview, false, `rejected review retains sensitive field: ${field}`);
  }
  assert.equal(rejectedProfile.kycStatus, 'rejected');
  console.log('PASS: SuperAdmin rejection transaction clears pending state, records audit, and purges evidence');

  // Competing decisions against one pending case must serialize to one winner.
  // Seed the case as its owner: client-side Firestore rules forbid staff-created reviews.
  await signOut(auth);
  const raceOwner = (await createUserWithEmailAndPassword(auth, `kyc-race-${unique}@ronda.test`, 'KycEmulator!2026')).user;
  const raceProfileRef = doc(db, 'users', raceOwner.uid);
  const raceReviewRef = doc(db, 'kycReviews', `emulator_race_${unique}`);
  await setDoc(raceProfileRef, {
    uid: raceOwner.uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false
  });
  await setDoc(raceReviewRef, {
    uid: raceOwner.uid, userId: raceOwner.uid, reason: 'concurrent_decision_test',
    status: 'pending', imageUrls: validImages,
    metrics: { livenessPassed: false }
  });
  await updateDoc(raceProfileRef, {
    isPendingManualReview: true, kycStatus: 'pending_manual', kycReviewId: raceReviewRef.id
  });

  // Only after valid owner-side seeding do we authenticate as SuperAdmin.
  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  const competing = await Promise.allSettled([
    applyKycDecision(db, { reviewId: raceReviewRef.id, userId: raceOwner.uid, reviewerUid: masterUid, decision: 'approved' }),
    applyKycDecision(db, { reviewId: raceReviewRef.id, userId: raceOwner.uid, reviewerUid: masterUid, decision: 'rejected', adminNotes: 'race-test' })
  ]);
  assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1, 'exactly one concurrent staff decision must commit');
  assert.equal(competing.filter((result) => result.status === 'rejected').length, 1, 'the competing staff decision must fail');
  const raceReview = (await getDoc(raceReviewRef)).data();
  const raceProfile = (await getDoc(raceProfileRef)).data();
  assert.ok(['approved', 'rejected'].includes(raceReview.status));
  assert.equal(raceProfile.kycStatus, raceReview.status, 'profile and review must share the winning decision');
  assert.equal(raceProfile.isPendingManualReview, false);
  assert.equal('kycReviewId' in raceProfile, false);
  console.log('PASS: concurrent staff approve/reject has one winner and keeps profile synchronized');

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

  // Orphaned kycReviews purge after account deletion (Ley 1581 right to erasure)
  const orphanOwner = (await createUserWithEmailAndPassword(auth, `kyc-orphan-${unique}@ronda.test`, 'KycEmulator!2026')).user;
  const orphanProfileRef = doc(db, 'users', orphanOwner.uid);
  const orphanReviewRef = doc(db, 'kycReviews', `emulator_orphan_${unique}`);
  await setDoc(orphanProfileRef, { uid: orphanOwner.uid, role: 'client', hasTicket: false, trustTier: 0, isVerified: false });
  await setDoc(orphanReviewRef, {
    uid: orphanOwner.uid, userId: orphanOwner.uid, reason: 'orphan_purge_test', status: 'pending',
    imageUrls: validImages, consentAcceptedAt: new Date().toISOString(), consentVersion: '2026-12-v2.4'
  });
  await deleteDoc(orphanProfileRef);
  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  await assert.rejects(
    () => applyKycDecision(db, { reviewId: orphanReviewRef.id, userId: orphanOwner.uid, reviewerUid: masterUid, decision: 'approved' }),
    /no existe/i
  );
  await applyKycDecision(db, { reviewId: orphanReviewRef.id, userId: orphanOwner.uid, reviewerUid: masterUid, decision: 'rejected', adminNotes: 'account_deleted_purge' });
  const purgedOrphan = (await getDoc(orphanReviewRef)).data();
  assert.equal(purgedOrphan.status, 'rejected');
  assert.equal('imageUrls' in purgedOrphan, false);
  assert.equal(purgedOrphan.consentVersion, '2026-12-v2.4');
  console.log('PASS: orphaned kycReviews case can be rejected and purged after user deletion while keeping consent audit');

  // Public waitlist and B2B leads consent metadata accepted by Firestore rules
  await signOut(auth);
  await setDoc(doc(db, 'waitlist', `wl_${unique}`), {
    name: 'Titular Waitlist', linkedin: '', whatsapp: '3001234567', email: 'wl@ronda.test',
    source: 'landing_modal', consentAcceptedAt: new Date().toISOString(), consentVersion: '2026-12-v2.4',
    createdAt: new Date().toISOString()
  });
  await setDoc(doc(db, 'leads', `lead_${unique}`), {
    id: `lead_${unique}`, name: 'Bar Prueba', zone: 'Zona G', phone: '3101234567',
    status: 'lead', source: 'Landing B2B', notes: 'Origen: CTA Final',
    consentAcceptedAt: new Date().toISOString(), consentVersion: '2026-12-v2.4',
    createdAt: new Date().toISOString(), sales_uid: 'unassigned'
  });
  console.log('PASS: public waitlist and Landing B2B leads accept consentAcceptedAt and consentVersion');
} finally {
  try { await signOut(auth); } catch {}
  await deleteApp(app);
}
