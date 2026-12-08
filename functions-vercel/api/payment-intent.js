// api/payment-intent.js — Crea una intención de pago para Wompi Sandbox.
// Ruta: POST https://<proyecto>.vercel.app/api/payment-intent
//
// Contrato:
//   - Requiere `Authorization: Bearer <idToken>` (Firebase Auth).
//   - Body: { eventId: string }
//   - Respuesta: { reference, amountInCents, currency, publicKey, signature: { integrity } }
//
// Seguridad:
//   - El monto proviene del evento en Firestore (nunca del cliente).
//   - La firma de integridad se calcula en el servidor con WOMPI_INTEGRITY_SECRET.
//   - La llave pública se devuelve para inicializar el Widget de Wompi.
//
// Env requeridas:
//   - FIREBASE_SERVICE_ACCOUNT
//   - VITE_WOMPI_PUBLIC_KEY (o WOMPI_PUBLIC_KEY) — llave pública del ambiente activo
//   - WOMPI_INTEGRITY_SECRET — secreto de integridad (test_integrity_* / prod_integrity_*)
//   - WOMPI_ENV — 'sandbox' | 'production'

const crypto = require('crypto');
const { initAdmin, requireAuth, ok, fail, cors } = require('./_lib');

function getEnv(key, fallback) {
  return process.env[key] || fallback || '';
}

function isSandbox() {
  return (process.env.VITE_WOMPI_ENV || process.env.WOMPI_ENV || 'sandbox').toLowerCase() === 'sandbox';
}

function getPublicKey() {
  // Priorizar la llave del ambiente activo. En sandbox: pub_test_*.
  const envKey = process.env.VITE_WOMPI_PUBLIC_KEY || process.env.WOMPI_PUBLIC_KEY || '';
  return envKey;
}

function computeIntegrity(reference, amountInCents, currency, integritySecret) {
  // Firma de integridad para el Widget Checkout de Wompi.
  // Fórmula: SHA256(reference + amount_in_cents + currency + integrity_secret)
  const payload = `${reference}${amountInCents}${currency}${integritySecret}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  try {
    const authCtx = await requireAuth(req, res);
    if (!authCtx) return;

    const uid = authCtx.token.uid;
    const { eventId } = req.body || {};

    if (!eventId || typeof eventId !== 'string') {
      const err = new Error('eventId es requerido.');
      err.statusCode = 400;
      throw err;
    }

    const integritySecret = getEnv('WOMPI_INTEGRITY_SECRET');
    if (!integritySecret) {
      console.error('WOMPI_INTEGRITY_SECRET no configurada.');
      return res.status(500).send('Payment intent misconfigured');
    }

    const publicKey = getPublicKey();
    if (!publicKey) {
      console.error('VITE_WOMPI_PUBLIC_KEY no configurada.');
      return res.status(500).send('Payment intent misconfigured');
    }

    const db = initAdmin().firestore();

    // Validar el evento y obtener su precio desde Firestore (autoridad del backend).
    const eventRef = db.collection('events').doc(eventId);
    const eventDoc = await eventRef.get();
    if (!eventDoc.exists) {
      return res.status(404).json({ error: { message: 'Evento no encontrado.', code: 'not-found' } });
    }

    const eventData = eventDoc.data();
    const price = Number(eventData.price || 0);
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: { message: 'El evento no tiene un precio válido.', code: 'invalid-price' } });
    }

    const amountInCents = Math.round(price * 100);
    const currency = 'COP';

    // Generar referencia única de pago (sin incluir eventId para evitar problemas
    // de parseo con guiones en el ID del evento).
    const reference = `TICKET-${uid}-${Date.now()}`;

    // Calcular la firma de integridad en el servidor.
    const integrity = computeIntegrity(reference, amountInCents, currency, integritySecret);

    // Crear el registro de intención de pago en Firestore.
    const paymentIntentRef = db.collection('payment_intents').doc(reference);
    await paymentIntentRef.set({
      reference,
      uid,
      eventId,
      venueName: eventData.venueName || '',
      amountInCents,
      currency,
      status: 'CREATED',
      environment: isSandbox() ? 'sandbox' : 'production',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    console.log(`[Payment Intent] Creada referencia ${reference} para usuario ${uid}, evento ${eventId}, monto ${amountInCents} centavos`);

    return ok(res, {
      reference,
      amountInCents,
      currency,
      publicKey,
      signature: {
        integrity
      },
      environment: isSandbox() ? 'sandbox' : 'production'
    });
  } catch (error) {
    return fail(res, error);
  }
};