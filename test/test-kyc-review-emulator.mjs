import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc } from 'firebase/firestore';

// This suite must run only inside the Firebase Emulator Suite (demo project).
const projectId = 'demo-ronda-kyc';
const app = initializeApp({
  apiKey: 'demo-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId
});
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8080);

const unique = Date.now().toString();
const denied = (operation) => assert.rejects(operation, /permission-denied|insufficient permissions/i);

try {
  const { user } = await signInAnonymously(auth);
  const uid = user.uid;
  const reviewId = `emulator_own_${unique}`;
  const reviewRef = doc(db, 'kycReviews', reviewId);

  await setDoc(reviewRef, {
    uid,
    userId: uid,
    reason: 'emulator_auth_rule_test',
    status: 'pending',
    createdAt: new Date().toISOString()
  });
  console.log('PASS: authenticated user can create own pending review');

  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_mismatch_${unique}`), {
    uid,
    userId: 'different-user',
    reason: 'user_id_mismatch',
    status: 'pending'
  }));
  console.log('PASS: authenticated user cannot create a review for another UID');

  await denied(() => getDoc(reviewRef));
  console.log('PASS: regular user cannot read staff-only review queue');

  await signOut(auth);
  await denied(() => setDoc(doc(db, 'kycReviews', `emulator_unauth_${unique}`), {
    userId: 'no-auth',
    reason: 'unauthenticated',
    status: 'pending'
  }));
  console.log('PASS: unauthenticated client cannot create a review');
} finally {
  try { await signOut(auth); } catch {}
  await app.delete();
}
