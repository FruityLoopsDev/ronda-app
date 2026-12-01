import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-ronda-kyc';
const app = initializeApp({ apiKey: 'demo-key', authDomain: projectId + '.firebaseapp.com', projectId });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8081);

const denied = (operation) => assert.rejects(operation, /permission-denied|insufficient permissions/i);
const uid = (await signInAnonymously(auth)).user.uid;
const suffix = Date.now().toString();
const reviewRef = doc(db, 'kycReviews', 'emulator-client-' + suffix);
const images = {
  selfie: 'data:image/jpeg;base64,AA==',
  docFront: 'data:image/jpeg;base64,AA=='
};

try {
  await setDoc(reviewRef, {
    uid, userId: uid, reason: 'emulator_owner_test', status: 'pending',
    imageUrls: images, createdAt: new Date().toISOString()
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
} finally {
  try { await signOut(auth); } catch {}
  await deleteApp(app);
}
