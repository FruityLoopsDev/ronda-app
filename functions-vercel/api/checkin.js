// api/checkin.js — Registro de check-in de asistentes (control de acceso en puerta).
// Ruta: POST https://<proyecto>.vercel.app/api/checkin
//
// Contrato (fail-closed):
// - Requiere `Authorization: Bearer <idToken>` (Firebase Auth).
// - Solo roles `admin` o `superadmin` pueden registrar check-ins.
// - El admin solo puede hacer check-in en su propio venue.
// - Operación atómica e idempotente: transacción de Firestore que crea
//   events/{eventId}/checkins/{userId}, añade a participants y marca el usuario.
// - El cliente nunca escribe directamente el estado definitivo de check-in.
//
// Env requeridas: FIREBASE_SERVICE_ACCOUNT.

const { initAdmin, requireAuth, requireRole, ok, fail, cors } = require('./_lib');

const ACTIVE_EVENT_STATUSES = ['waiting', 'in_progress'];

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const authCtx = await requireAuth(req, res);
    if (!authCtx) return;

    const operatorUid = authCtx.token.uid;
    const operatorRole = authCtx.user.role;
    const operatorVenues = authCtx.user.venueIds || [];
    const operatorVenueId = authCtx.user.venueId;

    if (!['admin', 'superadmin'].includes(operatorRole)) {
      return fail(
        Object.assign(new Error('Solo el personal de sala puede registrar check-ins.'), { statusCode: 403 })
      );
    }

    const { eventId, userId, method = 'manual_entry', doorPaymentAuthorized = false } = req.body || {};
    if (!eventId || !userId) {
      return fail(
        Object.assign(new Error('eventId y userId son requeridos.'), { statusCode: 400 })
      );
    }

    if (!['qr_scanner', 'manual_entry'].includes(method)) {
      return fail(
        Object.assign(new Error('Método de acceso inválido.'), { statusCode: 400 })
      );
    }

    const db = initAdmin().firestore();

    await db.runTransaction(async (tx) => {
      // 1. El evento existe y está activo.
      const eventRef = db.collection('events').doc(eventId);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists) {
        const err = new Error('Evento no encontrado.');
        err.statusCode = 404;
        throw err;
      }
      const eventData = eventSnap.data();
      if (!ACTIVE_EVENT_STATUSES.includes(eventData.status)) {
        const err = new Error(`El evento no está activo (estado: ${eventData.status || 'desconocido'}).`);
        err.statusCode = 409;
        throw err;
      }

      // 6. El operador tiene autorización para ese venue.
      if (operatorRole === 'admin') {
        const eventVenueId = eventData.venueId;
        const isAuthorized =
          operatorVenueId && operatorVenueId === eventVenueId ||
          operatorVenues.includes(eventVenueId);
        if (!eventVenueId || !isAuthorized) {
          const err = new Error('No tienes autorización para operar en este venue.');
          err.statusCode = 403;
          throw err;
        }
      }

      // 2. La reserva pertenece al evento (ticket válido).
      const userRef = db.collection('users').doc(userId);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) {
        const err = new Error('Usuario no encontrado.');
        err.statusCode = 404;
        throw err;
      }
      const userData = userSnap.data();

      const activeEventId = userData.activeEventId;
      if (activeEventId !== eventId) {
        const err = new Error('El ticket no pertenece a este evento.');
        err.statusCode = 409;
        throw err;
      }

      // 7. El usuario no está registrado previamente como asistente (idempotencia).
      const participants = eventData.participants || [];
      if (participants.includes(userId)) {
        const err = new Error('El usuario ya está registrado como asistente en este evento.');
        err.statusCode = 409;
        throw err;
      }

      const checkinRef = eventRef.collection('checkins').doc(userId);
      const checkinSnap = await tx.get(checkinRef);
      if (checkinSnap.exists) {
        const err = new Error('Este ticket ya fue utilizado anteriormente.');
        err.statusCode = 409;
        throw err;
      }

      // 4. El pago está confirmado o existe autorización explícita de pago en puerta.
      const paymentPending = userData.paymentPending === true;
      const hasTicket = userData.hasTicket === true;

      if (paymentPending && !hasTicket) {
        const err = new Error('Pago pendiente. El ticket no está confirmado.');
        err.statusCode = 402;
        throw err;
      }

      if (paymentPending && !doorPaymentAuthorized) {
        const err = new Error('Pago pendiente. Se requiere autorización explícita de pago en puerta.');
        err.statusCode = 402;
        throw err;
      }

      // Escritura atómica e idempotente.
      const now = new Date().toISOString();

      tx.set(checkinRef, {
        userId,
        eventId,
        venueId: eventData.venueId,
        checkedInAt: now,
        operatorUid,
        method,
        initialTier: userData.trustTier || 0,
      });

      tx.update(eventRef, {
        participants: [...participants, userId],
        updatedAt: now,
      });

      tx.update(userRef, {
        checkedIn: true,
        checkedInAt: now,
        checkedInEventId: eventId,
        checkedInBy: operatorUid,
        checkedInMethod: method,
      });
    });

    return ok(res, {
      success: true,
      message: 'Check-in registrado exitosamente.',
      eventId,
      userId,
    });
  } catch (err) {
    console.error('[Check-in] Error:', err);
    return fail(res, err);
  }
};
