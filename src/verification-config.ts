import { doc, getDoc, setDoc } from 'firebase/firestore';
import { RondaServices } from './firebase-config.js';
import type { User, RondaEvent as DbRondaEvent } from './db.js';

export type VerificationMethodId =
  | 'in_person_id'
  | 'host_validation'
  | 'linkedin_review'
  | 'professional_manual'
  | 'biometric_selfie';

export type VerificationRequirement =
  | 'not_required'
  | 'at_door'
  | 'required_before_booking';

export type CanonicalVerificationState =
  | 'not_started'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'needs_info';

export interface VerificationPolicy {
  requirement: VerificationRequirement;
  allowedMethods: VerificationMethodId[];
  instructions?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface VerificationMethodMeta {
  id: VerificationMethodId;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
  inputLabel?: string;
  inputPlaceholder?: string;
  requiresBiometricImages: boolean;
}

export const VERIFICATION_METHOD_CATALOG: Record<VerificationMethodId, VerificationMethodMeta> = {
  in_person_id: {
    id: 'in_person_id',
    label: 'Revisión presencial de documento en puerta',
    shortLabel: 'Documento en puerta',
    icon: '🪪',
    description: 'Presentas tu documento original físicamente al llegar al local aliado (sin subir fotos).',
    inputLabel: 'Nota opcional para recepción (ej. tipo de documento)',
    inputPlaceholder: 'Ej. Cédula de ciudadanía / Pasaporte en recepción',
    requiresBiometricImages: false
  },
  host_validation: {
    id: 'host_validation',
    label: 'Validación presencial por anfitrión',
    shortLabel: 'Validación con anfitrión',
    icon: '🥂',
    description: 'El anfitrión de RONDA valida tu identidad personalmente durante el check-in en barra.',
    inputLabel: 'Comentario opcional para el anfitrión',
    inputPlaceholder: 'Ej. Primera asistencia / Invitado referido',
    requiresBiometricImages: false
  },
  linkedin_review: {
    id: 'linkedin_review',
    label: 'Revisión de perfil de LinkedIn',
    shortLabel: 'Perfil LinkedIn',
    icon: '💼',
    description: 'El operador revisa manualmente la coherencia de tu perfil público de LinkedIn.',
    inputLabel: 'URL de tu perfil de LinkedIn *',
    inputPlaceholder: 'https://www.linkedin.com/in/tu-perfil',
    requiresBiometricImages: false
  },
  professional_manual: {
    id: 'professional_manual',
    label: 'Revisión manual de información profesional',
    shortLabel: 'Info profesional',
    icon: '🏛️',
    description: 'Comparte tu actividad profesional, empresa, portafolio o correo corporativo para revisión del operador.',
    inputLabel: 'Ocupación, empresa o enlace profesional *',
    inputPlaceholder: 'Ej. Arquitecta en Estudio X · portafolio o web corporativa',
    requiresBiometricImages: false
  },
  biometric_selfie: {
    id: 'biometric_selfie',
    label: 'Verificación biométrica con cámara (opcional)',
    shortLabel: 'Cámara / Biometría',
    icon: '📸',
    description: 'Comparación local en tu navegador con prueba de vida; solo si falla 2 veces pasa a cola manual.',
    requiresBiometricImages: true
  }
};

export const ALL_VERIFICATION_METHODS: VerificationMethodId[] = [
  'in_person_id',
  'host_validation',
  'linkedin_review',
  'professional_manual',
  'biometric_selfie'
];

export const DEFAULT_OPERATOR_VERIFICATION_POLICY: VerificationPolicy = {
  requirement: 'at_door',
  allowedMethods: ['in_person_id', 'host_validation', 'linkedin_review', 'professional_manual', 'biometric_selfie'],
  instructions: 'Puedes explorar todas las noches libremente. La validación de admisión se realiza según las reglas de cada evento.'
};

let cachedOperatorPolicy: VerificationPolicy | null = null;

export function normalizeAllowedMethods(methods?: string[]): VerificationMethodId[] {
  if (!Array.isArray(methods) || methods.length === 0) {
    return [...DEFAULT_OPERATOR_VERIFICATION_POLICY.allowedMethods];
  }
  const valid = methods.filter((m): m is VerificationMethodId =>
    Object.prototype.hasOwnProperty.call(VERIFICATION_METHOD_CATALOG, m)
  );
  return valid.length > 0 ? valid : [...DEFAULT_OPERATOR_VERIFICATION_POLICY.allowedMethods];
}

export async function loadOperatorVerificationPolicy(forceRefresh = false): Promise<VerificationPolicy> {
  if (cachedOperatorPolicy && !forceRefresh) {
    return cachedOperatorPolicy;
  }
  try {
    if (!RondaServices.db) return DEFAULT_OPERATOR_VERIFICATION_POLICY;
    const snap = await getDoc(doc(RondaServices.db, 'platform_settings', 'verification'));
    if (snap.exists()) {
      const data = snap.data() as Partial<VerificationPolicy>;
      const req: VerificationRequirement =
        data.requirement === 'not_required' ||
        data.requirement === 'at_door' ||
        data.requirement === 'required_before_booking'
          ? data.requirement
          : DEFAULT_OPERATOR_VERIFICATION_POLICY.requirement;
      cachedOperatorPolicy = {
        requirement: req,
        allowedMethods: normalizeAllowedMethods(data.allowedMethods),
        instructions: typeof data.instructions === 'string' ? data.instructions : DEFAULT_OPERATOR_VERIFICATION_POLICY.instructions,
        updatedAt: data.updatedAt,
        updatedBy: data.updatedBy
      };
      return cachedOperatorPolicy;
    }
  } catch (err) {
    console.warn('[VerificationConfig] Usando política por defecto:', err);
  }
  cachedOperatorPolicy = { ...DEFAULT_OPERATOR_VERIFICATION_POLICY };
  return cachedOperatorPolicy;
}

export async function saveOperatorVerificationPolicy(
  policy: Partial<VerificationPolicy>,
  actorUid: string
): Promise<VerificationPolicy> {
  const next: VerificationPolicy = {
    requirement:
      policy.requirement === 'not_required' ||
      policy.requirement === 'at_door' ||
      policy.requirement === 'required_before_booking'
        ? policy.requirement
        : DEFAULT_OPERATOR_VERIFICATION_POLICY.requirement,
    allowedMethods: normalizeAllowedMethods(policy.allowedMethods),
    instructions: (policy.instructions || DEFAULT_OPERATOR_VERIFICATION_POLICY.instructions || '').slice(0, 400),
    updatedAt: new Date().toISOString(),
    updatedBy: actorUid
  };
  await setDoc(doc(RondaServices.db, 'platform_settings', 'verification'), next, { merge: true });
  cachedOperatorPolicy = next;
  return next;
}

export interface VerificationStateDisplay {
  state: CanonicalVerificationState;
  label: string;
  chipClass: 'gris' | 'ambar' | 'verde' | 'vino';
  description: string;
  methodLabel?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  operatorNotes?: string;
}

export function getCanonicalVerificationState(user?: User | null): VerificationStateDisplay {
  if (!user) {
    return {
      state: 'not_started',
      label: 'No iniciado',
      chipClass: 'gris',
      description: 'Crea tu cuenta cuando quieras reservar; puedes explorar todos los eventos sin verificarte.'
    };
  }

  const identityTrace = user.verifications?.identity;
  const rawMethod = identityTrace?.method || user.verificationMethod || '';
  const methodMeta = (VERIFICATION_METHOD_CATALOG as Record<string, VerificationMethodMeta | undefined>)[rawMethod];
  const methodLabel = methodMeta
    ? methodMeta.shortLabel
    : rawMethod === 'manual_admin'
      ? 'Aprobación del operador'
      : rawMethod === 'face_kyc'
        ? 'Biometría'
        : undefined;

  if (user.isVerified === true || user.kycStatus === 'approved') {
    return {
      state: 'approved',
      label: 'Aprobado ✓',
      chipClass: 'verde',
      description: 'Tu identidad fue verificada y aprobada por el operador.',
      methodLabel,
      reviewedAt: identityTrace?.verifiedAt || user.verificationReviewedAt,
      reviewedBy: identityTrace?.reviewerUid || user.verificationReviewedBy,
      operatorNotes: user.verificationNotes
    };
  }

  if (user.kycStatus === 'needs_info') {
    return {
      state: 'needs_info',
      label: 'Requiere información adicional',
      chipClass: 'ambar',
      description: user.verificationNotes
        ? `El operador solicitó información adicional: "${user.verificationNotes}"`
        : 'El operador solicitó completar o aclarar tus datos antes de aprobar la verificación.',
      methodLabel,
      reviewedAt: user.verificationReviewedAt,
      reviewedBy: user.verificationReviewedBy,
      operatorNotes: user.verificationNotes
    };
  }

  if (user.kycStatus === 'rejected') {
    return {
      state: 'rejected',
      label: 'Rechazado',
      chipClass: 'vino',
      description: user.verificationNotes
        ? `Motivo registrado por el operador: "${user.verificationNotes}". Puedes enviar una nueva solicitud con otro método habilitado.`
        : 'La solicitud anterior no cumplió los criterios. Puedes enviar una nueva solicitud con un método habilitado.',
      methodLabel,
      reviewedAt: user.verificationReviewedAt,
      reviewedBy: user.verificationReviewedBy,
      operatorNotes: user.verificationNotes
    };
  }

  if (user.isPendingManualReview === true || user.kycStatus === 'pending' || user.kycStatus === 'pending_manual') {
    return {
      state: 'pending',
      label: 'Pendiente de revisión ⏳',
      chipClass: 'ambar',
      description: 'Tu solicitud fue recibida y está pendiente de decisión por el operador.',
      methodLabel
    };
  }

  return {
    state: 'not_started',
    label: 'No iniciado',
    chipClass: 'gris',
    description: 'Aún no has iniciado una solicitud de verificación. Puedes explorar el catálogo y elegir entre los métodos habilitados cuando lo necesites.'
  };
}

export function resolveEventVerificationPolicy(
  event?: Partial<DbRondaEvent> | Record<string, any> | null,
  globalPolicy: VerificationPolicy = cachedOperatorPolicy || DEFAULT_OPERATOR_VERIFICATION_POLICY
): VerificationPolicy {
  const evPolicy = (event as any)?.verificationPolicy as Partial<VerificationPolicy> | undefined;
  if (!evPolicy) {
    return {
      requirement: globalPolicy.requirement,
      allowedMethods: normalizeAllowedMethods(globalPolicy.allowedMethods),
      instructions: globalPolicy.instructions
    };
  }
  const req: VerificationRequirement =
    evPolicy.requirement === 'not_required' ||
    evPolicy.requirement === 'at_door' ||
    evPolicy.requirement === 'required_before_booking'
      ? evPolicy.requirement
      : globalPolicy.requirement;
  return {
    requirement: req,
    allowedMethods: normalizeAllowedMethods(
      Array.isArray(evPolicy.allowedMethods) && evPolicy.allowedMethods.length > 0
        ? evPolicy.allowedMethods
        : globalPolicy.allowedMethods
    ),
    instructions: evPolicy.instructions || globalPolicy.instructions
  };
}

export function getRequirementLabel(requirement: VerificationRequirement): string {
  switch (requirement) {
    case 'not_required':
      return 'Reserva abierta (sin verificación previa)';
    case 'at_door':
      return 'Reserva abierta · Validación de identidad en puerta o perfil';
    case 'required_before_booking':
      return 'Requiere verificación aprobada antes de reservar';
  }
}

export interface EventAdmissionCheck {
  canViewDetails: true;
  canBook: boolean;
  reason: 'ok' | 'auth_required' | 'verification_required' | 'verification_rejected';
  policy: VerificationPolicy;
  userVerification: VerificationStateDisplay;
  message?: string;
}

export function evaluateEventAdmission(
  user: User | null | undefined,
  event: Partial<DbRondaEvent> | Record<string, any> | null | undefined,
  globalPolicy: VerificationPolicy = cachedOperatorPolicy || DEFAULT_OPERATOR_VERIFICATION_POLICY
): EventAdmissionCheck {
  const policy = resolveEventVerificationPolicy(event, globalPolicy);
  const userVerification = getCanonicalVerificationState(user);

  if (!user) {
    return {
      canViewDetails: true,
      canBook: false,
      reason: 'auth_required',
      policy,
      userVerification,
      message: 'Inicia sesión o crea tu cuenta en un paso para reservar este evento.'
    };
  }

  if (policy.requirement === 'not_required') {
    return {
      canViewDetails: true,
      canBook: true,
      reason: 'ok',
      policy,
      userVerification
    };
  }

  if (policy.requirement === 'at_door') {
    if (userVerification.state === 'rejected') {
      return {
        canViewDetails: true,
        canBook: false,
        reason: 'verification_rejected',
        policy,
        userVerification,
        message: 'Tu verificación tiene una observación pendiente. Actualiza tu solicitud de verificación desde tu perfil para reservar.'
      };
    }
    return {
      canViewDetails: true,
      canBook: true,
      reason: 'ok',
      policy,
      userVerification,
      message:
        userVerification.state === 'approved'
          ? 'Tu identidad ya está aprobada para ingreso directo.'
          : 'Puedes reservar ahora; la validación de identidad podrá completarse en recepción con tu documento o desde tu perfil.'
    };
  }

  // required_before_booking
  if (userVerification.state === 'approved') {
    return {
      canViewDetails: true,
      canBook: true,
      reason: 'ok',
      policy,
      userVerification
    };
  }

  const methodsText = policy.allowedMethods
    .map((m) => VERIFICATION_METHOD_CATALOG[m]?.shortLabel || m)
    .join(', ');

  let msg = `Este evento requiere verificación de identidad aprobada antes de reservar. Métodos aceptados por el operador: ${methodsText}.`;
  if (userVerification.state === 'pending') {
    msg = `Tu verificación ya está pendiente de revisión por el operador. En cuanto sea aprobada podrás reservar este evento; mientras tanto puedes seguir explorando la cartelera.`;
  } else if (userVerification.state === 'needs_info') {
    msg = `${userVerification.description} Completa la solicitud para habilitar la reserva en este evento.`;
  }

  return {
    canViewDetails: true,
    canBook: false,
    reason: 'verification_required',
    policy,
    userVerification,
    message: msg
  };
}
