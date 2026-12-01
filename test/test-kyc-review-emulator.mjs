import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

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
    metrics: { livenessPassed: false }, imageUrls: validImages,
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

  // Solo SuperAdmin puede resolver casos; el correo maestro se valida por token Auth.
  const { createUserWithEmailAndPassword } = await import('firebase/auth');
  const masterCredential = await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  const masterUid = masterCredential.user.uid;
  const approveUserRef = doc(db, 'users', `kyc_approve_target_${unique}`);
  const approveReviewRef = doc(db, 'kycReviews', `kyc_approve_case_${unique}`);
  // El usuario de prueba crea su propio perfil/caso antes de la decisión staff.
  await signOut(auth);
  const approveOwner = (await signInAnonymously(auth)).user;
  await setDoc(approveUserRef, { uid: approveUserRef.id, role: 'client', hasTicket: false, trustTier: 0, isVerified: false });
  await setDoc(approveReviewRef, { uid: approveOwner.uid, userId: approveUserRef.id, reason: 'admin_approval_test', status: 'pending', imageUrls: validImages, metrics: { livenessPassed: false } });
  await signOut(auth);
  await signInAnonymously(auth);
  await denied(() => updateDoc(approveReviewRef, { status: 'approved' }));
  console.log('PASS: ordinary client cannot resolve a KYC review');
  await signOut(auth);
  // Se vuelve a autenticar el correo maestro para ejercer la decisión privilegiada.
  const { signInWithEmailAndPassword } = await import('firebase/auth');
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  await updateDoc(approveReviewRef, { status: 'approved', reviewedBy: auth.currentUser.uid, reviewedAt: new Date().toISOString(), imageUrls: null, metrics: null });
  const approvedReview = (await getDoc(approveReviewRef)).data();
  assert.equal(approvedReview.status, 'approved');
  assert.equal(approvedReview.reviewedBy, masterUid);
  console.log('PASS: master SuperAdmin can resolve a KYC review and preserve reviewer audit');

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
