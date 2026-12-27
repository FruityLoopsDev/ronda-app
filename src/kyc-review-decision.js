import { doc, runTransaction, deleteField } from 'firebase/firestore';

/**
 * Shared KYC decision path used by SuperAdmin and the Firebase Emulator tests.
 * The transaction is the single source of truth for approval, rejection, or requesting additional info.
 */
export async function applyKycDecision(db, { reviewId, userId, reviewerUid, decision, adminNotes = '', method = '' }) {
  if (!db || !reviewId || !userId || !reviewerUid) {
    throw new Error('KYC decision requires database, review, user and authenticated reviewer.');
  }
  if (decision !== 'approved' && decision !== 'rejected' && decision !== 'needs_info') {
    throw new Error('Unsupported KYC decision.');
  }

  const reviewRef = doc(db, 'kycReviews', reviewId);
  const userRef = doc(db, 'users', userId);
  const now = new Date().toISOString();

  await runTransaction(db, async (transaction) => {
    const reviewSnap = await transaction.get(reviewRef);
    const userSnap = await transaction.get(userRef);
    if (!reviewSnap.exists() || reviewSnap.data().status !== 'pending') {
      throw new Error('El caso ya fue resuelto o no existe.');
    }
    const review = reviewSnap.data();
    if ((review.userId || review.uid) !== userId || (review.uid && review.uid !== userId)) {
      throw new Error('La solicitud KYC no corresponde al perfil indicado.');
    }
    if (decision === 'approved' && !userSnap.exists()) {
      throw new Error('El perfil del usuario no existe.');
    }

    const resolvedMethod = method || review.method || 'manual_admin';

    const purge = {
      imageUrls: deleteField(),
      selfieDataUrl: deleteField(),
      documentDataUrl: deleteField(),
      ocrText: deleteField(),
      ocrHits: deleteField(),
      reasonsForManual: deleteField(),
      userName: deleteField(),
      userEmail: deleteField(),
      registeredBirthDate: deleteField(),
      metrics: deleteField(),
      distance: deleteField(),
      threshold: deleteField(),
      baselineEar: deleteField(),
      minEarObserved: deleteField(),
      dropRatio: deleteField()
    };

    if (decision === 'approved') {
      const previous = userSnap.data().verifications;
      transaction.update(userRef, {
        trustTier: 2,
        isVerified: true,
        isPendingManualReview: false,
        kycStatus: 'approved',
        kycReviewId: deleteField(),
        verificationMethod: resolvedMethod,
        verificationNotes: adminNotes || '',
        verificationReviewedAt: now,
        verificationReviewedBy: reviewerUid,
        updatedAt: now,
        verifications: {
          ...(previous && typeof previous === 'object' ? previous : {}),
          identity: {
            method: resolvedMethod,
            verifiedAt: now,
            reviewerUid,
            ...(adminNotes ? { notes: adminNotes } : {})
          }
        }
      });
      transaction.update(reviewRef, {
        ...purge,
        status: 'approved',
        method: resolvedMethod,
        reviewedBy: reviewerUid,
        reviewedAt: now,
        ...(adminNotes ? { adminNotes } : {})
      });
    } else if (decision === 'needs_info') {
      transaction.update(reviewRef, {
        ...purge,
        status: 'needs_info',
        method: resolvedMethod,
        reviewedBy: reviewerUid,
        reviewedAt: now,
        adminNotes
      });
      if (userSnap.exists()) {
        transaction.update(userRef, {
          isPendingManualReview: false,
          kycStatus: 'needs_info',
          kycReviewId: deleteField(),
          verificationMethod: resolvedMethod,
          verificationNotes: adminNotes || 'Por favor aporta información adicional para completar la validación.',
          verificationReviewedAt: now,
          verificationReviewedBy: reviewerUid,
          updatedAt: now
        });
      }
    } else {
      transaction.update(reviewRef, {
        ...purge,
        status: 'rejected',
        method: resolvedMethod,
        reviewedBy: reviewerUid,
        reviewedAt: now,
        adminNotes
      });
      // Si el titular ya suprimió su cuenta (users/{uid} eliminado), se purga el caso
      // huérfano en kycReviews sin fallar la transacción.
      if (userSnap.exists()) {
        transaction.update(userRef, {
          isPendingManualReview: false,
          kycStatus: 'rejected',
          kycReviewId: deleteField(),
          verificationMethod: resolvedMethod,
          verificationNotes: adminNotes || '',
          verificationReviewedAt: now,
          verificationReviewedBy: reviewerUid,
          updatedAt: now
        });
      }
    }
  });
}
