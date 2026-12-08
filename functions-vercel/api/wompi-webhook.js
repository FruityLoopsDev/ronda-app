// api/wompi-webhook.js — Webhook de Wompi (server-to-server).
// Ruta: POST https://<proyecto>.vercel.app/api/wompi-webhook
//
// En el panel de Wompi (Sandbox) registrar esta URL como "Events URL"
// y configurar WOMPI_EVENTS_SECRET igual en ambos lados.
//
// Env requerida: WOMPI_EVENTS_SECRET (+ FIREBASE_SERVICE_ACCOUNT).

const crypto = require('crypto');
const { initAdmin, fail } = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  try {
    const data = req.body || {};
    // No registrar el payload completo: puede contener datos sensibles del titular.
    console.log('Wompi Webhook received (evento):', data && data.event);

    if (!(data && data.event === 'transaction.updated' && data.data && data.data.transaction)) {
      // Ignorar silenciosamente eventos que no son transaction.updated.
      return res.status(200).send('OK');
    }

    const tx = data.data.transaction;
    const status = tx.status;
    const reference = tx.reference;
    const wompiTxId = tx.id;

    // ------------------------------------------------------------------
    // SEGURIDAD (fail-closed): sin firma válida NO se procesa el pago.
    // Verificación según documentación oficial de Wompi:
    //  1. Concatenar valores de signature.properties desde data.data
    //  2. Concatenar timestamp
    //  3. Concatenar secreto de eventos (test_events_* / prod_events_*)
    //  4. SHA-256
    //  5. Comparar con signature.checksum usando timingSafeEqual
    // ------------------------------------------------------------------
    const eventsSecret = process.env.WOMPI_EVENTS_SECRET;
    if (!eventsSecret) {
      console.error('WOMPI_EVENTS_SECRET no configurado; rechazando webhook.');
      return res.status(500).send('Webhook misconfigured');
    }
    if (!data.signature || !data.signature.checksum) {
      console.warn('Firma de webhook ausente; rechazando.');
      return res.status(401).send('Invalid Signature');
    }

    const properties = data.signature.properties || [];
    let concatenated = '';
    for (const prop of properties) {
      const parts = prop.split('.');
      let val = data.data;
      for (const p of parts) {
        val = val && typeof val === 'object' ? val[p] : undefined;
      }
      concatenated += val !== undefined ? val : '';
    }
    concatenated += data.timestamp + eventsSecret;
    const calculatedChecksum = crypto.createHash('sha256').update(concatenated).digest('hex');

    // Comparación en tiempo constante para evitar ataques de timing.
    const provided = Buffer.from(String(data.signature.checksum), 'hex');
    const computed = Buffer.from(calculatedChecksum, 'hex');
    if (provided.length !== computed.length || !crypto.timingSafeEqual(provided, computed)) {
      console.warn('Wompi signature mismatch.');
      return res.status(401).send('Invalid Signature');
    }

    const db = initAdmin().firestore();

    // ------------------------------------------------------------------
    // Idempotencia: si ya procesamos este tx.id, responder 200 sin duplicar.
    // ------------------------------------------------------------------
    const txRef = db.collection('transactions').doc(String(wompiTxId));
    const existingTx = await txRef.get();
    if (existingTx.exists) {
      console.log(`✓ Wompi: tx ${wompiTxId} ya procesado; respuesta 200 sin duplicar.`);
      return res.status(200).send('OK');
    }

    // ------------------------------------------------------------------
    // Buscar la intención de pago para obtener uid, eventId y monto esperado.
    // No parseamos la referencia (evita problemas con guiones en eventId).
    // ------------------------------------------------------------------
    if (!reference) {
      console.error('Wompi: transacción sin referencia; rechazando.');
      return res.status(400).send('Missing reference');
    }

    const intentRef = db.collection('payment_intents').doc(reference);
    const intentDoc = await intentRef.get();
    if (!intentDoc.exists) {
      console.error(`Wompi: referencia ${reference} no encontrada en payment_intents; rechazando.`);
      return res.status(404).send('Reference not found');
    }

    const intentData = intentDoc.data();
    const uid = intentData.uid;
    const eventId = intentData.eventId;
    const expectedAmount = Number(intentData.amountInCents);
    const expectedCurrency = intentData.currency || 'COP';

    // ------------------------------------------------------------------
    // Validar importe y moneda exactamente (no solo underpaid).
    // ------------------------------------------------------------------
    const amount = Number(tx.amount_in_cents);
    if (!Number.isFinite(amount) || amount <= 0) {
      console.error(`Wompi: importe inválido para ${reference}: ${amount}.`);
      return res.status(400).send('Invalid amount');
    }
    if (tx.currency !== expectedCurrency) {
      console.error(`Wompi: moneda inconsistente para ${reference}. Esperado: ${expectedCurrency}, recibido: ${tx.currency}.`);
      return res.status(409).send('Invalid currency');
    }
    if (amount !== expectedAmount) {
      console.error(`Wompi: monto inconsistente para ${reference}. Pagado: ${amount} centavos, esperado: ${expectedAmount} centavos.`);
      await db.collection('payment_alerts').add({
        uid, eventId, txId: wompiTxId, reference, amount, expectedAmount, currency: tx.currency,
        status: 'AMOUNT_MISMATCH', createdAt: adminFirestoreTimestamp(db)
      });
      return res.status(409).send('Amount mismatch');
    }

    // ------------------------------------------------------------------
    // Procesar según el estado de la transacción.
    // ------------------------------------------------------------------
    const userRef = db.collection('users').doc(uid);
    const eventRef = db.collection('events').doc(eventId);

    const now = new Date().toISOString();

    // Guardar registro de transacción (atómico con verificación de idempotencia).
    const alreadyProcessed = await db.runTransaction(async (t) => {
      const existing = await t.get(txRef);
      if (existing.exists) {
        return true; // ya procesado por otra copia concurrente
      }

      // 1. Registrar la transacción
      t.set(txRef, {
        transactionId: wompiTxId,
        uid,
        eventId,
        reference,
        amountInCents: tx.amount_in_cents,
        currency: tx.currency,
        status,
        paymentMethodType: tx.payment_method_type || null,
        wompiStatus: status,
        processedAt: adminFirestoreTimestamp(db),
        createdAt: adminFirestoreTimestamp(db)
      });

      // 2. Actualizar el payment_intent
      t.update(intentRef, {
        status: mapWompiStatusToIntentStatus(status),
        wompiTransactionId: wompiTxId,
        updatedAt: now
      });

      // 3. Actualizar el usuario y la reserva según el estado
      if (status === 'APPROVED') {
        t.update(userRef, {
          hasTicket: true,
          activeEventId: eventId,
          paymentMethod: 'wompi',
          paymentPending: false,
          updatedAt: now
        });
        // Actualizar activeReservation si existe
        const userDoc = await t.get(userRef);
        if (userDoc.exists) {
          const userData = userDoc.data();
          if (userData.activeReservation && userData.activeReservation.eventId === eventId) {
            t.update(userRef, {
              'activeReservation.status': 'confirmed',
              'activeReservation.paymentStatus': 'approved',
              'activeReservation.transactionId': wompiTxId,
              'activeReservation.updatedAt': now
            });
          }
        }
        // Añadir a participantes del evento
        const evSnap = await t.get(eventRef);
        if (evSnap.exists) {
          const participants = evSnap.data().participants || [];
          if (!participants.includes(uid)) {
            participants.push(uid);
            t.update(eventRef, { participants });
          }
        }
        console.log(`✓ Wompi: usuario ${uid} activado para evento ${eventId} (tx ${wompiTxId} APPROVED)`);
      } else if (status === 'DECLINED' || status === 'ERROR' || status === 'VOIDED') {
        // Resetear paymentPending para permitir reintento.
        t.update(userRef, {
          paymentPending: false,
          paymentMethod: tx.payment_method_type || null,
          updatedAt: now
        });
        // Marcar reserva como rechazada/fallida
        const userDoc = await t.get(userRef);
        if (userDoc.exists) {
          const userData = userDoc.data();
          if (userData.activeReservation && userData.activeReservation.eventId === eventId) {
            t.update(userRef, {
              'activeReservation.status': 'cancelled',
              'activeReservation.paymentStatus': status,
              'activeReservation.transactionId': wompiTxId,
              'activeReservation.updatedAt': now
            });
          }
        }
        console.log(`✓ Wompi: usuario ${uid} paymentPending reset por estado ${status} (tx ${wompiTxId})`);
      } else if (status === 'PENDING') {
        // Mantener paymentPending: true, esperar confirmación definitiva.
        t.update(userRef, {
          paymentPending: true,
          paymentMethod: tx.payment_method_type || 'wompi',
          updatedAt: now
        });
        const userDoc = await t.get(userRef);
        if (userDoc.exists) {
          const userData = userDoc.data();
          if (userData.activeReservation && userData.activeReservation.eventId === eventId) {
            t.update(userRef, {
              'activeReservation.status': 'pending',
              'activeReservation.paymentStatus': 'pending',
              'activeReservation.transactionId': wompiTxId,
              'activeReservation.updatedAt': now
            });
          }
        }
        console.log(`✓ Wompi: usuario ${uid} pago PENDING (tx ${wompiTxId}), esperando confirmación`);
      }

      return false;
    });

    if (alreadyProcessed) {
      return res.status(200).send('OK');
    }

    console.log(`✓ Wompi: transacción ${wompiTxId} procesada con estado ${status} para referencia ${reference}`);
    return res.status(200).send('OK');
  } catch (error) {
    console.error('Error processing Wompi webhook:', error);
    return fail(res, error);
  }
};

// Mapea estados de Wompi a estados de intención de pago interna.
function mapWompiStatusToIntentStatus(status) {
  switch (status) {
    case 'APPROVED': return 'COMPLETED';
    case 'DECLINED': return 'FAILED';
    case 'ERROR': return 'FAILED';
    case 'VOIDED': return 'FAILED';
    case 'PENDING': return 'PENDING';
    default: return 'UNKNOWN';
  }
}

// serverTimestamp vía FieldValue (se obtiene tras initAdmin).
function adminFirestoreTimestamp(db) {
  return require('firebase-admin').firestore.FieldValue.serverTimestamp();
}
