// api/check-in.js — Check-in de reservas validado en servidor.
// Requiere ID token Firebase y rol operativo autorizado para la sede.
const { initAdmin, requireAuth, requireRole, ok, fail, cors } = require('./_lib');
const admin = require('firebase-admin');

function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

module.exports = async function handler(req, res) {
  try {
    if (cors(req, res)) return;
    if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
    const authCtx = await requireAuth(req, res);
    if (!authCtx) return;
    requireRole(authCtx, ['admin', 'superadmin']);

    const payload = req.body && req.body.data ? req.body.data : (req.body || {});
    const eventId = typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    const action = payload.action || 'checkin';
    if (!eventId || !code || !['inspect', 'checkin'].includes(action)) {
      throw httpError('Debes enviar eventId, código y una acción válida.', 400);
    }

    const db = initAdmin().firestore();
    const eventRef = db.collection('events').doc(eventId);
    const eventSnap = await eventRef.get();
    if (!eventSnap.exists) throw httpError('La noche indicada no existe.', 404);
    const event = eventSnap.data();
    const staff = authCtx.user;
    const isSuperAdmin = staff.role === 'superadmin' || authCtx.token.email === 'cesar@ronda.uno';
    const venueIds = [staff.venueId, ...(Array.isArray(staff.venueIds) ? staff.venueIds : [])].filter(Boolean);
    if (!isSuperAdmin && (!event.venueId || !venueIds.includes(event.venueId))) {
      throw httpError('No tienes permisos de recepción para esta sede.', 403);
    }

    let userRef = db.collection('users').doc(code);
    let userSnap = await userRef.get();
    if (!userSnap.exists) {
      const matches = await db.collection('users')
        .where('activeReservation.eventId', '==', eventId)
        .where('activeReservation.bookingCode', '==', code).limit(2).get();
      if (matches.size === 0) throw httpError('No existe una reserva para ese código en esta noche.', 404);
      if (matches.size > 1) throw httpError('El código de reserva no es único; solicita revisión manual.', 409);
      userSnap = matches.docs[0];
      userRef = userSnap.ref;
    }

    const userData = userSnap.data();
    const reservation = userData.activeReservation;
    if (!reservation || reservation.eventId !== eventId || reservation.status !== 'confirmed') {
      if (reservation && reservation.eventId === eventId && reservation.status === 'checked_in') {
        return ok(res, { success: true, alreadyCheckedIn: true, attendeeName: userData.name || 'Asistente' });
      }
      throw httpError('No hay una reserva confirmada y vigente para esta noche.', 409);
    }
    const paymentStatus = userData.paymentPending === true ? 'pending_door' : userData.hasTicket === true ? 'paid' : 'unconfirmed';
    if (action === 'inspect') {
      return ok(res, {
        success: true, attendeeName: userData.name || 'Asistente', paymentStatus,
        alreadyCheckedIn: !!userData.checkedIn || (Array.isArray(event.participants) && event.participants.includes(userSnap.id))
      });
    }
    if (userData.checkedIn || (Array.isArray(event.participants) && event.participants.includes(userSnap.id))) {
      return ok(res, { success: true, alreadyCheckedIn: true, attendeeName: userData.name || 'Asistente' });
    }
    if (paymentStatus === 'unconfirmed') throw httpError('El pago no está confirmado. No se puede autorizar el ingreso.', 409);
    if (paymentStatus === 'pending_door' && payload.confirmDoorPayment !== true) {
      throw httpError('El pago debe confirmarse presencialmente antes del ingreso.', 409);
    }

    await db.runTransaction(async (transaction) => {
      const [freshUser, freshEvent] = await Promise.all([transaction.get(userRef), transaction.get(eventRef)]);
      if (!freshUser.exists || !freshEvent.exists) throw httpError('La reserva o la noche ya no existen.', 404);
      const freshData = freshUser.data();
      const freshReservation = freshData.activeReservation;
      const freshEventData = freshEvent.data();
      if (!freshReservation || freshReservation.eventId !== eventId || freshReservation.status !== 'confirmed') {
        throw httpError('La reserva cambió o ya fue utilizada.', 409);
      }
      const participants = Array.isArray(freshEventData.participants) ? freshEventData.participants : [];
      if (freshData.checkedIn || participants.includes(userRef.id)) throw httpError('Esta reserva ya registró su ingreso.', 409);
      const doorPayment = freshData.paymentPending === true;
      if (freshData.hasTicket !== true && !(doorPayment && payload.confirmDoorPayment === true)) {
        throw httpError('El pago dejó de estar confirmado. No se autoriza el ingreso.', 409);
      }
      const patch = {
        checkedIn: true,
        activeReservation: { ...freshReservation, status: 'checked_in' },
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };
      if (doorPayment) {
        patch.paymentPending = false;
        patch.hasTicket = true;
        patch.paymentMethod = 'Nequi / Efectivo en Puerta';
      }
      transaction.update(userRef, patch);
      transaction.update(eventRef, {
        participants: admin.firestore.FieldValue.arrayUnion(userRef.id),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });
    });
    return ok(res, { success: true, attendeeName: userData.name || 'Asistente' });
  } catch (err) {
    return fail(res, err);
  }
}
