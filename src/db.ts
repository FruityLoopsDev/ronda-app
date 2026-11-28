import { 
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
  FirestoreError
} from "firebase/firestore";
import { RondaServices } from "./firebase-config.js";
import { Matches } from "./matches.js";

// Estados en los que una noche aparece (y es reservable) en la cartelera pública.
export const PUBLIC_EVENT_STATUSES = ['upcoming', 'active', 'waiting', 'in_progress', 'open'];

// =========================================================================
// Tipos de Roles y Sistema
// =========================================================================
export type UserRole = 'superadmin' | 'admin' | 'sales' | 'network' | 'client';

// Basic Types
export interface Reservation {
  id?: string;
  eventId: string;
  venueName: string;
  venueAddress: string;
  mapsUrl: string;
  dayDate: string;
  tableNumber: string;
  cocktailName: string;
  cocktailDesc?: string;
  cocktailImg?: string;
  bookingCode: string;
  priceFormatted: string;
  hostTips?: string[];
  status?: 'confirmed' | 'checked_in' | 'completed' | 'cancelled';
  createdAt?: string;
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
  kycStatus?: 'unverified' | 'pending_manual' | 'approved' | 'rejected';
  faceVerified?: boolean;
  trustTier?: 0 | 1 | 2 | 3;
  verifications?: {
    identity?: {
      method: 'face_kyc' | 'linkedin_persona' | 'manual_admin';
      verifiedAt: string;
      confidenceScore?: number;
      reviewerUid?: string;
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
    };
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
}

/** Cóctel de la carta de cortesía (nombre + ingredientes). */
export interface CourtesyDrink {
  name: string;
  ingredients: string;
}

/** Carta de la noche acordada con el local para un evento concreto. */
export interface NightMenu {
  cocktails: NightMenuCocktail[];
  priceCop?: number;
  updatedAt?: string;
  updatedBy?: string;
}

/** Solicitud pendiente de cambio de carta de cortesía enviada al Superadmin. */
export interface CourtesyMenuPending {
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  requestedBy: string;
  proposedDrinks: CourtesyDrink[];
  notes: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectionReason?: string;
}

export interface RondaEvent {
  id: string;
  venueId?: string;
  venueName?: string;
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
  roundEndsAt?: number; // Timestamp (epoch ms) de fin de ronda activa
  menu?: NightMenu;    // Carta de la noche (cócteles de cortesía + precio)
  /** Carta oficial vigente que ven sala y clientes hasta que se apruebe un cambio. */
  courtesyDrinks?: CourtesyDrink[];
  /** Solicitud pendiente de cambio de carta enviada al Superadmin. */
  courtesyMenuPending?: CourtesyMenuPending;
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
  benefitType: 'welcome_cocktail' | 'second_date_discount' | 'special_perk';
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
  'safeword',
  'privacySettings',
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
  'emergencyContact',
  'kycStatus',
  'isPendingManualReview'
];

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
      // Fallback en caso de que el documento aún no exista en Firestore (NOT_FOUND)
      if (err?.code === 'not-found' || String(err?.message || '').includes('No document to update')) {
        const safeFields: Record<string, any> = {};
        for (const k of Object.keys(fields)) {
          if (CLIENT_ALLOWED_USER_FIELDS.includes(k as any)) safeFields[k] = (fields as Record<string, any>)[k];
        }
        const fallbackData = cleanFirestoreData({ uid, role: 'client', ...safeFields });
        await setDoc(docRef, fallbackData, { merge: true });
      } else {
        throw err;
      }
    }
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

  // --- Eventos / Salas ---
  async getEvent(eventId: string): Promise<RondaEvent | null> {
    const docRef = doc(this._getFirestore(), 'events', eventId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? (docSnap.data() as RondaEvent) : null;
  }
  
  async saveEvent(event: RondaEvent): Promise<RondaEvent> {
    const docRef = doc(this._getFirestore(), 'events', event.id);
    await setDoc(docRef, event, { merge: true });
    await this.syncPublicEvents([event]);
    return event;
  }

  /**
   * Proyección pública de una noche (`public_events/{id}`): la cartelera del
   * cliente no puede leer `events` (reglas protegen la lista de participants),
   * así que se publica una copia sin datos personales y con un contador.
   */
  private toPublicEvent(event: any): Record<string, any> {
    const { participants, activeMatches, playedPairs, ...rest } = event || {};
    const projection: Record<string, any> = {
      ...rest,
      id: event.id,
      publicUpdatedAt: new Date().toISOString()
    };
    if (Array.isArray(participants)) projection.participantsCount = participants.length;
    return cleanFirestoreData(projection);
  }

  /** Publica/actualiza la proyección pública. No bloquea el guardado principal si falla. */
  async syncPublicEvents(events: Partial<RondaEvent>[]): Promise<void> {
    const valid = events.filter(e => e && e.id);
    if (valid.length === 0) return;
    try {
      const fs = this._getFirestore();
      const batch = writeBatch(fs);
      valid.forEach(e => batch.set(doc(fs, 'public_events', e.id!), this.toPublicEvent(e), { merge: true }));
      await batch.commit();
    } catch (e) {
      console.warn('[DB] No se pudo sincronizar public_events:', e);
    }
  }

  async getUpcomingEvents(): Promise<any[]> {
    try {
      const colRef = collection(this._getFirestore(), 'public_events');
      const q = query(colRef, where('status', 'in', PUBLIC_EVENT_STATUSES));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...d.data(), id: d.id }));
    } catch (e) {
      console.warn("getUpcomingEvents falló:", e);
      return [];
    }
  }

  /** Cartelera en vivo para clientes (lectura pública de la proyección). */
  subscribeToPublicEvents(callback: (events: any[]) => void, onError?: (err: Error) => void): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'public_events');
    const q = query(colRef, where('status', 'in', PUBLIC_EVENT_STATUSES));
    return onSnapshot(q, (snap) => {
      callback(snap.docs.map(d => ({ ...d.data(), id: d.id })));
    }, (err) => {
      console.warn('[DB] Error en suscripción a public_events:', err);
      onError?.(err);
    });
  }

  /** Todas las noches en vivo (staff). `changed` trae solo los docs modificados en el snapshot. */
  subscribeToAllEvents(
    callback: (events: RondaEvent[], changed: RondaEvent[]) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    const colRef = collection(this._getFirestore(), 'events');
    return onSnapshot(colRef, (snap) => {
      const events = snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as RondaEvent));
      const changed = snap.docChanges()
        .filter(c => c.type !== 'removed' && !c.doc.metadata.hasPendingWrites)
        .map(c => ({ ...(c.doc.data() as any), id: c.doc.id } as RondaEvent));
      callback(events, changed);
    }, (err) => {
      console.error('[DB] Error en suscripción a events:', err);
      onError?.(err);
    });
  }

  /** Noches de un local en vivo (panel anfitrión). */
  subscribeToVenueEvents(venueId: string, callback: (events: RondaEvent[]) => void, onError?: (err: Error) => void): Unsubscribe {
    const q = query(collection(this._getFirestore(), 'events'), where('venueId', '==', venueId));
    return onSnapshot(q, (snap) => {
      callback(snap.docs.map(d => ({ ...(d.data() as any), id: d.id } as RondaEvent)));
    }, (err) => {
      console.warn('[DB] Error en suscripción a noches del local:', err);
      onError?.(err);
    });
  }

  /** Todas las reservas activas en vivo (staff): usuarios con activeReservation.eventId. */
  subscribeToAllBookings(callback: (bookings: { user: User; reservation: Reservation }[]) => void, onError?: (err: Error) => void): Unsubscribe {
    const q = query(collection(this._getFirestore(), 'users'), orderBy('activeReservation.eventId'));
    return onSnapshot(q, (snap) => {
      const list: { user: User; reservation: Reservation }[] = [];
      snap.forEach(d => {
        const u = { uid: d.id, ...(d.data() as any) } as User;
        if (u.activeReservation) list.push({ user: u, reservation: u.activeReservation });
      });
      callback(list);
    }, (err) => {
      console.warn('[DB] Error en suscripción a reservas globales:', err);
      onError?.(err);
    });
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

  // Helper de verificación de cuenta maestra SuperAdmin
  isSuperAdmin(uid?: string, email?: string | null): boolean {
    return email === 'cesar@ronda.uno' || uid === 'hVX2RL2xJhRFurJJsAgdyVIaDT53';
  }

  // ------------------------------------------------------------------
  // Check-in seguro de asistentes (control de acceso en puerta).
  // Toda la validación y escritura ocurren en backend vía Vercel API.
  // El cliente nunca escribe directamente el estado definitivo de check-in.
  // ------------------------------------------------------------------
  async checkInAttendee(
    eventId: string,
    userId: string,
    method: 'qr_scanner' | 'manual_entry' = 'manual_entry',
    doorPaymentAuthorized: boolean = false
  ): Promise<{ success: boolean; message: string }> {
    if ((import.meta as any).env?.VITE_VERCEL_API_URL) {
      try {
        const { API } = await import('./api-client.js');
        if (API.isConfigured) {
          const result = await API.post<{ success: boolean; message: string }>(
            '/api/checkin',
            { eventId, userId, method, doorPaymentAuthorized }
          );
          return result;
        }
      } catch (err: any) {
        // Re-lanzar errores de API para que el frontend los muestre al operador.
        throw err;
      }
    }
    throw new Error('VITE_VERCEL_API_URL no configurada. El check-in requiere el backend de Vercel.');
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

  async confirmarSala(eventId: string, usersConfirmed: string[]): Promise<{ event: RondaEvent; matchesCount: number } | null> {
    console.log(`[DB] Confirmando sala y finalizando evento: ${eventId}...`);
    
    let event = await this.getEvent(eventId);
    if (!event) return null;
    
    event.status = 'finished';
    event.participants = usersConfirmed;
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

  subscribeToUser(userId: string, callback: (user: User) => void): Unsubscribe {
    const userRef = doc(this._getFirestore(), 'users', userId);
    return onSnapshot(userRef, (snap) => {
      if (snap.exists()) callback({ uid: snap.id, ...(snap.data() as any) } as User);
    }, (error) => {
      console.warn('[DB] Error en suscripción al perfil del cliente:', error);
    });
  }

  subscribeToEvent(eventId: string, callback: (data: RondaEvent) => void): Unsubscribe | Function {
    const docRef = doc(this._getFirestore(), 'events', eventId);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        callback(docSnap.data() as RondaEvent);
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
  async saveWaitlistEntry(entry: { name: string; linkedin?: string; whatsapp: string; email: string; interestZone?: string; source?: string; consent1581?: boolean }): Promise<void> {
    const data = cleanFirestoreData({
      ...entry,
      createdAt: new Date().toISOString()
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
  async deleteUserAccount(userId: string, surveyData?: { reason?: string; feedback?: string }): Promise<void> {
    // 1. Guardar encuesta de salida anonimizada (sin ID de usuario ni correo)
    if (surveyData?.reason || surveyData?.feedback) {
      try {
        const surveyRef = doc(collection(this._getFirestore(), 'churn_surveys'));
        await setDoc(surveyRef, {
          reason: surveyData.reason || null,
          feedback: surveyData.feedback || null,
          createdAt: serverTimestamp()
        });
        console.log('[DB] Encuesta de salida guardada (anonimizada) en churn_surveys');
      } catch (err) {
        console.warn('[DB] No se pudo guardar encuesta de salida:', err);
      }
    }

    // 2. Eliminar el documento del usuario en Firestore
    try {
      await deleteDoc(doc(this._getFirestore(), 'users', userId));
      console.log('[DB] Documento de usuario eliminado de Firestore:', userId);
    } catch (err) {
      console.error('[DB] Error eliminando documento de usuario:', err);
      throw err;
    }

    // 3. Purgar credenciales y cachés locales
    try {
      if (typeof window !== 'undefined') {
        localStorage.clear();
        sessionStorage.clear();
      }
      // localforage puede estar disponible globalmente o vía import dinámica
      try {
        const lf = await import('localforage');
        if (lf && typeof lf.clear === 'function') {
          await lf.clear();
          console.log('[DB] Caché localforage purgada');
        }
      } catch (e) {
        console.warn('[DB] localforage no disponible para purga:', e);
      }
    } catch (err) {
      console.warn('[DB] Error purgando cachés locales:', err);
    }

    // 4. Eliminar el usuario en Firebase Authentication
    try {
      const { Auth } = await import('./auth.js');
      const fbUser = Auth['currentUser'] as any;
      if (fbUser && typeof fbUser.delete === 'function') {
        await fbUser.delete();
        console.log('[DB] Usuario eliminado de Firebase Auth');
      } else {
        // Si no se puede eliminar el token (requiere re-autenticación), cerrar sesión
        await Auth.logout();
        console.warn('[DB] No se pudo eliminar usuario de Auth (token expirado), sesión cerrada');
      }
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        try {
          const { Auth } = await import('./auth.js');
          await Auth.logout();
        } catch {}
        console.warn('[DB] Token expirado, sesión cerrada. Usuario debe re-autenticar para completar la baja.');
      } else {
        console.error('[DB] Error eliminando usuario de Firebase Auth:', err);
      }
    }
  }

  // --- Night Closings & Settlements (Paso 8) ---
  async getNightClosing(venueId: string, eventId: string): Promise<NightClosing | null> {
    try {
      const closingId = `${venueId}_${eventId}`;
      const docRef = doc(this._getFirestore(), 'night_closings', closingId);
      const snap = await getDoc(docRef);
      return snap.exists() ? (snap.data() as NightClosing) : null;
    } catch (e) {
      console.error("[DB] Error getting night closing:", e);
      return null;
    }
  }

  async saveNightClosing(closing: NightClosing): Promise<void> {
    const docRef = doc(this._getFirestore(), 'night_closings', closing.id);
    await setDoc(docRef, cleanFirestoreData(closing), { merge: true });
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

  async saveBenefitRedemption(redemption: BenefitRedemption): Promise<void> {
    const docRef = doc(this._getFirestore(), 'benefit_redemptions', redemption.id);
    await setDoc(docRef, cleanFirestoreData(redemption), { merge: true });
  }

  // --- Support Tickets (Paso 11) ---
  async getSupportTickets(venueId?: string): Promise<any[]> {
    try {
      const colRef = collection(this._getFirestore(), 'support_tickets');
      const q = venueId ? query(colRef, where('venueId', '==', venueId)) : colRef;
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
      console.error("[DB] Error getting support tickets:", e);
      return [];
    }
  }

  async saveSupportTicket(ticket: any): Promise<void> {
    const docRef = doc(this._getFirestore(), 'support_tickets', ticket.id);
    await setDoc(docRef, cleanFirestoreData(ticket), { merge: true });
  }
}

export const DB = new DatabaseInterface();
