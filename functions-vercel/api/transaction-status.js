// api/transaction-status.js — Consulta el estado de una transacción de pago.
// Ruta: GET https://<proyecto>.vercel.app/api/transaction-status?reference=<reference>
//
// Contrato:
//   - Requiere `Authorization: Bearer <idToken>` (Firebase Auth).
//   - Query param: reference (la referencia de pago generada por el backend).
//   - Respuesta: { reference, status, amountInCents, currency, transactionId, paymentMethodType, ... }
//
// Seguridad:
//   - Solo el dueño de la intención de pago (uid) o superadmin puede consultarla.
//   - El estado proviene de Firestore (actualizado por el webhook de Wompi), nunca del cliente.
//
// Env requeridas:
//   - FIREBASE_SERVICE_ACCOUNT

const { initAdmin, requireAuth, ok, fail, cors } = require('./_lib');

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'GET') {
    return res.status(405).send('Method Not Allowed');
  }

  try {
    const authCtx = await requireAuth(req, res);
    if (!authCtx) return;

    const uid = authCtx.token.uid;
    const isSuperAdmin = (authCtx.user && authCtx.user.role === 'superadmin') || authCtx.token.uid === 'hVX2RL2xJhRFurJJsAgdyVIaDT53';
    const { reference } = req.query || {};

    if (!reference || typeof reference !== 'string') {
      const err = new Error('reference es requerido.');
      err.statusCode = 400;
      throw err;
    }

    const db = initAdmin().firestore();

    // Buscar la intención de pago por referencia.
    const intentRef = db.collection('payment_intents').doc(reference);
    const intentDoc = await intentRef.get();

    if (!intentDoc.exists) {
      return res.status(404).json({ error: { message: 'Intención de pago no encontrada.', code: 'not-found' } });
    }

    const intentData = intentDoc.data();

    // Autorización: solo el dueño o superadmin pueden consultar.
    if (!isSuperAdmin && intentData.uid !== uid) {
      return res.status(403).json({ error: { message: 'No autorizado para consultar esta transacción.', code: 'permission-denied' } });
    }

    // Buscar la transacción de Wompi asociada (si existe).
    let wompiTransaction = null;
    if (intentData.wompiTransactionId) {
      const txRef = db.collection('transactions').doc(String(intentData.wompiTransactionId));
      const txDoc = await txRef.get();
      if (txDoc.exists) {
        wompiTransaction = txDoc.data();
      }
    }

    return ok(res, {
      reference: intentData.reference,
      status: intentData.status,
      amountInCents: intentData.amountInCents,
      currency: intentData.currency,
      eventId: intentData.eventId,
      uid: intentData.uid,
      environment: intentData.environment,
      wompiTransactionId: intentData.wompiTransactionId || null,
      wompiTransaction: wompiTransaction,
      createdAt: intentData.createdAt,
      updatedAt: intentData.updatedAt
    });
  } catch (error) {
    return fail(res, error);
  }
};