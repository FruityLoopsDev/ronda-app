import type { User } from './db.js';
import { getCanonicalVerificationState } from './verification-config.js';

export type PassportStatus = 'locked' | 'pending_event' | 'active';

export interface PassportEvaluation {
  status: PassportStatus;
  code: string;
  isVerified: boolean;
  hasAttendedEvent: boolean;
  hasActiveTicket: boolean;
  hasSecondDate: boolean;
  isStaff: boolean;
  badgeText: string;
  benefitTitle: string;
  benefitDetail: string;
  secondDateVenue: string | null;
  secondDateCode: string | null;
  unlockProgress: {
    verified: boolean;
    firstEventOrTicket: boolean;
    percentage: number;
  };
}

/**
 * Genera un código corto determinístico `RND-XXXX` a partir del `uid` del usuario
 * para validación visual/manual en barra sin exponer el UID crudo.
 */
export function getPassportCode(uid: string): string {
  const clean = (uid || 'guest').trim();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const token = (hash >>> 0).toString(36).toUpperCase().padStart(4, '0').slice(0, 4);
  return `RND-${token}`;
}

/**
 * Construye el payload estándar del QR de RONDA Passport.
 * Formato: `PASSPORT:<uid>:<RND-XXXX>:T<trustTier>`
 */
export function buildPassportQrPayload(user: Pick<User, 'uid' | 'trustTier'>): string {
  const code = getPassportCode(user.uid);
  const tier = Number(user.trustTier ?? 0);
  return `PASSPORT:${user.uid}:${code}:T${tier}`;
}

/**
 * Parsea un string escaneado que corresponda a un Pasaporte RONDA o código `RND-XXXX`.
 */
export function parsePassportQrPayload(raw: string): {
  kind: 'passport' | 'code';
  uid?: string;
  code: string;
  tier?: number;
} | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('PASSPORT:')) {
    const parts = trimmed.split(':');
    const uid = (parts[1] || '').trim();
    if (!uid) return null;
    const code = (parts[2] || getPassportCode(uid)).trim().toUpperCase();
    const tierPart = (parts[3] || '').trim();
    const tier = tierPart.startsWith('T') ? Number(tierPart.slice(1)) : undefined;
    return { kind: 'passport', uid, code, tier: Number.isFinite(tier) ? tier : undefined };
  }

  if (/^RND-[A-Z0-9]{4,8}$/i.test(trimmed)) {
    return { kind: 'code', code: trimmed.toUpperCase() };
  }

  return null;
}

/**
 * Evalúa el estado y elegibilidad del RONDA Passport (-25% en Bares) para un usuario.
 */
export function evaluatePassportStatus(user: User | null | undefined): PassportEvaluation {
  if (!user) {
    return {
      status: 'locked',
      code: 'RND-0000',
      isVerified: false,
      hasAttendedEvent: false,
      hasActiveTicket: false,
      hasSecondDate: false,
      isStaff: false,
      badgeText: 'BLOQUEADO',
      benefitTitle: 'Beneficio: -25% en Bares',
      benefitDetail: 'Inicia sesión y verifica tu identidad para activar tu Pasaporte RONDA.',
      secondDateVenue: null,
      secondDateCode: null,
      unlockProgress: { verified: false, firstEventOrTicket: false, percentage: 0 }
    };
  }

  const code = getPassportCode(user.uid);
  const verificationState = getCanonicalVerificationState(user);
  const isStaff = ['superadmin', 'admin', 'host'].includes(String(user.role || '').toLowerCase());
  const isVerified =
    isStaff ||
    verificationState.state === 'approved' ||
    Number(user.trustTier ?? 0) >= 1 ||
    user.faceVerified === true;

  const hasAttendedEvent =
    Number(user.stats?.roundsPlayed ?? 0) > 0 ||
    Number(user.stats?.venuesVisited ?? 0) > 0 ||
    user.checkedIn === true ||
    (Array.isArray(user.reservationsHistory) && user.reservationsHistory.length > 0);

  const hasActiveTicket = Boolean(user.hasTicket || user.activeReservation);
  const secondDate = user.postEventState?.secondDateBooking;
  const hasSecondDate = Boolean(secondDate && secondDate.status === 'confirmed');

  const firstEventOrTicket = isStaff || hasAttendedEvent || hasActiveTicket || hasSecondDate;
  const percentage = (isVerified ? 50 : 0) + (firstEventOrTicket ? 50 : 0);

  if (!isVerified) {
    return {
      status: 'locked',
      code,
      isVerified: false,
      hasAttendedEvent,
      hasActiveTicket,
      hasSecondDate,
      isStaff,
      badgeText: 'VERIFICACIÓN REQUERIDA',
      benefitTitle: 'Beneficio: -25% en Bares',
      benefitDetail: 'Completa tu verificación biométrica para desbloquear tu Pasaporte RONDA.',
      secondDateVenue: hasSecondDate ? secondDate!.venueName : null,
      secondDateCode: hasSecondDate ? secondDate!.discountCode : null,
      unlockProgress: { verified: false, firstEventOrTicket, percentage }
    };
  }

  if (!firstEventOrTicket) {
    return {
      status: 'pending_event',
      code,
      isVerified: true,
      hasAttendedEvent: false,
      hasActiveTicket: false,
      hasSecondDate: false,
      isStaff,
      badgeText: 'PENDIENTE 1ª RONDA',
      benefitTitle: 'Beneficio: -25% en Bares',
      benefitDetail: 'Reserva o asiste a tu primera cita RONDA para activar tu código QR de descuento.',
      secondDateVenue: null,
      secondDateCode: null,
      unlockProgress: { verified: true, firstEventOrTicket: false, percentage }
    };
  }

  const benefitTitle = hasSecondDate
    ? `2ª Cita -25% · ${secondDate!.venueName}`
    : 'Beneficio: -25% en Bares Aliados';

  const benefitDetail = hasSecondDate
    ? `Bono activo para tu 2ª Cita (${secondDate!.date} · ${secondDate!.time}). Presenta este QR al mesero.`
    : 'Presenta este código al mesero para validar tu estatus RONDA y aplicar el descuento de la comunidad.';

  return {
    status: 'active',
    code,
    isVerified: true,
    hasAttendedEvent,
    hasActiveTicket,
    hasSecondDate,
    isStaff,
    badgeText: hasSecondDate ? '2ª CITA ACTIVA' : 'PASAPORTE ACTIVO',
    benefitTitle,
    benefitDetail,
    secondDateVenue: hasSecondDate ? secondDate!.venueName : null,
    secondDateCode: hasSecondDate ? secondDate!.discountCode : null,
    unlockProgress: { verified: true, firstEventOrTicket: true, percentage: 100 }
  };
}
