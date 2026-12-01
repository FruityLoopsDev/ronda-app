import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInAnonymously, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';

const projectId = 'demo-ronda-main';
const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8081);
const id = Date.now().toString();

try {
  // El email maestro obtiene isSuperAdmin en las reglas de main.
  await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', 'MainBaseline!2026');
  await signOut(auth);

  // Crear una cuenta staff ordinaria.
  const staff = (await createUserWithEmailAndPassword(auth, `sales-${id}@ronda.test`, 'MainBaseline!2026')).user;
  const staffUid = staff.uid;
  await signOut(auth);

  // Solo el SuperAdmin puede asignar el rol staff.
  await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'MainBaseline!2026');
  await setDoc(doc(db, 'users', staffUid), {
    uid: staffUid, role: 'sales', hasTicket: false, trustTier: 0, isVerified: false
  });
  await signOut(auth);

  // Un cliente crea un caso pendiente y un usuario con rol sales intenta resolverlo.
  const owner = (await signInAnonymously(auth)).user;
  const reviewRef = doc(db, 'kycReviews', `main_baseline_${id}`);
  await setDoc(reviewRef, { userId: owner.uid, status: 'pending' });
  await signOut(auth);
  await signInWithEmailAndPassword(auth, `sales-${id}@ronda.test`, 'MainBaseline!2026');
  await updateDoc(reviewRef, { status: 'approved', reviewedBy: staffUid });
  const review = (await getDoc(reviewRef)).data();
  assert.equal(review.status, 'approved');
  console.log('CONFIRMED BASELINE GAP: main allows a sales-role staff account to approve a KYC review; expected SuperAdmin-only decision control is absent.');
} finally {
  try { await signOut(auth); } catch {}
  await deleteApp(app);
}
