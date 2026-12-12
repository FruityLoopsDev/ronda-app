import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInAnonymously, sendEmailVerification } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, collection, updateDoc, Timestamp } from 'firebase/firestore';

const projectId = 'ronda-uno';
// Load current firestore.rules directly into the Firestore Emulator for this test project
const rulesRes = await fetch(`http://127.0.0.1:8081/emulator/v1/projects/${projectId}:securityRules`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    rules: {
      files: [{ name: 'firestore.rules', content: fs.readFileSync('firestore.rules', 'utf8') }]
    }
  })
});
assert.equal(rulesRes.ok, true, 'Failed to load firestore.rules into Firestore Emulator');

const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8081);

const authAdminUrl = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
const adminHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
const denied = (op) => assert.rejects(op, /permission-denied|insufficient permissions/i);

async function recreateAuthUser(email, password, emailVerified) {
  const lookupRes = await fetch(`${authAdminUrl}/accounts:lookup`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email: [email] })
  });
  if (lookupRes.ok) {
    const data = await lookupRes.json();
    const uid = data?.users?.[0]?.localId;
    if (uid) {
      await fetch(`${authAdminUrl}/accounts:delete`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ localId: uid })
      });
    }
  }
  const createRes = await fetch(`${authAdminUrl}/accounts`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email, password, emailVerified })
  });
  assert.equal(createRes.ok, true, `Failed to create ${email} in Auth emulator`);
  const created = await createRes.json();
  return created.localId;
}

try {
  const unique = Date.now().toString();

  // 1. P0-SEC-1: cesar@ronda.uno without email_verified CANNOT act as Master SuperAdmin
  let unverifiedCred;
  try {
    unverifiedCred = await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
  } catch (err) {
    if (err?.code === 'auth/email-already-in-use') {
      const existing = await signInWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
      await existing.user.delete();
      unverifiedCred = await createUserWithEmailAndPassword(auth, 'cesar@ronda.uno', 'KycEmulator!2026');
    } else {
      throw err;
    }
  }
  assert.equal(unverifiedCred.user.emailVerified, false, 'Expected emailVerified=false');
  await denied(() => setDoc(doc(db, 'invest_tokens', `tok-unverified-${unique}`), { token: `tok-unverified-${unique}`, active: true }));
  await denied(() => getDocs(collection(db, 'invest_tokens_private')));
  console.log('PASS [P0-SEC-1]: unverified cesar@ronda.uno is denied SuperAdmin privileges');

  // With email_verified: true, cesar@ronda.uno IS Master SuperAdmin
  await signOut(auth);
  const clearRes = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
  assert.equal(clearRes.ok, true, 'Failed to clear Auth emulator accounts');
  const createVerifiedRes = await fetch(`${authAdminUrl}/accounts`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email: 'cesar@ronda.uno', password: 'KycEmulator!2026', emailVerified: true })
  });
  assert.equal(createVerifiedRes.ok, true, `Failed to create verified cesar@ronda.uno: ${createVerifiedRes.status} ${await createVerifiedRes.text()}`);
  const appVerified = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `verified-app-${unique}`);
  const authVerified = getAuth(appVerified);
  const dbVerified = getFirestore(appVerified);
  connectAuthEmulator(authVerified, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(dbVerified, '127.0.0.1', 8081);
  const verifiedCred = await signInWithEmailAndPassword(authVerified, 'cesar@ronda.uno', 'KycEmulator!2026');
  await verifiedCred.user.getIdToken(true);
  const tokId = `rnd-a1-${unique}`;
  await setDoc(doc(dbVerified, 'invest_tokens', tokId), { token: tokId, name: 'Investor Test', role: 'investor', ring: 'A1', active: true });
  await setDoc(doc(dbVerified, 'invest_tokens_private', tokId), { token: tokId, phone: '3001234567', notes: 'Privado' });
  await deleteApp(appVerified);
  console.log('PASS [P0-SEC-1]: verified cesar@ronda.uno is granted SuperAdmin privileges');

  // 2. P0-SEC-2: /invest_tokens denies list without SuperAdmin; /invest_tokens_private denies get & list
  await signOut(auth);
  const clientUser = (await signInAnonymously(auth)).user;
  const uidA = clientUser.uid;
  const tokSnap = await getDoc(doc(db, 'invest_tokens', tokId));
  assert.equal(tokSnap.exists(), true);
  assert.equal('phone' in tokSnap.data(), false);
  assert.equal('notes' in tokSnap.data(), false);
  await denied(() => getDocs(collection(db, 'invest_tokens')));
  await denied(() => getDoc(doc(db, 'invest_tokens_private', tokId)));
  await denied(() => getDocs(collection(db, 'invest_tokens_private')));
  console.log('PASS [P0-SEC-2]: invest_tokens denies list & invest_tokens_private denies all non-SuperAdmin reads');

  // 3. S-7: /chats enforces 2 participants, <= 72h TTL, and immutable participants/id/eventId/createdAt
  const nowMs = Date.now();
  const validExp = Timestamp.fromMillis(nowMs + 24 * 60 * 60 * 1000);
  const tooLongExp = Timestamp.fromMillis(nowMs + 80 * 60 * 60 * 1000);
  const uidB = `other-${unique}`;

  await denied(() => setDoc(doc(db, 'chats', `chat_bad_count_${unique}`), {
    participants: [uidA, uidB, 'extra-uid'],
    expiresAt: validExp
  }));
  await denied(() => setDoc(doc(db, 'chats', `chat_bad_ttl_${unique}`), {
    participants: [uidA, uidB],
    expiresAt: tooLongExp
  }));

  const validChatRef = doc(db, 'chats', `chat_ok_${unique}`);
  await setDoc(validChatRef, {
    id: `chat_ok_${unique}`,
    eventId: 'evt-1',
    participants: [uidA, uidB],
    createdAt: Timestamp.fromMillis(nowMs),
    expiresAt: validExp
  });
  await denied(() => updateDoc(validChatRef, { participants: [uidA, 'hijack-uid'] }));
  await denied(() => updateDoc(validChatRef, { eventId: 'evt-other' }));
  await updateDoc(validChatRef, { lastMessage: 'Hola, nos vemos a las 8pm' });
  console.log('PASS [S-7]: chats enforces 2 participants, <=72h TTL, and immutable metadata');

  // 4. P0-SEC-3: /leads public B2B whitelist
  await signOut(auth);
  await denied(() => setDoc(doc(db, 'leads', `lead_bad_${unique}`), {
    id: `lead_bad_${unique}`,
    name: 'Bar Hack',
    zone: 'Zona G',
    phone: '3001112233',
    status: 'lead',
    source: 'Landing B2B',
    notes: 'Test',
    createdAt: new Date().toISOString(),
    sales_uid: 'hijacked-sales-uid'
  }));
  await setDoc(doc(db, 'leads', `lead_ok_${unique}`), {
    id: `lead_ok_${unique}`,
    name: 'Bar Valido',
    zone: 'Zona G',
    phone: '3001112233',
    status: 'lead',
    source: 'Landing B2B',
    notes: 'Proyeccion OK',
    createdAt: new Date().toISOString(),
    sales_uid: 'unassigned'
  });
  console.log('PASS [P0-SEC-3]: leads public B2B whitelist enforced');
} finally {
  await deleteApp(app);
}
