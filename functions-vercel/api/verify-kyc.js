// api/verify-kyc.js — Resolución server-side de KYC (alineada con Política Ley 1581 v2.4).
// Ruta: POST https://<proyecto>.vercel.app/api/verify-kyc
//
// Contrato (fail-closed):
// - Requiere `Authorization: Bearer <idToken>` (Firebase Auth).
// - Acceso EXCLUSIVO a `superadmin` (roles comerciales, bares y red quedan excluidos).
// - Nonce de un solo uso por reviewId (colección `kycNonces/{reviewId}`).
// - Purga transaccional inmediata de fotografías Base64, OCR, métricas y PII del caso,
//   conservando únicamente la traza mínima de auditoría y prueba de autorización.
//
// Env requeridas: FIREBASE_SERVICE_ACCOUNT.

const { initAdmin, requireAuth, requireRole, ok, fail, cors } = require('./_lib');

function requireNonceShape(body) {
  if (!body || typeof body.reviewId !== 'string' || !body.reviewId) {
    const err = new Error('reviewId requerido.');
    err.statusCode = 400;
    throw err;
  }
  if (body.decision !== 'approved' && body.decision !== 'rejected') {
    const err = new Error("decision debe ser 'approved' o 'rejected'.");
    err.statusCode = 400;
    throw err;
  }
  if (typeof body.nonce !== 'string' || body.nonce.length < 8) {
    const err = new Error('nonce requerido (mínimo 8 caracteres).');
    err.statusCode = 400;
    throw err;
  }
}

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
  try {
    const authCtx = await requireAuth(req, res);
    if (!authCtx) return;
    requireRole(authCtx, ['superadmin']);

    const body = req.body || {};
    requireNonceShape(body);
    const { reviewId, decision, nonce, adminNotes = '' } = body;

    const adminApp = initAdmin();
    const db = adminApp.firestore();
    const { FieldValue } = require('firebase-admin/firestore');
    const nonceRef = db.collection('kycNonces').doc(reviewId);
    const reviewRef = db.collection('kycReviews').doc(reviewId);

    await db.runTransaction(async (tx) => {
      const nonceSnap = await tx.get(nonceRef);
      if (nonceSnap.exists) {
        const err = new Error('nonce ya consumido (replay bloqueado).');
        err.statusCode = 409;
        throw err;
      }
      const reviewSnap = await tx.get(reviewRef);
      if (!reviewSnap.exists) {
        const err = new Error('caso KYC no encontrado.');
        err.statusCode = 404;
        throw err;
      }
      const review = reviewSnap.data();
      if (review.status !== 'pending') {
        const err = new Error('caso KYC ya resuelto.');
        err.statusCode = 409;
        throw err;
      }
      const targetUid = review.userId || review.uid;
      const userRef = db.collection('users').doc(targetUid);
      const userSnap = await tx.get(userRef);
      if (decision === 'approved' && !userSnap.exists) {
        const err = new Error('El perfil del usuario no existe.');
        err.statusCode = 404;
        throw err;
      }

      const now = new Date().toISOString();
      const reviewerUid = authCtx.token.uid;
      const del = FieldValue.delete();
      const purge = {
        imageUrls: del,
        selfieDataUrl: del,
        documentDataUrl: del,
        ocrText: del,
        ocrHits: del,
        reasonsForManual: del,
        userName: del,
        userEmail: del,
        registeredBirthDate: del,
        metrics: del,
        distance: del,
        threshold: del,
        baselineEar: del,
        minEarObserved: del,
        dropRatio: del
      };

      if (decision === 'approved') {
        const prevVerifications = (userSnap.data() || {}).verifications;
        tx.update(userRef, {
          trustTier: 2,
          isVerified: true,
          isPendingManualReview: false,
          kycStatus: 'approved',
          kycReviewId: del,
          updatedAt: now,
          verifications: {
            ...(prevVerifications && typeof prevVerifications === 'object' ? prevVerifications : {}),
            identity: { method: 'manual_admin', verifiedAt: now, reviewerUid }
          }
        });
        tx.update(reviewRef, { ...purge, status: 'approved', reviewedBy: reviewerUid, reviewedAt: now });
      } else {
        tx.update(reviewRef, {
          ...purge,
          status: 'rejected',
          reviewedBy: reviewerUid,
          reviewedAt: now,
          adminNotes: typeof adminNotes === 'string' ? adminNotes.slice(0, 240) : ''
        });
        if (userSnap.exists) {
          tx.update(userRef, {
            isPendingManualReview: false,
            kycStatus: 'rejected',
            kycReviewId: del,
            updatedAt: now
          });
        }
      }

      tx.set(nonceRef, { nonce, decision, reviewerUid, usedAt: now });
    });

    return ok(res, { reviewId, decision, purged: true });
  } catch (err) {
    return fail(res, err);
  }
};
