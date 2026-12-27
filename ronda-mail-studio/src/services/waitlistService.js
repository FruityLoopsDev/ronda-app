import { collection, getDocs, onSnapshot } from 'firebase/firestore';
import { db } from './firebaseAuth';
import { isValidEmail } from './mailerApi';

function normalizeStage(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('vip')) return 'vip';
  if (s.includes('convert') || s.includes('asist')) return 'asistente';
  if (s.includes('notif')) return 'notificado';
  if (s.includes('archiv')) return 'archivado';
  return 'waitlist';
}

function mapWaitlistDoc(snap, collectionName) {
  const d = snap.data() || {};
  const email = String(d.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) return null;

  const preferredZones = Array.isArray(d.preferredZones)
    ? d.preferredZones.filter(Boolean).join(', ')
    : '';
  const city = String(d.interestZone || preferredZones || 'Bogotá').trim() || 'Bogotá';

  const notesParts = [];
  if (d.linkedin) notesParts.push(`LinkedIn: ${d.linkedin}`);
  if (d.otherPreferredZone) notesParts.push(`Otra zona: ${d.otherPreferredZone}`);
  if (d.source) notesParts.push(`Origen: ${d.source}`);

  return {
    id: `${collectionName}_${snap.id}`,
    name: String(d.name || '').trim() || email.split('@')[0],
    email,
    phone: String(d.whatsapp || d.phone || '').trim(),
    stage: normalizeStage(d.status || 'waiting'),
    city,
    source: collectionName,
    notes: notesParts.join(' · '),
    createdAt: d.createdAt || new Date().toISOString(),
  };
}

function mergeByEmail(lists) {
  const byEmail = new Map();
  for (const list of lists) {
    for (const item of list) {
      if (!item) continue;
      const existing = byEmail.get(item.email);
      if (!existing || String(item.createdAt || '') > String(existing.createdAt || '')) {
        byEmail.set(item.email, item);
      }
    }
  }
  return Array.from(byEmail.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

/**
 * Fetches both `waitlist` and `landing_waitlist` from Firestore
 * (same collections managed by SuperAdmin → Lista de Espera).
 */
export async function fetchSuperAdminWaitlist() {
  const [wlSnap, lwlSnap] = await Promise.all([
    getDocs(collection(db, 'waitlist')),
    getDocs(collection(db, 'landing_waitlist')),
  ]);
  const wl = wlSnap.docs.map((s) => mapWaitlistDoc(s, 'waitlist'));
  const lwl = lwlSnap.docs.map((s) => mapWaitlistDoc(s, 'landing_waitlist'));
  return mergeByEmail([wl, lwl]);
}

/**
 * Subscribes in real time to both `waitlist` and `landing_waitlist`.
 */
export function subscribeSuperAdminWaitlist(onData, onError) {
  let wlList = [];
  let lwlList = [];
  const emit = () => onData(mergeByEmail([wlList, lwlList]));

  const unsubWl = onSnapshot(
    collection(db, 'waitlist'),
    (snap) => {
      wlList = snap.docs.map((s) => mapWaitlistDoc(s, 'waitlist'));
      emit();
    },
    (err) => {
      console.error('[WaitlistService] Error escuchando waitlist:', err);
      onError?.(err);
    }
  );

  const unsubLwl = onSnapshot(
    collection(db, 'landing_waitlist'),
    (snap) => {
      lwlList = snap.docs.map((s) => mapWaitlistDoc(s, 'landing_waitlist'));
      emit();
    },
    (err) => {
      console.error('[WaitlistService] Error escuchando landing_waitlist:', err);
      onError?.(err);
    }
  );

  return () => {
    unsubWl();
    unsubLwl();
  };
}
