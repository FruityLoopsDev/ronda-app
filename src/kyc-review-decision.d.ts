import type { Firestore } from 'firebase/firestore';

export interface KycDecisionInput {
  reviewId: string;
  userId: string;
  reviewerUid: string;
  decision: 'approved' | 'rejected' | 'needs_info';
  adminNotes?: string;
  method?: string;
}

/** Ruta compartida de decisión KYC (SuperAdmin + tests de Emulator). Transaccional. */
export function applyKycDecision(db: Firestore, input: KycDecisionInput): Promise<void>;
