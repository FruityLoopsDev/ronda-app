import { doc, runTransaction, deleteField } from 'firebase/firestore';

/**
 * Shared KYC decision path used by SuperAdmin and the Firebase Emulator tests.
 * The transaction is the single source of truth for approval/rejection.
 */
export async function applyKycDecision(db, { reviewId, userId, reviewerUid, decision, adminNotes = '' }) {
  if (!db || !reviewId || !userId || !reviewerUid) {
    throw new Error('KYC decision requires database, review, user and authenticated reviewer.');
  }
  if (decision !== 'approved' && decision !== 'rejected') {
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
        updatedAt: now,
        verifications: {
          ...(previous && typeof previous === 'object' ? previous : {}),
          identity: { method: 'manual_admin', verifiedAt: now, reviewerUid }
        }
      });
      transaction.update(reviewRef, {
        ...purge,
        status: 'approved',
        reviewedBy: reviewerUid,
        reviewedAt: now
      });
    } else {
      transaction.update(reviewRef, {
        ...purge,
        status: 'rejected',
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
          updatedAt: now
        });
      }
    }
  });
}
