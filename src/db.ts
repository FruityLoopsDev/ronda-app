import { 
  addDoc,
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  deleteField, 
  deleteDoc, 
  onSnapshot, 
  collection, 
  getDocs, 
  writeBatch, 
  arrayUnion, 
  Unsubscribe, 
  serverTimestamp, 
  query, 
  where,
  orderBy,
  getCountFromServer,
  FirestoreError,
  runTransaction,
  Transaction,
  QueryDocumentSnapshot,
  Timestamp
} from "firebase/firestore";
import { deleteUser } from "firebase/auth";
import { RondaServices } from "./firebase-config.js";
import { Matches } from "./matches.js";
import { normalizeNightClosing } from "./utils/number-format.js";

// =========================================================================
// Tipos de Roles y Sistema
// =========================================================================
export const LEGAL_CONSENT_VERSION = '2026-12-v2.4';

export type UserRole = 'superadmin' | 'admin' | 'sales' | 'network' | 'client';

// Basic Types
export interface Reservation {
  id?: string;
  eventId: string;
  venueName: string;
  venueAddress: string;
  mapsUrl: string;
  dayDate: string;
  startIso?: string;
  tableNumber: string;
  cocktailName: string;
  cocktailDesc?: string;
  cocktailImg?: string;
  bookingCode: string;
  priceFormatted: string;
  hostTips?: string[];
  status?: 'confirmed' | 'checked_in' | 'completed' | 'cancelled';
  createdAt?: string;
  /** Timestamp ISO del check-in efectivo en puerta / QR. Obligatorio para habilitar rondas en vivo y votación. */
  checkedInAt?: string;
}

export interface User {
  uid: string;
  role: UserRole | string;
  name?: string;
  email?: string;
  username?: string;
  photoURL?: string;
  age?: number;
  birthDate?: string;
  zodiacSign?: string;
  gender?: string;
  orientation?: string;
  bio?: string;
  favoriteCocktail?: string;
  preferredZones?: string[];
  ageRangePreference?: { min: number; max: number };
  isVerified?: boolean;
  isPendingManualReview?: boolean;
  kycStatus?: 'not_started' | 'unverified' | 'pending' | 'pending_manual' | 'approved' | 'rejected' | 'needs_info';
  kycReviewId?: string;
  verificationMethod?: string;
  verificationNotes?: string;
  verificationReviewedAt?: string;
  verificationReviewedBy?: string;
  faceVerified?: boolean;
  trustTier?: 0 | 1 | 2 | 3;
  verifications?: {
    identity?: {
      method: string;
      verifiedAt: string;
      confidenceScore?: number;
      reviewerUid?: string;
      notes?: string;
    };
    professional?: {
      method: 'linkedin_oauth' | 'corporate_email' | 'professional_card' | 'rut' | 'portfolio' | 'referral';
      verifiedAt: string;
      details?: {
        companyOrDomain?: string;
        sourceUrl?: string;
        referrerUid?: string;
      };
    };
  };
  linkedinUrl?: string;
  linkedinVerified?: boolean;
  linkedinVerifiedAt?: string;
  linkedinHeadline?: string;
  linkedinSlug?: string;
  profession?: string;
  safeword?: string;
  emergencyContact?: string;
  hasTicket?: boolean;
  paymentPending?: boolean;
  paymentMethod?: string;
  paymentReference?: string;
  paymentReviewId?: string;
  paymentSubmittedAt?: string;
  paymentStatus?: 'pending' | 'approved' | 'rejected';
  paymentRejectionReason?: string;
  checkedIn?: boolean;
  phoneNumber?: string;
  stats?: {
    roundsPlayed?: number;
    venuesVisited?: number;
    matchesCount?: number;
  };
  privacySettings?: {
    shareDrinkStats?: boolean;
    marketingConsent?: boolean;
  };
  legalConsents?: {
    termsAcceptedAt?: string;
    termsVersion?: string;
    biometricAcceptedAt?: string;
    biometricVersion?: string;
  };
  activeEventId?: string | null;
  activeWaitlist?: {
    eventId: string;
    venueName: string;
    dayDate: string;
    position: number;
    joinedAt: string;
    status: 'waiting' | 'spot_available';
  } | null;
  activeReservation?: Reservation | null;
  reservationsHistory?: Reservation[];
  postEventState?: {
    eventId: string;
    venueName: string;
    dayDate: string;
    revealTimeIso: string;
    isRevealed: boolean;
    isLetterBurned?: boolean;
    chatExpiresAtIso?: string;
    chatHistory?: {
      id: string;
      sender: 'me' | 'partner';
      text: string;
      time: string;
      timestamp: number;
    }[];
    secondDateBooking?: {
      venueName: string;
      date: string;
      time: string;
      discountCode: string;
      status: 'pending' | 'confirmed';
    } | null;
    activeMatches?: any[];
    matches: {
      id: string;
      name: string;
      age: number;
      profession: string;
      zone: string;
      cocktail: string;
      icebreakerSummary: string;
    }[];
  } | null;
  icebreakers?: Record<string, any> | any[];
  serviceRequests?: {
    serviceName: string;
    requestedAt: string;
    status: 'pending' | 'scheduled' | 'completed';
  }[];
  wallet_address?: string;
  nfts?: any[];
  matches?: string[];
  satisfactionFeedback?: any;
  /** Club Fundador 100 - insignia de los primeros 100 usuarios */
  isFoundingMember?: boolean;
  founderNumber?: number;
  /** Asignación a local/establecimiento aliado (para rol 'admin' / anfitrión de sala) */
  venueId?: string;
  venueIds?: string[];
  venueCapabilities?: ('read' | 'reception' | 'operation' | 'cashier' | 'config' | 'team')[];
}

export interface Match {
  tableId: string;
  p1: { uid: string; name: string };
  p2: { uid: string; name: string };
  isRepeat?: boolean;
}

/** Un cóctel de la carta de la noche (consumición incluida en la entrada). */
export interface NightMenuCocktail {
  name: string;
  ingredients?: string;
  emoji?: string;
  photoUrl?: string;
}

/** Propuesta de modificación de carta enviada por el bar para autorización del Superadmin. */
export interface NightMenuProposal {
  status: 'pending' | 'approved' | 'rejected';
  cocktails: NightMenuCocktail[];
  priceCop?: number;
  notes?: string;
  requestedAt: string;
  requestedBy: string;
  requestedByName?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectedReason?: string;
}

/** Carta de la noche acordada con el local para un evento concreto. */
export interface NightMenu {
  cocktails: NightMenuCocktail[];
  priceCop?: number;
  updatedAt?: string;
  updatedBy?: string;
  pendingProposal?: NightMenuProposal | null;
}

export interface RondaEvent {
  id: string;
  venueId?: string;
  venueName?: string;
  hostUid?: string;
  status: string; // 'waiting' | 'in_progress' | 'completed' | 'cancelled'
  participants: string[];
  currentRound: number;
  activeMatches?: Match[];
  playedPairs?: string[];
  name?: string;
  tables?: number;
  tablesCount?: number;
  capacity?: number;
  price?: number;
  priceFormatted?: string;
  dayDate?: string;
  zone?: string;
  venueAddress?: string;
  mapsUrl?: string;
  timeRange?: string;
  ageRange?: string;
  verificationPolicy?: {
    requirement: 'not_required' | 'at_door' | 'required_before_booking';
    allowedMethods: string[];
    instructions?: string;
  };
  roundEndsAt?: number; // Timestamp (epoch ms) de fin de ronda activa
  /** Timestamp ISO del corte de votación (día siguiente al evento a las 10:00 AM America/Bogota). */
  voteCutoffAt?: string | Timestamp;
  menu?: NightMenu;    // Carta de la noche (cócteles de cortesía + precio)
  cancelledAt?: string;
  cancelledBy?: string;
  cancelledByRole?: 'admin' | 'superadmin';
  cancellationReason?: string;
  affectedBookingsCount?: number;
  // Flujo de propuesta de nueva noche (Host Admin -> Superadmin)
  scheduledAt?: string;
  proposedBy?: string;
  proposedByName?: string;
  proposedAt?: string;
  proposalNotes?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectedReason?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  postEventState?: {
    eventId: string;
    venueName: string;
    dayDate: string;
    revealTimeIso: string;
    isRevealed: boolean;
    isLetterBurned?: boolean;
    chatExpiresAtIso?: string;
    chatHistory?: {
      id: string;
      sender: 'me' | 'partner';
      text: string;
      time: string;
      timestamp: number;
    }[];
    secondDateBooking?: {
      venueName: string;
      date: string;
      time: string;
      discountCode: string;
      status: 'pending' | 'confirmed';
    } | null;
    activeMatches?: any[];
    matches: {
      id: string;
      name: string;
      age: number;
      profession: string;
      zone: string;
      cocktail: string;
      icebreakerSummary: string;
    }[];
    resting: string[];
  };
}

export interface NightClosing {
  id: string;
  closingId?: string;
  venueId: string;
  eventId: string;
  closedAt: string;
  operatorUid: string;
  attendeesCount: number;
  includedDrinksCount: number;
  extraDrinksCop: number;
  foodCop: number;
  barTotalCop: number;
  rondaCommissionCop: number;
  netVenueCop: number;
  status: 'draft' | 'submitted' | 'approved' | 'settled';
  notes?: string;
  adjustmentLog?: {
    at: string;
    by: string;
    reason: string;
    amountDeltaCop: number;
  }[];
}

export interface BenefitRedemption {
  id: string;
  venueId: string;
  userId: string;
  benefitType: 'welcome_cocktail' | 'second_date_discount' | 'passport_discount' | 'special_perk';
  redeemedAt: string;
  operatorUid: string;
  status: 'valid' | 'used' | 'rejected';
  details?: string;
}

export interface VenueStaffMember {
  uid: string;
  name: string;
  email: string;
  role: UserRole | string;
  capabilities: ('read' | 'reception' | 'operation' | 'cashier' | 'config' | 'team')[];
  assignedAt: string;
}

export type MilestoneState = 'not_eligible' | 'accrued' | 'review' | 'payable' | 'paid' | 'held' | 'void';

export interface Scout {
  uid: string;
  user_uid?: string;
  name?: string;
  email?: string;
  status: 'active' | 'inactive';
  identity_verified?: boolean;
  contract_id?: string;
  contract_version?: string;
  contract_signed_at?: string;
  tax_profile_id?: string;
  payout_account_ref?: string;
  conflict_declared_at?: string;
  tier?: 1 | 2 | 3;
  total_earnings_cop?: number;
  // Perfil fiscal (T1: persistencia para aprobación de desembolsos)
  rutVerified?: boolean;
  pilaVerified?: boolean;
  pilaPeriod?: string; // YYYY-MM en America/Bogota; si ≠ mes actual se trata como false
  tax_verified_by?: string;
  tax_verified_at?: string;
}

export interface Host {
  uid: string;
  user_uid?: string;
  name?: string;
  email?: string;
  status: 'active' | 'inactive';
  contract_id?: string;
  contract_version?: string;
  tax_profile_id?: string;
  payout_account_ref?: string;
  founder_mode?: boolean;
  frequency_review_flag?: boolean;
  total_earnings_cop?: number;
  // Perfil fiscal (T1: persistencia para aprobación de desembolsos)
  rutVerified?: boolean;
  pilaVerified?: boolean;
  pilaPeriod?: string; // YYYY-MM en America/Bogota; si ≠ mes actual se trata como false
  tax_verified_by?: string;
  tax_verified_at?: string;
}

export interface LedgerEntry {
  id: string;
  payee_uid: string;
  payee_type: 'scout' | 'host';
  venue_id?: string;
  lead_id?: string;
  event_id?: string;
  offer_id?: string;
  milestone: 'A' | 'B' | 'C' | 'residual' | 'tier_adjustment' | 'host_base' | 'host_bonus' | 'cancellation' | 'reversal';
  amount_gross_cop: number;
  withholding_cop?: number;
  applicable_invoice_tax_cop?: number;
  amount_net_cop?: number;
  status: MilestoneState;
  accrued_at: string;
  payable_after?: string;
  paid_at?: string;
  policy_version: string;
  idempotency_key: string;
  original_entry_id?: string;
  payout_id?: string;
  approved_by?: string;
  reason?: string;
  notes?: string;
}

export interface Payout {
  id: string;
  payee_uid: string;
  ledger_entry_ids: string[];
  gross_cop: number;
  withholding_cop?: number;
  net_cop: number;
  status: 'pending' | 'processing' | 'approved' | 'completed' | 'reconciled';
  approved_by?: string;
  transfer_reference?: string;
  reconciled_at?: string;
  bank_account_version?: string;
  createdAt: string;
}

/** Entrada de lista de espera de eventos (panel SuperAdmin). */
export interface WaitlistEntry {
  id: string;
  name: string;
  linkedin?: string;
  whatsapp: string;
  email: string;
  interestZone?: string;
  source?: string;
  consentAcceptedAt?: string;
  consentVersion?: string;
  createdAt: string;
  status?: 'waiting' | 'notified' | 'converted' | 'archived';
  notifiedAt?: string;
  notes?: string;
}

/** Entrada de lista de espera de la Landing Page (independiente de eventos). */
export interface LandingWaitlistEntry {
  id: string;
  name: string;
  linkedin?: string;
  whatsapp: string;
  email: string;
  interestZone?: string;
  source?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referredBy?: string;
  consentAcceptedAt?: string;
  consentVersion?: string;
  createdAt: string;
  status?: 'waiting' | 'notified' | 'converted' | 'archived';
  notifiedAt?: string;
  notes?: string;
}

export interface AuditLog {
  id?: string;
  actor_uid: string;
  actor_type: 'superadmin' | 'sales' | 'host' | 'scout' | 'system';
  entity_type: 'lead' | 'venue' | 'event' | 'ledger' | 'payout' | 'policy' | 'scout' | 'host' | 'invest_token';
  entity_id: string;
  action: string;
  previous_state?: any;
  new_state?: any;
  reason?: string;
  timestamp: string;
  correlation_id?: string;
}

export interface EventTicket {
  ticket_id: string;
  event_id: string;
  attendee_uid: string;
  purchaser_uid: string;
  transaction_id: string;
  payment_state: 'paid' | 'free' | 'refunded' | 'failed';
  refund_state?: 'none' | 'partial' | 'full';
  checked_in_at?: string;
  checked_in_by?: string;
  ip_address?: string;
  device_hash?: string;
}

export interface EventVerification {
  event_id: string;
  distinct_paid_checked_in_attendees: number;
  exclusions: string[];
  evidence_refs: string[];
  valid_for_scout: boolean;
  validation_status: 'pending' | 'verified' | 'rejected' | 'risk_review';
  verified_by?: string;
  verified_at?: string;
  review_deadline?: string;
  risk_review_id?: string;
}

export interface HostOffer {
  id: string;
  event_id: string;
  offered_rate_cop: number;
  accepted_rate_cop?: number;
  service_starts_at: string;
  service_ends_at: string;
  cancellation_policy_version: string;
  offer_status: 'offered' | 'accepted' | 'declined' | 'cancelled';
  accepted_host_uid?: string;
  accepted_at?: string;
  proposed_substitute_uid?: string;
  approved_substitute_uid?: string;
  rejection_reason?: string;
}

export interface HostReport {
  id: string;
  event_id: string;
  host_uid: string;
  checkin_evidence_ref?: string;
  service_completed: boolean;
  operational_report?: string;
  incident_refs?: string[];
  reviewed_by?: string;
  reviewed_at?: string;
}

export interface Venue {
  id: string;
  name: string;
  address: string;
  zone: string;
  lat: number;
  lng: number;
  status: 'active' | 'inactive';
  nit?: string;
  branch_key?: string;
  normalized_address?: string;
  origin_scout_uid?: string;
  affiliation_status?: 'registered' | 'qualified' | 'signed' | 'verified' | 'first_event_completed' | 'active' | 'inactive' | 'terminated';
  agreed_weekdays?: string[];
  bar_package_price_cop?: number;
  bar_price_tax_included?: boolean;
  included_consumptions?: number;
  cocktails?: NightMenuCocktail[];
  contract_id?: string;
  territorial_terms?: string;
  termination_at?: string;
  termination_reason?: string;
  // Campos de contenido público, borrador y staff (Paso 2 y 10)
  description?: string;
  photos?: string[];
  dressCode?: string;
  accessibility?: string;
  parkingInfo?: string;
  tablesCount?: number;
  /** Capacidad de asistentes por noche. Campo legado: se deriva de `tablesCount * 2`. */
  capacity?: number;
  publicPublished?: boolean;
  draftContent?: Record<string, any>;
  staffUids?: string[];
  ownerUid?: string;
}

export interface Lead {
  id: string;
  name: string;
  contactName: string;
  status: 'lead' | 'negotiating' | 'signed' | 'archived';
  sales_uid: string; // Propietario comercial original (se mantiene para retrocompatibilidad)
  scout_uid?: string; // Mapeo explícito para B2B Scout
  venue_id?: string;
  attribution_status?: 'assigned' | 'verified' | 'disputed';
  commission: number;
  phone?: string;
  zone?: string;
  notes?: string;
  tablesCount?: number;
  preferredDay?: 'martes' | 'miércoles' | 'jueves';
  venueId?: string;
  venue_request_id?: string;
  next_action_at?: string; // YYYY-MM-DD (America/Bogota)
  last_contact_at?: string; // ISO string
  next_action_note?: string;
  stage_updated_at?: string;
  lost_reason?: string;
  archived_at?: string;
  createdAt?: string;
  updatedAt?: string;
  registered_at?: string;
  signed_at?: string;
  verified_at?: string;
  first_valid_event_at?: string;
  activation_month?: string; // Formato YYYY-MM en America/Bogota
  policy_version?: string;
  cohort_tier?: 1 | 2 | 3;
  retention_review_at?: string;
  retention_window_ends_at?: string;
  valid_event_count?: number;
  residual_accrued_count?: number;
  milestone_status?: {
    A: MilestoneState;
    B: MilestoneState;
    C: MilestoneState;
  };
  risk_review_id?: string;
}

export interface LeadHistoryEvent {
  id: string;
  leadId: string;
  type: 'created' | 'status_change' | 'contact_logged' | 'detail_updated' | 'venue_requested' | 'venue_created';
  fromStatus?: string;
  toStatus?: string;
  byUid: string;
  byName?: string;
  note?: string;
  at: string;
}

export interface VenueRequest {
  id: string;
  leadId: string;
  name: string;
  address: string;
  zone: string;
  lat: number;
  lng: number;
  requestedByUid: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface LeadsSyncMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export function cleanFirestoreData(obj: any): any {
  if (obj === null || obj === undefined) return null;
  // Preservar instancias de Date
  if (obj instanceof Date) return obj;
  // Preservar FieldValues de Firestore (deleteField, serverTimestamp, arrayUnion, etc.)
  if (typeof obj === 'object' && (obj.constructor?.name === 'FieldValue' || '_methodName' in obj || typeof obj.isEqual === 'function')) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => cleanFirestoreData(item)).filter(item => item !== undefined);
  }
  if (typeof obj === 'object' && (obj.constructor === Object || !obj.constructor)) {
    const cleaned: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = cleanFirestoreData(value);
      }
    }
    return cleaned;
  }
  return obj;
}

/**
 * Campos de perfil y estado operativo que el propio cliente tiene permitido
 * modificar sin tocar atributos sensibles (nfts, wallet_address, matches, trustTier, role, hasTicket).
 */
export const CLIENT_ALLOWED_USER_FIELDS: (keyof User)[] = [
  'name',
  'email',
  'username',
  'age',
  'birthDate',
  'zodiacSign',
  'bio',
  'gender',
  'orientation',
  'favoriteCocktail',
  'preferredZones',
  'ageRangePreference',
  'linkedinUrl',
  'linkedinSlug',
  'linkedinHeadline',
  'linkedinVerified',
  'linkedinVerifiedAt',
  'profession',
  'safeword',
  'privacySettings',
  'legalConsents',
  'photoURL',
  'serviceRequests',
  'icebreakers',
  'satisfactionFeedback',
  'activeEventId',
  'activeWaitlist',
  'activeReservation',
  'reservationsHistory',
  'postEventState',
  'paymentPending',
  'paymentMethod',
  'paymentReference',
  'paymentReviewId',
  'paymentSubmittedAt',
  'emergencyContact',
  'kycStatus',
  'kycReviewId',
  'verificationMethod',
  'isPendingManualReview'
];

export interface NequiPaymentReviewInput {
  uid: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  eventId: string;
  venueName: string;
  amountCop: number;
  reference: string;
  proofImage: string;
  activeReservation?: any | null;
  ocrSummary?: NequiOcrSummaryData;
}

export type NequiPaymentDecision = 'approved' | 'rejected';

export interface NequiOcrSummaryData {
  verdict: 'match' | 'partial' | 'mismatch' | 'unreadable';
  confidence: number;
  extractedReference: string | null;
  extractedAmountCop: number | null;
  extractedPhoneLast4: string | null;
  extractedDateText: string | null;
  amountMatches: boolean;
  phoneMatches: boolean;
  nequiKeywordsFound: number;
  scannedAt: string;
}

export interface NequiPaymentReview {
  reviewId: string;
  uid: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  eventId: string;
  venueName: string;
  amountCop: number;
  reference: string;
  proofImage: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  rejectionReason?: string;
  ocrSummary?: NequiOcrSummaryData;
}

export type NequiPaymentReviewStatus = 'pending' | 'approved' | 'rejected';

export class DatabaseInterface {
  memoryDb?: any;

  constructor() {}

  private _getFirestore() {
    return RondaServices.db;
  }

  // --- Usuarios ---
  async getUser(userId: string): Promise<User | null> {
    const docRef = doc(this._getFirestore(), 'users', userId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? (docSnap.data() as User) : null;
  }

  async saveUser(user: User): Promise<User> {
    const docRef = doc(this._getFirestore(), 'users', user.uid);
    const sanitized = cleanFirestoreData(user);
    await setDoc(docRef, sanitized, { merge: true });
    return user;
  }

  // --- Actualización de perfil con whitelist explícito ---
  // Evita `updateDoc` si el documento aún no existe (usa `setDoc` con `merge: true`).
  // Filtra campos según whitelist para no tocar datos sensibles desde el cliente.
  async updateUserProfile(uid: string, fields: Partial<User>): Promise<void> {
    if (!uid || uid === 'guest') return;
    const docRef = doc(this._getFirestore(), 'users', uid);
    const rawPatch: Record<string, any> = {};

    for (const k of CLIENT_ALLOWED_USER_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(fields, k)) {
        const val = fields[k];
        if (val === null) {
          rawPatch[k] = deleteField();
        } else if (val !== undefined) {
          rawPatch[k] = cleanFirestoreData(val);
        }
      }
    }

    if (Object.keys(rawPatch).length === 0) return;

    try {
      await updateDoc(docRef, rawPatch);
    } catch (err: any) {
      // Si el documento users/{uid} aún no existe en Firestore, `allow update` devuelve
      // `permission-denied` (por `resource != null`) o `not-found`. Verificamos existencia
      // real y creamos el perfil inicial conforme a las reglas antes de rendirnos.
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      const maybeMissing = code === 'not-found'
        || code === 'permission-denied'
        || msg.includes('No document to update');
      if (maybeMissing) {
        const existingSnap = await getDoc(docRef).catch(() => null);
        if (existingSnap && !existingSnap.exists()) {
          const safeFields: Record<string, any> = {};
          for (const k of Object.keys(fields)) {
            if (k === 'kycReviewId' || k === 'isPendingManualReview' || k === 'kycStatus') continue;
            if (CLIENT_ALLOWED_USER_FIELDS.includes(k as any)) {
              safeFields[k] = (fields as Record<string, any>)[k];
            }
          }
          const authEmail = RondaServices.auth?.currentUser?.email;
          if (authEmail) safeFields.email = authEmail;
          const fallbackData = cleanFirestoreData({
            uid,
            role: 'client',
            hasTicket: false,
            trustTier: 0,
            isVerified: false,
            isPendingManualReview: false,
            kycStatus: 'not_started',
            createdAt: new Date().toISOString(),
            ...safeFields
          });
          await setDoc(docRef, fallbackData);
          return;
        }
      }
      throw err;
    }
  }

  // --- Pagos Nequi (verificación manual) ---

  /**
   * Registra una solicitud de revisión de pago Nequi enviada por el cliente.
   * Crea paymentReviews/{reviewId} y marca users/{uid} como pago pendiente
   * (sin otorgar hasTicket: eso solo lo decide el staff al resolver).
   */
  async submitNequiPaymentReview(input: NequiPaymentReviewInput): Promise<{ reviewId: string }> {
    const db = this._getFirestore();
    if (!db) throw new Error('Firestore no disponible');
    const reviewId = `nequi_${input.uid}_${Date.now()}`;
    const now = new Date().toISOString();
    const userRef = doc(db, 'users', input.uid);
    const existingUser = await getDoc(userRef).catch(() => null);
    if (existingUser && !existingUser.exists()) {
      await this.updateUserProfile(input.uid, { name: input.userName || 'Miembro RONDA' });
    }

    const batch = writeBatch(db);

    const reviewRef = doc(db, 'paymentReviews', reviewId);
    batch.set(reviewRef, cleanFirestoreData({
      reviewId,
      uid: input.uid,
      userName: input.userName || '',
      userEmail: input.userEmail || '',
      userPhone: input.userPhone || '',
      eventId: input.eventId,
      venueName: input.venueName,
      amountCop: input.amountCop,
      reference: input.reference,
      proofImage: input.proofImage,
      status: 'pending',
      createdAt: now
    }));

    batch.update(userRef, {
      paymentPending: true,
      paymentMethod: 'nequi',
      paymentReviewId: reviewId,
      paymentReference: input.reference,
      paymentSubmittedAt: now,
      activeEventId: input.eventId,
      activeWaitlist: deleteField(),
      activeReservation: input.activeReservation ? cleanFirestoreData(input.activeReservation) : null
    });

    await batch.commit();
    console.log('[DB] Revisión de pago Nequi registrada:', reviewId);
    return { reviewId };
  }

  /**
   * Resuelve una revisión de pago Nequi (aprueba o rechaza) de forma transaccional.
   * Solo staff (superadmin/admin) debe invocarlo; las reglas de Firestore lo blindan.
   */
  async resolveNequiPaymentReview(
    reviewId: string,
    decision: NequiPaymentDecision,
    reviewerUid: string,
    notes?: string
  ): Promise<void> {
    const db = this._getFirestore();
    if (!db) throw new Error('Firestore no disponible');
    const reviewRef = doc(db, 'paymentReviews', reviewId);
    const reviewSnap = await getDoc(reviewRef);
    if (!reviewSnap.exists()) throw new Error('Revisión de pago no encontrada');
    const reviewData = reviewSnap.data() as { uid: string; amountCop: number };
    const uid = reviewData.uid;
    const now = new Date().toISOString();
    const approved = decision === 'approved';
    const batch = writeBatch(db);

    batch.update(reviewRef, {
      status: approved ? 'approved' : 'rejected',
      resolvedAt: now,
      resolvedBy: reviewerUid,
      ...(notes && !approved ? { rejectionReason: notes } : {}),
      ...(approved ? { rejectionReason: deleteField() } : {})
    });

    const userRef = doc(db, 'users', uid);
    if (approved) {
      batch.update(userRef, {
        hasTicket: true,
        paymentPending: false,
        paymentMethod: 'nequi',
        paymentStatus: 'approved',
        paymentRejectionReason: deleteField(),
        updatedAt: now
      });
    } else {
      batch.update(userRef, {
        hasTicket: false,
        paymentPending: false,
        paymentStatus: 'rejected',
        paymentRejectionReason: notes ?? '',
        updatedAt: now
      });
    }

    await batch.commit();
    console.log(`[DB] Revisión de pago Nequi ${decision}:`, reviewId);
  }

  // --- Lectura y suscripción de revisiones de pago Nequi ---

  async getPaymentReviews(statusFilter: 'pending' | 'approved' | 'rejected' = 'pending'): Promise<NequiPaymentReview[]> {
    const db = this._getFirestore();
    if (!db) throw new Error('Firestore no disponible');
    const colRef = collection(db, 'paymentReviews');
    const q = query(colRef, where('status', '==', statusFilter));
    const snap = await getDocs(q);
    return snap.docs.map(doc => ({
      reviewId: doc.id,
      ...doc.data()
    } as NequiPaymentReview)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getPaymentReviewById(reviewId: string): Promise<NequiPaymentReview | null> {
    const db = this._getFirestore();
    if (!db) throw new Error('Firestore no disponible');
    const docRef = doc(db, 'paymentReviews', reviewId);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    return { reviewId: docSnap.id, ...docSnap.data() } as NequiPaymentReview;
  }

  subscribeToPaymentReviews(callback: (reviews: NequiPaymentReview[]) => void, onError?: (err: Error) => void): Unsubscribe {
    const db = this._getFirestore();
    if (!db) {
      if (onError) onError(new Error('Firestore no disponible'));
      return () => {};
    }
    const colRef = collection(db, 'paymentReviews');
    const q = query(colRef, orderBy('createdAt', 'desc'));
    return onSnapshot(q, {
      next: (snap) => {
        const reviews = snap.docs.map(doc => ({
          reviewId: doc.id,
          ...doc.data()
        } as NequiPaymentReview));
        callback(reviews);
      },
      error: onError
    });
  }

  subscribeToUser(uid: string, callback: (user: User) => void, onError?: (err: Error) => void): Unsubscribe {
    const db = this._getFirestore();
    if (!db || !uid) {
      if (onError) onError(new Error('Firestore o UID no disponible'));
      return () => {};
    }
    const userRef = doc(db, 'users', uid);
    return onSnapshot(userRef, {
      next: (snap) => {
        if (snap.exists()) {
          callback({ uid: snap.id, ...snap.data() } as User);
        }
      },
      error: onError
    });
  }

  async countUsers(): Promise<number> {
    try {
      const colRef = collection(this._getFirestore(), 'users');
      const snapshot = await getCountFromServer(colRef);
      return snapshot.data().count;
    } catch (err) {
      console.warn('[DB] Fallback a getDocs para conteo de usuarios:', err);
      try {
        const snap = await getDocs(collection(this._getFirestore(), 'users'));
        return snap.docs.length;
      } catch (innerErr) {
        console.error('[DB] Error contando usuarios:', innerErr);
        return 0;
      }
    }
  }

  /** Asigna número de Miembro Fundador usando transacción atómica de Firestore.
   *  Solo el servidor debe llamar a esto después de confirmar asistencia efectiva.
   *  Retorna el número asignado (1-100) o null si no es elegible.
   */
  async assignFounderNumber(uid: string, eventId: string): Promise<number | null> {
    const fs = this._getFirestore();
    const userRef = doc(fs, 'users', uid);
    const eventRef = doc(fs, 'events', eventId);

    try {
      const result = await this.executeTransaction(async (transaction) => {
        const userDoc = await transaction.get(userRef);
        const eventDoc = await transaction.get(eventRef);

        if (!userDoc.exists() || !eventDoc.exists()) {
          return null;
        }

        const user = userDoc.data() as User;
        const event = eventDoc.data() as RondaEvent;

        // Verificar que el usuario asistió efectivamente a este evento
        if (!user.activeEventId || user.activeEventId !== eventId) {
          return null;
        }

        // Verificar que aún no tiene número de fundador
        if (user.isFoundingMember || user.founderNumber !== undefined) {
          return null;
        }

        // Contar asistentes confirmados a este evento (checked-in)
        let checkedInCount = 0;
        const bookingsSnap = await getDocs(query(collection(fs, 'users'), where('activeReservation.eventId', '==', eventId)));
        bookingsSnap.forEach((docSnap: QueryDocumentSnapshot) => {
          const reservation = docSnap.data() as any;
          if (reservation && reservation.status === 'checked_in') {
            checkedInCount++;
          }
        });

        // El usuario debe haber estado checked in para ser elegible
        // (o ser el anfitrión/usuario principal del evento)
        if (checkedInCount === 0 && user.uid !== event.hostUid) {
          return null;
        }

        // Obtener el próximo número disponible (1-100)
        // Buscar el último número asignado en la colección founderNumbers
        const founderCol = collection(fs, 'founderNumbers');
        const founderSnap = await getDocs(founderCol);
        let nextNumber = 1;

        if (founderSnap.size > 0) {
          // Encontrar el número más alto ya asignado
          let maxAssigned = 0;
          founderSnap.forEach((docSnap: QueryDocumentSnapshot) => {
            const data = docSnap.data() as any;
            if (data && data.number && data.number > maxAssigned && data.number <= 100) {
              maxAssigned = data.number;
              // Verificar que este número no haya sido asignado a este usuario antes
              if (data.uid === uid) {
                // Ya tenía este número, no asignar de nuevo
                return;
              }
            }
          });
          nextNumber = maxAssigned + 1;
        }

        // Verificar límite de 100
        if (nextNumber > 100) {
          console.warn('[DB] Límite de 100 miembros fundadores alcanzado');
          return null;
        }

        // Asignar el número transaccionalmente
        const newNumber = nextNumber;
        transaction.set(doc(founderCol, uid), {
          uid,
          number: newNumber,
          eventId,
          assignedAt: new Date().toISOString(),
        }, { merge: true });

        // Marcar al usuario como miembro fundador
        transaction.update(userRef, {
          isFoundingMember: true,
          founderNumber: newNumber,
        });

        return newNumber;
      });

      return result;
    } catch (err) {
      console.error('[DB] Error en transacción de fundador:', err);
      return null;
    }
  }

  /** Ejecutar una transacción de Firestore atómica. */
  private async executeTransaction<Result>(
    transactionFn: (transaction: Transaction) => Promise<Result>
  ): Promise<Result | null> {
    const fs = this._getFirestore();
    try {
      return await runTransaction(fs, transactionFn);
    } catch (err) {
      console.error('[DB] Error ejecutando transacción:', err);
      return null;
    }
  }

  // --- Eventos / Salas ---
  async getEvent(eventId: string): Promise<RondaEvent | null> {
    const docRef = doc(this._getFirestore(), 'events', eventId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? (docSnap.data() as RondaEvent) : null;
  }
  
  async saveEvent(event: RondaEvent): Promise<RondaEvent> {
    const docRef = doc(this._getFirestore(), 'events', event.id);
    const cleanPayload = JSON.parse(JSON.stringify(event));
    await setDoc(docRef, cleanPayload, { merge: true });
    return event;
  }

  async cancelEvent(eventId: string, { actorUid, actorRole, reason }: { actorUid: string; actorRole: 'admin' | 'superadmin'; reason: string }): Promise<{ success: boolean; affectedBookingsCount: number }> {
    // Validación de reason (mín. 5, máx. 240 chars)
    if (reason.length < 5 || reason.length > 240) {
      throw new Error('El motivo de cancelación debe tener entre 5 y 240 caracteres.');
    }

    // Obtener el evento actual
    const eventDoc = await getDoc(doc(this._getFirestore(), 'events', eventId));
    if (!eventDoc.exists()) {
      throw new Error('El evento no existe.');
    }

    const event = eventDoc.data() as RondaEvent;

    // Guardas de estado: rechazar si ya es 'cancelled'
    if (event.status === 'cancelled') {
      throw new Error('El evento ya está cancelado.');
    }

    // Guardas de estado: rechazar si es 'completed' | 'finished'
    if (event.status === 'completed' || event.status === 'finished') {
      throw new Error('No se puede cancelar un evento completado o finalizado.');
    }

    // Guardas de estado: rechazar si es 'in_progress' | 'active' y actorRole !== 'superadmin'
    if ((event.status === 'in_progress' || event.status === 'active') && actorRole !== 'superadmin') {
      throw new Error('No se puede cancelar un evento en progreso a menos que seas superadmin.');
    }

    // Consultar bookings para este evento
    const bookingsSnap = await getDocs(query(collection(this._getFirestore(), 'users'), where('activeReservation.eventId', '==', eventId)));
    const bookingsToUpdate = bookingsSnap.docs.map(docSnap => {
      const u = { uid: docSnap.id, ...(docSnap.data() as any) } as any;
      return { uid: docSnap.id, reservation: u.activeReservation, user: u };
    }).filter(b => b.reservation && b.reservation.status !== 'cancelled');

    const affectedBookingsCount = bookingsToUpdate.length;

    // Usar writebatch atómico en chunks de 400
    const MAX_CHUNK = 400;
    const batchSize = Math.min(bookingsToUpdate.length, MAX_CHUNK);

    const batch = writeBatch(this._getFirestore());

    // Marcar eventos/{eventId}.status = 'cancelled' + metadata de auditoría
    const eventRef = doc(this._getFirestore(), 'events', eventId);
    batch.update(eventRef, {
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      cancelledBy: actorUid,
      cancelledByRole: actorRole,
      cancellationReason: reason,
      updatedAt: new Date().toISOString(),
    });

    // Marcar users/{uid}.activeReservation.status = 'cancelled'
    bookingsToUpdate.forEach((b, idx) => {
      const userRef = doc(this._getFirestore(), 'users', b.uid);
      batch.update(userRef, {
        'activeReservation.status': 'cancelled',
        'activeReservation.cancelledAt': new Date().toISOString(),
        'activeReservation.cancellationReason': reason,
      });
    });

    await batch.commit();

    // Mapear actorType para AuditLog (el tipo definido es: 'superadmin' | 'sales' | 'host' | 'scout' | 'system')
    const auditActorType: 'superadmin' | 'sales' | 'host' | 'scout' | 'system' = actorRole === 'superadmin' ? 'superadmin' : 'host';

    // Llamada segura a this.logAudit
    try {
      await this.logAudit({
        action: 'event_cancelled',
        actor_uid: actorUid,
        actor_type: auditActorType,
        entity_type: 'event',
        entity_id: eventId,
        new_state: {
          id: eventId,
          status: 'cancelled',
          cancelledAt: new Date().toISOString(),
          cancelledBy: actorUid,
          cancellationReason: reason,
          affectedBookingsCount,
        },
        timestamp: new Date().toISOString(),
        reason: reason,
      });
    } catch (auditErr) {
      console.warn('[DB] Error writing audit log for event cancellation:', auditErr);
    }

    return { success: true, affectedBookingsCount };
  }

  /**
   * Elimina permanentemente uno o varios eventos (solo Superadmin en firestore.rules).
   * Limpia reservas activas de usuarios vinculados y subcolección likes cuando sea posible.
   */
  async deleteEvents(
    eventIds: string[],
    { actorUid, actorRole }: { actorUid: string; actorRole: 'admin' | 'superadmin' }
  ): Promise<{ deletedCount: number; affectedBookingsCount: number }> {
    const uniqueIds = Array.from(new Set(eventIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return { deletedCount: 0, affectedBookingsCount: 0 };

    const fs = this._getFirestore();
    const now = new Date().toISOString();
    let affectedBookingsCount = 0;

    const eventDeleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    const sideEffectOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    for (const eventId of uniqueIds) {
      // 1. Limpiar reservas activas en users que apunten a este evento (best-effort)
      try {
        const bookingsSnap = await getDocs(
          query(collection(fs, 'users'), where('activeReservation.eventId', '==', eventId))
        );
        bookingsSnap.forEach((docSnap) => {
          const res = (docSnap.data() as any)?.activeReservation;
          if (res && res.status !== 'cancelled') {
            affectedBookingsCount++;
            sideEffectOps.push((b) =>
              b.update(doc(fs, 'users', docSnap.id), {
                'activeReservation.status': 'cancelled',
                'activeReservation.cancelledAt': now,
                'activeReservation.cancellationReason': 'Evento eliminado por administrador'
              })
            );
          }
        });
      } catch (err) {
        console.warn(`[DB] No se pudieron revisar reservas de ${eventId}:`, err);
      }

      // 2. Intentar borrar subcolección likes (best-effort)
      try {
        const likesSnap = await getDocs(collection(fs, 'events', eventId, 'likes'));
        likesSnap.forEach((likeDoc) => {
          sideEffectOps.push((b) => b.delete(doc(fs, 'events', eventId, 'likes', likeDoc.id)));
        });
      } catch {
        // Ignorar si no hay permisos sobre subcolección likes
      }

      // 3. Borrar documento del evento
      eventDeleteOps.push((b) => b.delete(doc(fs, 'events', eventId)));
    }

    const MAX_CHUNK = 400;
    for (let i = 0; i < eventDeleteOps.length; i += MAX_CHUNK) {
      const batch = writeBatch(fs);
      for (const applyOp of eventDeleteOps.slice(i, i + MAX_CHUNK)) {
        applyOp(batch);
      }
      await batch.commit();
    }

    if (sideEffectOps.length > 0) {
      try {
        for (let i = 0; i < sideEffectOps.length; i += MAX_CHUNK) {
          const batch = writeBatch(fs);
          for (const applyOp of sideEffectOps.slice(i, i + MAX_CHUNK)) {
            applyOp(batch);
          }
          await batch.commit();
        }
      } catch (sideErr) {
        console.warn('[DB] Limpieza secundaria tras eliminar evento(s) omitida:', sideErr);
      }
    }

    try {
      await this.logAudit({
        action: 'events_deleted',
        actor_uid: actorUid,
        actor_type: actorRole === 'superadmin' ? 'superadmin' : 'host',
        entity_type: 'event',
        entity_id: uniqueIds.join(','),
        new_state: { deletedIds: uniqueIds, deletedCount: uniqueIds.length, affectedBookingsCount },
        timestamp: now,
        reason: `Eliminación múltiple (${uniqueIds.length} evento(s))`
      });
    } catch (auditErr) {
      console.warn('[DB] Error writing audit log for events deletion:', auditErr);
    }

    return { deletedCount: uniqueIds.length, affectedBookingsCount };
  }

  async getUpcomingEvents(): Promise<any[]> {
    try {
      const colRef = collection(this._getFirestore(), 'events');
      const q = query(colRef, where('status', 'in', ['upcoming', 'active', 'waiting', 'in_progress']));
      const snap = await getDocs(q);
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (e) {
      console.warn("getUpcomingEvents con query optimizado falló, usando fallback:", e);
      try {
        const colRef = collection(this._getFirestore(), 'events');
        const snap = await getDocs(colRef);
        const events: any[] = [];
        snap.forEach(doc => {
          const data = doc.data();
          if (data.status === 'upcoming' || data.status === 'active' || data.status === 'waiting' || data.status === 'in_progress') {
            events.push({ id: doc.id, ...data });
          }
        });
        return events;
      } catch (fallbackErr) {
        console.error("Fallback de getUpcomingEvents falló:", fallbackErr);
        return [];
      }
    }
  }

  async getEventsForVenue(venueId: string): Promise<RondaEvent[]> {
    try {
      const colRef = collection(this._getFirestore(), 'events');
      const q = query(colRef, where('venueId', '==', venueId));
      const snap = await getDocs(q);
      const events: RondaEvent[] = [];
      snap.forEach(docSnap => {
        events.push({ id: docSnap.id, ...(docSnap.data() as any) });
      });
      return events;
    } catch (e) {
      console.warn("getEventsForVenue falló:", e);
      return [];
    }
  }

  subscribeToEventsForVenue(venueId: string, callback: (events: RondaEvent[]) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'events');
    const q = query(colRef, where('venueId', '==', venueId));
    return onSnapshot(q, (snap) => {
      const events = snap.docs.map(d => ({ ...(d.data() as Omit<RondaEvent, 'id'>), id: d.id }));
      events.sort((a, b) => (a.dayDate || '').localeCompare(b.dayDate || ''));
      callback(events);
    }, (error) => {
      console.error(`[DB] Error suscribiendo eventos del local ${venueId}:`, error);
    });
  }

  async getAllEvents(): Promise<RondaEvent[]> {
    try {
      const colRef = collection(this._getFirestore(), 'events');
      const snap = await getDocs(colRef);
      const events: RondaEvent[] = [];
      snap.forEach(docSnap => {
        events.push({ id: docSnap.id, ...(docSnap.data() as any) });
      });
      return events;
    } catch (e) {
      console.warn("getAllEvents falló:", e);
      return [];
    }
  }

  async getBookingsForEvent(eventId: string): Promise<{ user: User; reservation: Reservation }[]> {
    try {
      const colRef = collection(this._getFirestore(), 'users');
      const q = query(colRef, where('activeReservation.eventId', '==', eventId));
      const snap = await getDocs(q);
      const list: { user: User; reservation: Reservation }[] = [];
      snap.forEach(docSnap => {
        const u = { uid: docSnap.id, ...(docSnap.data() as any) } as User;
        if (u.activeReservation) {
          list.push({ user: u, reservation: u.activeReservation });
        }
      });
      return list;
    } catch (e) {
      console.warn("getBookingsForEvent falló:", e);
      return [];
    }
  }


  async joinEvent(eventId: string, userId: string): Promise<RondaEvent> {
    const event = await this.getEvent(eventId);
    if (!event) throw new Error("El evento no existe.");
    
    if (!event.participants) {
      event.participants = [];
    }
    
    if (!event.participants.includes(userId)) {
      event.participants.push(userId);
    }
    
    await this.saveEvent(event);
    
    const userDoc = await this.getUser(userId);
    if (userDoc) {
      userDoc.activeEventId = eventId;
      await this.saveUser(userDoc);
    }
    
    return event;
  }

  // Registra el voto/like de un participante hacia otro.
  // Escribe en events/{eventId}/likes/{fromUid}_{toUid}: el prefijo del id
  // coincide con request.auth.uid, tal y como exigen las reglas de Firestore
  // (cada usuario escribe únicamente su propio like) y como leen tanto el
  // serverless process-matches como el fallback local ($0).
  async pushLike(eventId: string, fromUid: string, toUid: string, isYes: boolean): Promise<void> {
    const likeId = `${fromUid}_${toUid}`;
    const ref = doc(this._getFirestore(), 'events', eventId, 'likes', likeId);
    await setDoc(ref, { from: fromUid, to: toUid, like: isYes }, { merge: true });
  }

  async processEventMatches(eventId: string): Promise<{ matchedPairsCount: number }> {
    console.log(`[DB] Calculando matches mutuos para el evento: ${eventId}...`);
    
    // 1. Intentar delegar al backend (Vercel API) por seguridad si está configurado
    if ((import.meta as any).env?.VITE_VERCEL_API_URL) {
      try {
        const { API } = await import('./api-client.js');
        if (API.isConfigured) {
          console.log('[DB] Ejecutando processEventMatches via Vercel Serverless API...');
          const result = await API.post<{ matchedPairsCount: number }>('/api/process-matches', { eventId });
          console.log(`[DB] Matches calculados en servidor: ${result.matchedPairsCount}`);
          return result;
        }
      } catch (err) {
        console.warn("[DB] Falló llamada a Vercel API para matches, usando fallback local:", err);
      }
    }

    // 2. Fallback: Procesamiento local en cliente ($0 sin Cloud Functions, fallback robusto)
    console.log(`[DB] Usando fallback local ($0) para calcular matches...`);
    try {
      const fs = this._getFirestore();
      const likesCol = collection(fs, 'events', eventId, 'likes');
      const likesSnap = await getDocs(likesCol);
      
      // PROTECCIÓN DE BANDA ANCHA (Spark Tier): Evita procesar cientos de miles de docs en local.
      if (likesSnap.size > 500) {
        throw new Error('Demasiados likes para procesar en cliente (Fallback local abortado para proteger ancho de banda). Por favor, contacta a soporte o revisa el estado de Vercel API.');
      }
      
      const likesList: { id?: string; from: string; to: string; like: boolean }[] = [];
      
      likesSnap.forEach(snap => {
        const d = snap.data();
        if (d && d.to) {
          // SEGURIDAD: se pasa el `id` del documento (prefijo {uid}_{target}
          // autenticado por Firestore). El `from` NO se deriva de `d.from` (
          // controlado por el emisor, spoofeable).
          likesList.push({ id: snap.id, from: d.from, to: d.to, like: Boolean(d.like) });
        }
      });

      const mutualMatches = Matches.findMutualMatchesFromLikes(likesList);
      if (mutualMatches.length > 0) {
        const batch = writeBatch(fs);
        for (const match of mutualMatches) {
          const u1Ref = doc(fs, 'users', match.user1);
          const u2Ref = doc(fs, 'users', match.user2);
          batch.update(u1Ref, { matches: arrayUnion(match.user2) });
          batch.update(u2Ref, { matches: arrayUnion(match.user1) });
        }
        await batch.commit();
      }
      return { matchedPairsCount: mutualMatches.length };
    } catch (err) {
      console.error("[DB] Error procesando matches mutuos en fallback:", err);
      return { matchedPairsCount: 0 };
    }
  }

  // Día siguiente al evento a las 10:00 AM (America/Bogota) como Firestore Timestamp.
  private computeVoteCutoff(): Timestamp {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(now);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const y = get('year');
    const m = get('month') - 1;
    const d = get('day');
    const cutoff = new Date(y, m, d + 1, 10, 0, 0, 0);
    return Timestamp.fromDate(cutoff);
  }

  async confirmarSala(eventId: string, usersConfirmed: string[]): Promise<{ event: RondaEvent; matchesCount: number } | null> {
    console.log(`[DB] Confirmando sala y finalizando evento: ${eventId}...`);
    
    let event = await this.getEvent(eventId);
    if (!event) return null;
    
    event.status = 'finished';
    event.participants = usersConfirmed;
    if (!event.voteCutoffAt) {
      event.voteCutoffAt = this.computeVoteCutoff();
    }

    // Inicializar/actualizar postEventState con estado limpio al finalizar la noche
    if (!event.postEventState) {
      event.postEventState = {
        eventId: event.id,
        venueName: event.venueName || '',
        dayDate: event.dayDate || '',
        revealTimeIso: '',
        isRevealed: false,
        isLetterBurned: false,
        chatExpiresAtIso: '',
        chatHistory: [],
        secondDateBooking: null,
        matches: [],
        resting: []
      };
    } else {
      event.postEventState.activeMatches = [];
      event.postEventState.resting = [];
    }
    await this.saveEvent(event);
    
    // 1. Procesar matches mutuos de forma autónoma en cliente ($0 sin Cloud Functions)
    const matchResult = await this.processEventMatches(eventId);

    // 2. Certificados Digitales Proof-of-Attendance
    // SEGURIDAD: la emisión de NFTs se eliminó de este flujo de cliente. Generar
    // aquí un `proofHash` aleatorio y empujarlo al array `nfts` permitía forjar
    // prueba de asistencia sin pasar por el mint de servidor (saludable/verificable).
    // La emisión real se hace únicamente vía la API serverless `POST /api/mint-nft`
    // (requiere rol admin + firma on-chain). Además, las reglas de Firestore
    // (`clientTouchedSensitive`) ya impiden que un cliente modifique su campo `nfts`.

    return { event, matchesCount: matchResult.matchedPairsCount };
  }

  subscribeToEvent(eventId: string, callback: (data: RondaEvent) => void): Unsubscribe | Function {
    const docRef = doc(this._getFirestore(), 'events', eventId);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        callback({ id: docSnap.id, ...(docSnap.data() as any) } as RondaEvent);
      }
    }, (error) => {
      console.error("Error en suscripción de Firestore:", error);
    });
    
    return unsubscribe;
  }

  subscribeToBookings(eventId: string, callback: (bookings: { user: User; reservation: Reservation }[]) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'users');
    const q = query(colRef, where('activeReservation.eventId', '==', eventId));
    return onSnapshot(q, (snap) => {
      const list: { user: User; reservation: Reservation }[] = [];
      snap.forEach(docSnap => {
        const u = { uid: docSnap.id, ...(docSnap.data() as any) } as User;
        if (u.activeReservation) {
          list.push({ user: u, reservation: u.activeReservation });
        }
      });
      callback(list);
    }, (err) => {
      console.warn('[DB] Error en suscripción a reservas:', err);
    });
  }

  // --- Chats Efímeros Post-Evento (48h en UI / 72h TTL en Firestore Rules) ---
  buildMatchChatId(eventId: string, uid1: string, uid2: string): string {
    const sorted = [uid1, uid2].sort().join('_');
    const safeEvent = (eventId || 'ronda').replace(/[^a-zA-Z0-9_-]/g, '');
    return `chat_${safeEvent}_${sorted}`;
  }

  async ensureMatchChat(
    eventId: string,
    myUid: string,
    partnerUid: string,
    expiresAtMs?: number
  ): Promise<{ chatId: string; chatExpiresAtMs: number }> {
    const fs = this._getFirestore();
    const chatId = this.buildMatchChatId(eventId, myUid, partnerUid);
    const chatRef = doc(fs, 'chats', chatId);
    const defaultExpMs = expiresAtMs && expiresAtMs > Date.now()
      ? expiresAtMs
      : Date.now() + 48 * 3600000;

    try {
      const snap = await getDoc(chatRef);
      if (snap.exists()) {
        const data = snap.data() as any;
        const expMs = data.chatExpiresAt?.toMillis?.()
          || data.expiresAt?.toMillis?.()
          || defaultExpMs;
        return { chatId, chatExpiresAtMs: expMs };
      }
    } catch {
      // Si el doc aún no existe, firestore.rules rechaza getDoc sobre resource null;
      // procedemos a crear el documento con allow create.
    }

    const nowMs = Date.now();
    const revealTs = Timestamp.fromMillis(nowMs - 60000);
    const expiresTs = Timestamp.fromMillis(defaultExpMs);
    const participants = [myUid, partnerUid].sort();

    try {
      await setDoc(chatRef, {
        id: chatId,
        eventId: eventId || 'ronda',
        participants,
        createdAt: Timestamp.fromMillis(nowMs),
        revealAt: revealTs,
        chatExpiresAt: expiresTs,
        lastMessage: '',
        updatedAt: Timestamp.fromMillis(nowMs)
      });
    } catch (createErr) {
      // Posible carrera si el otro participante lo creó justo al mismo tiempo
      const retrySnap = await getDoc(chatRef);
      if (!retrySnap.exists()) throw createErr;
      const data = retrySnap.data() as any;
      return {
        chatId,
        chatExpiresAtMs: data.chatExpiresAt?.toMillis?.() || defaultExpMs
      };
    }

    return { chatId, chatExpiresAtMs: defaultExpMs };
  }

  subscribeToChatMessages(
    chatId: string,
    callback: (messages: { id: string; senderId: string; text: string; timestamp: number }[]) => void,
    onError?: (err: any) => void
  ): Unsubscribe {
    const fs = this._getFirestore();
    const q = query(
      collection(fs, 'chats', chatId, 'messages'),
      orderBy('timestamp', 'asc')
    );
    return onSnapshot(q, (snap) => {
      const list: { id: string; senderId: string; text: string; timestamp: number }[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as any;
        list.push({
          id: docSnap.id,
          senderId: String(d.senderId || ''),
          text: String(d.text || ''),
          timestamp: typeof d.timestamp === 'number'
            ? d.timestamp
            : (d.createdAt?.toMillis?.() || Date.now())
        });
      });
      callback(list);
    }, (err) => {
      console.error('[DB] Error en suscripción a chat:', err);
      onError?.(err);
    });
  }

  async sendChatMessage(chatId: string, senderId: string, text: string): Promise<void> {
    const fs = this._getFirestore();
    const nowMs = Date.now();
    await addDoc(collection(fs, 'chats', chatId, 'messages'), {
      senderId,
      text,
      createdAt: Timestamp.fromMillis(nowMs),
      timestamp: nowMs
    });
    try {
      await updateDoc(doc(fs, 'chats', chatId), {
        lastMessage: text.slice(0, 140),
        updatedAt: Timestamp.fromMillis(nowMs)
      });
    } catch (err) {
      console.warn('[DB] Mensaje enviado pero no se actualizó lastMessage:', err);
    }
  }

  // --- Venues (Red) ---
  async getVenues(): Promise<Venue[]> {
    try {
      const snap = await getDocs(collection(this._getFirestore(), 'venues'));
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as Venue));
    } catch (e) {
      console.error("[DB] Error obteniendo venues:", e);
      return [];
    }
  }

  subscribeToVenues(callback: (venues: Venue[]) => void, onError?: (err: Error) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'venues');
    return onSnapshot(colRef, (snap) => {
      const venues = snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as Venue));
      callback(venues);
    }, (err) => {
      console.error("[DB] Error en suscripción a venues:", err);
      onError?.(err);
    });
  }

  subscribeToVenue(venueId: string, callback: (venue: Venue | null) => void): Unsubscribe {
    const docRef = doc(this._getFirestore(), 'venues', venueId);
    return onSnapshot(docRef, (snap) => {
      callback(snap.exists() ? ({ ...(snap.data() as Omit<Venue, 'id'>), id: snap.id }) : null);
    }, (error) => {
      console.error(`[DB] Error suscribiendo el local ${venueId}:`, error);
    });
  }

  // Conversión Lead -> Venue oficial (Tarea 3 CRM). Requiere permiso de escritura
  // en `venues` (superadmin según firestore.rules).
  async saveVenue(venue: Venue): Promise<void> {
    const docRef = doc(this._getFirestore(), 'venues', venue.id);
    const sanitized = cleanFirestoreData({
      ...venue,
      updatedAt: new Date().toISOString()
    });
    await setDoc(docRef, sanitized, { merge: true });
  }

  // --- Leads (CRM) ---
  async getLeads(salesUid?: string): Promise<Lead[]> {
    try {
      const colRef = collection(this._getFirestore(), 'leads');
      const q = salesUid ? query(colRef, where('sales_uid', '==', salesUid)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as Lead));
    } catch (e) {
      console.error("[DB] Error obteniendo leads:", e);
      return [];
    }
  }

  subscribeToLeads(
    callback: (leads: Lead[], meta?: LeadsSyncMeta) => void,
    salesUid?: string,
    onError?: (err: Error) => void
  ): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'leads');
    const q = salesUid ? query(colRef, where('sales_uid', '==', salesUid)) : colRef;
    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const leads = snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as Lead));
        const meta: LeadsSyncMeta = {
          fromCache: !!snap.metadata?.fromCache,
          hasPendingWrites: !!snap.metadata?.hasPendingWrites
        };
        callback(leads, meta);
      },
      (err) => {
        console.error("[DB] Error en suscripción a leads:", err);
        onError?.(err);
      }
    );
  }

  async saveLead(lead: Lead): Promise<void> {
    const docRef = doc(this._getFirestore(), 'leads', lead.id);
    const sanitized = cleanFirestoreData({
      ...lead,
      updatedAt: new Date().toISOString()
    });
    await setDoc(docRef, sanitized, { merge: true });
  }

  async deleteLead(leadId: string): Promise<void> {
    const docRef = doc(this._getFirestore(), 'leads', leadId);
    await deleteDoc(docRef);
  }

  // --- Acquisition Metrics ---
  async getLeadsForAcquisition(): Promise<any> {
    try {
      const colRef = collection(this._getFirestore(), 'leads');
      const q = query(colRef);
      return await getDocs(q);
    } catch (e) {
      console.error("[DB] Error obteniendo leads para adquisición:", e);
      return { docs: [] };
    }
  }

  async updateLeadStatus(
    leadId: string,
    status: 'lead' | 'negotiating' | 'signed' | 'archived',
    extra?: Partial<Lead>
  ): Promise<void> {
    const now = new Date().toISOString();
    const docRef = doc(this._getFirestore(), 'leads', leadId);
    const payload = cleanFirestoreData({
      ...(extra || {}),
      status,
      stage_updated_at: now,
      updatedAt: now
    });
    await setDoc(docRef, payload, { merge: true });
  }

  async appendLeadEvent(
    leadId: string,
    event: Omit<LeadHistoryEvent, 'id' | 'leadId' | 'at'> & { at?: string }
  ): Promise<void> {
    try {
      const eventId =
        'ev_' +
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const docRef = doc(this._getFirestore(), 'leads', leadId, 'history', eventId);
      const record: LeadHistoryEvent = cleanFirestoreData({
        ...event,
        id: eventId,
        leadId,
        at: event.at || new Date().toISOString()
      });
      await setDoc(docRef, record);
    } catch (e) {
      console.warn("[DB] No se pudo anexar evento de historial del lead:", e);
    }
  }

  async getLeadHistory(leadId: string): Promise<LeadHistoryEvent[]> {
    try {
      const colRef = collection(this._getFirestore(), 'leads', leadId, 'history');
      const snap = await getDocs(colRef);
      const list = snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as LeadHistoryEvent));
      return list.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    } catch (e) {
      console.warn("[DB] Error leyendo historial de lead:", e);
      return [];
    }
  }

  /**
   * Conversión atómica Lead -> Venue oficial (P1-14) mediante writeBatch.
   */
  async convertLeadToVenueBatch(venue: Venue, lead: Lead): Promise<void> {
    const fs = this._getFirestore();
    const batch = writeBatch(fs);
    const now = new Date().toISOString();

    const venueRef = doc(fs, 'venues', venue.id);
    batch.set(
      venueRef,
      cleanFirestoreData({
        ...venue,
        updatedAt: now
      }),
      { merge: true }
    );

    const leadRef = doc(fs, 'leads', lead.id);
    batch.set(
      leadRef,
      cleanFirestoreData({
        ...lead,
        venueId: venue.id,
        venue_id: venue.id,
        updatedAt: now
      }),
      { merge: true }
    );

    await batch.commit();
  }

  /**
   * Solicitud de alta en Red por rol `sales` (P1-11) cuando no tiene permiso directo en `venues`.
   */
  async createVenueRequest(req: VenueRequest, lead: Lead): Promise<void> {
    const fs = this._getFirestore();
    const batch = writeBatch(fs);
    const now = new Date().toISOString();

    const reqRef = doc(fs, 'venue_requests', req.id);
    batch.set(reqRef, cleanFirestoreData(req));

    const leadRef = doc(fs, 'leads', lead.id);
    batch.set(
      leadRef,
      cleanFirestoreData({
        ...lead,
        venue_request_id: req.id,
        updatedAt: now
      }),
      { merge: true }
    );

    await batch.commit();
  }

  // --- Waitlist (Lista de Espera) ---
  async saveWaitlistEntry(entry: {
    name: string;
    linkedin?: string;
    whatsapp: string;
    email: string;
    interestZone?: string;
    source?: string;
    consentAcceptedAt?: string;
    consentVersion?: string;
  }): Promise<void> {
    const nowIso = new Date().toISOString();
    const data = cleanFirestoreData({
      ...entry,
      linkedin: entry.linkedin || '',
      consentAcceptedAt: entry.consentAcceptedAt || nowIso,
      consentVersion: entry.consentVersion || LEGAL_CONSENT_VERSION,
      createdAt: nowIso
    });
    try {
      const id = 'wl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      const docRef = doc(this._getFirestore(), 'waitlist', id);
      await setDoc(docRef, data);
      console.log("[DB] Waitlist guardada exitosamente:", id);
    } catch (err) {
      console.error("[DB] Error al guardar en waitlist:", err);
      throw err;
    }
  }

  async getWaitlistEntries(): Promise<WaitlistEntry[]> {
    try {
      const colRef = collection(this._getFirestore(), 'waitlist');
      const q = query(colRef, orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({
        id: d.id,
        ...(d.data() as any)
      })) as unknown as WaitlistEntry[];
    } catch (err) {
      console.error('[DB] Error obteniendo waitlist entries:', err);
      return [];
    }
  }

  subscribeToWaitlistEntries(
    callback: (entries: WaitlistEntry[]) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'waitlist');
    return onSnapshot(
      colRef,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }) as WaitlistEntry)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        callback(list);
      },
      (err) => {
        console.error('[DB] Error en suscripción a waitlist:', err);
        onError?.(err);
      }
    );
  }

  async updateWaitlistEntryStatus(
    id: string,
    status: NonNullable<WaitlistEntry['status']>,
    extra?: { notifiedAt?: string; notes?: string }
  ): Promise<void> {
    const docRef = doc(this._getFirestore(), 'waitlist', id);
    const payload = cleanFirestoreData({
      status,
      ...(status === 'notified' ? { notifiedAt: extra?.notifiedAt || new Date().toISOString() } : {}),
      ...(extra?.notes !== undefined ? { notes: extra.notes } : {}),
      updatedAt: new Date().toISOString(),
    });
    await setDoc(docRef, payload, { merge: true });
  }

  async deleteWaitlistEntry(id: string): Promise<void> {
    await deleteDoc(doc(this._getFirestore(), 'waitlist', id));
  }

  // =========================================================================
  // Landing Waitlist — Colección independiente `landing_waitlist`
  // =========================================================================

  async getLandingWaitlistEntries(): Promise<LandingWaitlistEntry[]> {
    try {
      const colRef = collection(this._getFirestore(), 'landing_waitlist');
      const q = query(colRef, orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({
        id: d.id,
        ...(d.data() as any)
      })) as unknown as LandingWaitlistEntry[];
    } catch (err) {
      console.error('[DB] Error obteniendo landing_waitlist entries:', err);
      return [];
    }
  }

  subscribeToLandingWaitlistEntries(
    callback: (entries: LandingWaitlistEntry[]) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'landing_waitlist');
    return onSnapshot(
      colRef,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }) as LandingWaitlistEntry)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        callback(list);
      },
      (err) => {
        console.error('[DB] Error en suscripción a landing_waitlist:', err);
        onError?.(err);
      }
    );
  }

  async createLandingWaitlistEntry(entry: Omit<LandingWaitlistEntry, 'id'>): Promise<string> {
    const db = this._getFirestore();
    const colRef = collection(db, 'landing_waitlist');
    const docRef = doc(colRef);
    const now = new Date().toISOString();
    const payload = cleanFirestoreData({
      ...entry,
      createdAt: entry.createdAt || now,
      updatedAt: now,
    });
    await setDoc(docRef, payload);
    return docRef.id;
  }

  async updateLandingWaitlistEntryStatus(
    id: string,
    status: NonNullable<LandingWaitlistEntry['status']>,
    extra?: { notifiedAt?: string; notes?: string }
  ): Promise<void> {
    const docRef = doc(this._getFirestore(), 'landing_waitlist', id);
    const payload = cleanFirestoreData({
      status,
      ...(status === 'notified' ? { notifiedAt: extra?.notifiedAt || new Date().toISOString() } : {}),
      ...(extra?.notes !== undefined ? { notes: extra.notes } : {}),
      updatedAt: new Date().toISOString(),
    });
    await setDoc(docRef, payload, { merge: true });
  }

  async deleteLandingWaitlistEntry(id: string): Promise<void> {
    await deleteDoc(doc(this._getFirestore(), 'landing_waitlist', id));
  }

  // --- B2B Scouts & Hosters (Módulo Operativo) ---
  async getScout(uid: string): Promise<Scout | null> {
    const docRef = doc(this._getFirestore(), 'scouts', uid);
    const snap = await getDoc(docRef);
    return snap.exists() ? ({ ...(snap.data() as any), uid: snap.id } as Scout) : null;
  }

  async getScouts(): Promise<Scout[]> {
    try {
      const snap = await getDocs(collection(this._getFirestore(), 'scouts'));
      return snap.docs.map(d => ({ ...(d.data() as any), uid: d.id } as Scout));
    } catch (err) {
      console.error("[DB] Error obteniendo scouts:", err);
      return [];
    }
  }

  async getHosts(): Promise<Host[]> {
    try {
      const snap = await getDocs(collection(this._getFirestore(), 'hosts'));
      return snap.docs.map(d => ({ ...(d.data() as any), uid: d.id } as Host));
    } catch (err) {
      console.error("[DB] Error obteniendo hosts:", err);
      return [];
    }
  }

  async saveScout(scout: Scout): Promise<void> {
    const docRef = doc(this._getFirestore(), 'scouts', scout.uid);
    await setDoc(docRef, cleanFirestoreData(scout), { merge: true });
  }

  async getHost(uid: string): Promise<Host | null> {
    const docRef = doc(this._getFirestore(), 'hosts', uid);
    const snap = await getDoc(docRef);
    return snap.exists() ? ({ ...(snap.data() as any), uid: snap.id } as Host) : null;
  }

  async saveHost(host: Host): Promise<void> {
    const docRef = doc(this._getFirestore(), 'hosts', host.uid);
    await setDoc(docRef, cleanFirestoreData(host), { merge: true });
  }

  async getLedgerEntries(payeeUid?: string): Promise<LedgerEntry[]> {
    try {
      const colRef = collection(this._getFirestore(), 'commission_ledger');
      const q = payeeUid ? query(colRef, where('payee_uid', '==', payeeUid)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as LedgerEntry));
    } catch (err) {
      console.error("[DB] Error obteniendo commission_ledger:", err);
      return [];
    }
  }

  async saveLedgerEntry(entry: LedgerEntry): Promise<void> {
    const docRef = doc(this._getFirestore(), 'commission_ledger', entry.id);
    await setDoc(docRef, cleanFirestoreData(entry), { merge: true });
  }

  async getPayouts(payeeUid?: string): Promise<Payout[]> {
    try {
      const colRef = collection(this._getFirestore(), 'payouts');
      const q = payeeUid ? query(colRef, where('payee_uid', '==', payeeUid)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as Payout));
    } catch (err) {
      console.error("[DB] Error obteniendo payouts:", err);
      return [];
    }
  }

  async savePayout(payout: Payout): Promise<void> {
    const docRef = doc(this._getFirestore(), 'payouts', payout.id);
    await setDoc(docRef, cleanFirestoreData(payout), { merge: true });
  }

  async logAudit(log: AuditLog): Promise<void> {
    try {
      const id = log.id || `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const docRef = doc(this._getFirestore(), 'audit_logs', id);
      await setDoc(docRef, { ...log, id, timestamp: log.timestamp || new Date().toISOString() });
    } catch (err) {
      console.warn("[DB] Error escribiendo audit_log:", err);
    }
  }

  async getHostOffers(hostUid?: string): Promise<HostOffer[]> {
    try {
      const colRef = collection(this._getFirestore(), 'host_offers');
      const q = hostUid ? query(colRef, where('accepted_host_uid', '==', hostUid)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as HostOffer));
    } catch (err) {
      console.error("[DB] Error obteniendo host_offers:", err);
      return [];
    }
  }

  async saveHostOffer(offer: HostOffer): Promise<void> {
    const docRef = doc(this._getFirestore(), 'host_offers', offer.id);
    await setDoc(docRef, cleanFirestoreData(offer), { merge: true });
  }

  // =========================================================================
  // T-11.4: Supresión de cuenta y datos personales (Ley 1581 de 2012)
  // =========================================================================
  async deleteUserAccount(
    userId: string,
    surveyData?: { reason?: string; feedback?: string }
  ): Promise<{ authDeleted: boolean; requiresRecentLogin?: boolean }> {
    const firestore = this._getFirestore();

    // 1. Guardar encuesta de salida anonimizada (sin ID de usuario ni correo)
    if (surveyData?.reason || surveyData?.feedback) {
      try {
        const surveyRef = doc(collection(firestore, 'churn_surveys'));
        await setDoc(surveyRef, {
          reason: surveyData.reason || null,
          feedback: surveyData.feedback || null,
          createdAt: serverTimestamp()
        });
      } catch (err) {
        console.warn('[DB] No se pudo guardar encuesta de salida:', err);
      }
    }

    // 2. Eliminar subcolecciones propias del usuario en Firestore (encounters, notifications, pushTokens)
    for (const subcolName of ['encounters', 'notifications', 'pushTokens']) {
      try {
        const subSnap = await getDocs(collection(firestore, 'users', userId, subcolName));
        if (!subSnap.empty) {
          const batch = writeBatch(firestore);
          subSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch (subErr) {
        console.warn(`[DB] No se pudo limpiar subcolección users/${userId}/${subcolName}:`, subErr);
      }
    }

    // 3. Eliminar el documento raíz del usuario en Firestore
    try {
      await deleteDoc(doc(firestore, 'users', userId));
    } catch (err) {
      console.error('[DB] Error eliminando documento de usuario:', err);
      throw err;
    }

    // 4. Eliminar credenciales reales en Firebase Authentication (RondaServices.auth.currentUser)
    let authDeleted = false;
    let requiresRecentLogin = false;
    try {
      const fbAuthUser = RondaServices.auth?.currentUser;
      if (fbAuthUser && fbAuthUser.uid === userId) {
        await deleteUser(fbAuthUser);
        authDeleted = true;
      } else {
        const { Auth } = await import('./auth.js');
        await Auth.logout();
      }
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        requiresRecentLogin = true;
      } else {
        console.error('[DB] Error eliminando credencial en Firebase Auth:', err);
      }
      try {
        const { Auth } = await import('./auth.js');
        await Auth.logout();
      } catch {}
    }

    // 5. Purgar cachés locales del navegador (localStorage, sessionStorage, localforage e IndexedDB best-effort)
    try {
      if (typeof window !== 'undefined') {
        localStorage.clear();
        sessionStorage.clear();
      }
      try {
        const lf = await import('localforage');
        if (lf && typeof lf.clear === 'function') {
          await lf.clear();
        }
      } catch {}
      if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
        try {
          const dbs = await indexedDB.databases();
          dbs.forEach((info) => {
            if (info.name && /firestore|localforage/i.test(info.name)) {
              try { indexedDB.deleteDatabase(info.name); } catch {}
            }
          });
        } catch {}
      }
    } catch (err) {
      console.warn('[DB] Error purgando cachés locales:', err);
    }

    return { authDeleted, requiresRecentLogin };
  }

  // --- Night Closings & Settlements (Paso 8) ---
  async getNightClosing(venueId: string, eventId: string): Promise<NightClosing | null> {
    try {
      const closingId = `${venueId}_${eventId}`;
      const docRef = doc(this._getFirestore(), 'night_closings', closingId);
      const snap = await getDoc(docRef);
      return snap.exists()
        ? (normalizeNightClosing(snap.data() as Record<string, unknown>, snap.id) as NightClosing)
        : null;
    } catch (e) {
      console.error("[DB] Error getting night closing:", e);
      return null;
    }
  }

  subscribeToClosingsForVenue(venueId: string, callback: (closings: NightClosing[]) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'night_closings');
    const q = query(colRef, where('venueId', '==', venueId));
    return onSnapshot(q, (snap) => {
      const closings = snap.docs.map(d =>
        normalizeNightClosing(d.data() as Record<string, unknown>, d.id) as NightClosing
      );
      closings.sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''));
      callback(closings);
    }, (error) => {
      console.error(`[DB] Error suscribiendo cierres del local ${venueId}:`, error);
    });
  }

  async saveNightClosing(closing: NightClosing): Promise<void> {
    const normalized = normalizeNightClosing(closing as unknown as Record<string, unknown>, closing.id);
    const docRef = doc(this._getFirestore(), 'night_closings', normalized.id);
    await setDoc(docRef, cleanFirestoreData(normalized), { merge: true });
  }

  // --- Benefits & Redemptions (Paso 9) ---
  async getBenefitRedemptions(venueId: string): Promise<BenefitRedemption[]> {
    try {
      const colRef = collection(this._getFirestore(), 'benefit_redemptions');
      const q = query(colRef, where('venueId', '==', venueId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as BenefitRedemption));
    } catch (e) {
      console.error("[DB] Error getting benefit redemptions:", e);
      return [];
    }
  }

  subscribeToBenefitRedemptions(venueId: string, callback: (items: BenefitRedemption[]) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'benefit_redemptions');
    const q = query(colRef, where('venueId', '==', venueId));
    return onSnapshot(q, (snap) => {
      const items = snap.docs.map(d => ({ ...(d.data() as Omit<BenefitRedemption, 'id'>), id: d.id }));
      items.sort((a, b) => (b.redeemedAt || '').localeCompare(a.redeemedAt || ''));
      callback(items);
    }, (error) => {
      console.error(`[DB] Error suscribiendo canjes del local ${venueId}:`, error);
    });
  }

  async saveBenefitRedemption(redemption: BenefitRedemption): Promise<void> {
    const docRef = doc(this._getFirestore(), 'benefit_redemptions', redemption.id);
    await setDoc(docRef, cleanFirestoreData(redemption), { merge: true });
  }

  // --- Support Tickets (Paso 11) — Escritura directa a Firestore (sin Cloud Functions) ---
  // Colección por entorno: tickets_test (default) / tickets_prod.
  private get ticketsCollection(): string {
    const env = (import.meta as any).env || {};
    return String(env.VITE_ENV || 'test').toLowerCase() === 'production'
      ? 'tickets_prod'
      : 'tickets_test';
  }

  async getSupportTickets(venueId?: string): Promise<any[]> {
    try {
      const colRef = collection(this._getFirestore(), this.ticketsCollection);
      const q = venueId ? query(colRef, where('venueId', '==', venueId)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
      console.error("[DB] Error getting support tickets:", e);
      return [];
    }
  }

  async saveSupportTicket(ticket: any): Promise<void> {
    const docRef = doc(this._getFirestore(), this.ticketsCollection, ticket.id);
    const { id: _id, ...fields } = cleanFirestoreData(ticket);
    await updateDoc(docRef, fields);
  }

  async createSupportTicket(ticket: {
    topic: string;
    priority: string;
    message: string;
    createdByUid: string;
    venueId?: string;
    contextRoute?: string;
    eventCode?: string;
  }): Promise<string> {
    const colRef = collection(this._getFirestore(), this.ticketsCollection);
    const payload: any = {
      topic: ticket.topic,
      priority: ticket.priority,
      status: 'OPEN',
      message: String(ticket.message || '').trim(),
      createdByUid: ticket.createdByUid,
      createdAt: serverTimestamp(),
      ...(ticket.contextRoute ? { contextRoute: String(ticket.contextRoute).slice(0, 120) } : {}),
      ...(ticket.eventCode ? { eventCode: String(ticket.eventCode).slice(0, 40) } : {})
    };
    const docRef = await addDoc(colRef, payload);
    return docRef.id;
  }
}

export const DB = new DatabaseInterface();
