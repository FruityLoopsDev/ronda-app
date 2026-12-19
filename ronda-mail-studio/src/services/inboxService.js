import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  writeBatch,
  addDoc,
  Timestamp,
} from 'firebase/firestore';
import { db } from './firebaseAuth';

const INBOX_COLLECTION = 'inbox_emails';

function normalizeReceivedAt(raw) {
  if (!raw) return new Date().toISOString();
  if (typeof raw === 'string') return raw;
  if (typeof raw?.toDate === 'function') return raw.toDate().toISOString();
  if (raw instanceof Date) return raw.toISOString();
  return new Date().toISOString();
}

export function subscribeInboxEmails(onData, onError) {
  const q = query(
    collection(db, INBOX_COLLECTION),
    orderBy('receivedAt', 'desc'),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((snap) => {
        const d = snap.data() || {};
        return {
          id: snap.id,
          from: d.from || 'desconocido@externo.com',
          fromName: d.fromName || '',
          to: d.to || 'hola@ronda.uno',
          subject: d.subject || '(Sin asunto)',
          snippet: d.snippet || (d.textBody || '').slice(0, 160),
          textBody: d.textBody || '',
          htmlBody: d.htmlBody || '',
          read: Boolean(d.read),
          source: d.source || 'cloudflare-email-routing',
          receivedAt: normalizeReceivedAt(d.receivedAt),
        };
      });
      onData(items);
    },
    (err) => {
      console.error('[InboxService] Error escuchando inbox_emails:', err);
      onError?.(err);
    }
  );
}

export async function setInboxEmailRead(id, read = true) {
  if (!id) return;
  await updateDoc(doc(db, INBOX_COLLECTION, id), { read: Boolean(read) });
}

export async function deleteInboxEmail(id) {
  if (!id) return;
  await deleteDoc(doc(db, INBOX_COLLECTION, id));
}

export async function deleteInboxEmails(ids = []) {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (!uniqueIds.length) return;
  const batch = writeBatch(db);
  for (const id of uniqueIds) {
    batch.delete(doc(db, INBOX_COLLECTION, id));
  }
  await batch.commit();
}

export async function createSimulatedInboxEmail({
  from = 'invitado@ejemplo.com',
  fromName = 'Camila Rojas',
  to = 'hola@ronda.uno',
  subject = 'Consulta sobre la próxima noche RONDA en Chapinero',
  textBody = 'Hola equipo RONDA,\n\nMe interesa participar en la edición de este jueves. ¿Todavía tienen cupos disponibles y cuál es el dress code sugerido?\n\n¡Gracias!',
} = {}) {
  await addDoc(collection(db, INBOX_COLLECTION), {
    from,
    fromName,
    to,
    subject,
    snippet: textBody.slice(0, 160),
    textBody,
    htmlBody: '',
    read: false,
    source: 'simulator-local',
    receivedAt: Timestamp.now(),
  });
}
