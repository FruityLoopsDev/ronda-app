/**
 * src/commercial-config.ts
 * Single Source of Truth for all commercial data.
 * All HTML pages should import and use this config instead of hardcoded values.
 * 
 * IMPORTANTE: Este archivo NO debe contener valores supuestos o simulados.
 * Todos los valores deben venir de datos reales o estados neutrales "Por confirmar".
 */

// --- Capacidad y Cohortes ---
export const EVENT_CAPACITY = {
  // Capacidad máxima por evento (según última aprobación comercial)
  // SI no hay aprobación, usar "Por confirmar"
  default: 24 as const,
  description: 'Capacidad máxima por evento.',
  status: 'pending_approval' as const, // 'approved' | 'pending_approval' | 'pending_confirmation'
};

export const COHORT_CONFIG = {
  // Configuración de cohorts para la adquisición de los primeros 100 fundadores
  founder100: {
    name: 'Club Fundador 100',
    description: 'Primeros 100 fundadores de Ronda',
    targetSize: 100,
    currentSize: 0, // Se actualizará desde Firestore
    status: 'open' as const, // 'open' | 'full' | 'closed'
    capacity: 24, // Por evento/cohorte
    criteria: {
      // Criterios transparentes e inclusivos
      requiresApplication: true,
      selectionCriteria: [
        'Interés en networking de alto valor',
        'Alineación con valores RONDA',
        'Disponibilidad para eventos presenciales',
      ],
      discriminatoryExclusions: false, // NUNCA implementar exclusiones discriminatorias
    },
  },
};

// --- Precio y Condiciones ---
export const PRICING = {
  // Precio por evento - en COP
  founderTicket: 250000 as const,
  regularTicket: 300000 as const,
  status: 'pending_approval' as const,
  currency: 'COP',
  includes: [
    '9 citas de 6 minutos',
    'Cóctel de bienvenida',
    'Acceso a todos los 5 actos de la noche',
    'Verificación de identidad en entrada',
  ],
  excludes: [
    'Traslado al venue',
    'Comidas adicionales',
    'Alojamiento',
  ],
  cancellationPolicy: {
    fullRefund: 'Hasta 72 horas antes del evento',
    partialRefund: '50% Hasta 24 horas antes',
    noRefund: 'Menos de 24 horas',
    conditions: 'Pending approval - no values assumed',
  },
};

// --- Fechas y Disponibilidad ---
export const EVENT_DATES = {
  // Fechas de eventos - NUNCA publicar fechas vencidas
  // Si no existe un evento confirmado, usar "Por confirmar" o "Lista de espera"
  nextEvent: null as Date | null, // Llenar cuando haya aprobación
  lastEvent: null as Date | null,
  waitlist: {
    enabled: true,
    description: 'Formulario de interés para próximos eventos',
    status: 'active' as const,
  },
  status: 'no_confirmed_events' as const, // 'has_confirmed' | 'no_confirmed_events' | 'pending_confirmation'
};

// --- Venue y Ubicaciones ---
export const VENUE_CONFIG = {
  // Venues - datos neutrales hasta aprobación
  current: null as { name: string; address: string; capacity: number } | null,
  // Si no hay venue aprobado, no se publica dirección
  status: 'pending' as const, // 'confirmed' | 'pending' | 'none'
};

// --- Beneficios del Club Fundador ---
export const FOUNDER_BENEFITS = {
  // Versión única y autorizada de beneficios
  includedCocktails: true, // Confirmado o "Por confirmar"
  founderBadge: true, // Insignia de fundador
  priorityReservation: true, // Prioridad de reserva
  referralRewards: {
    // Recompensas por referidos - solo cuando aprobado
    status: 'pending_approval' as const,
    rewardPerRef: 0 as number, // En COP - 0 significa "Por confirmar"
    maxRewards: 0 as number, // 0 = "Por confirmar"
  },
  status: 'pending_approval' as const, // Todos los beneficios pending hasta aprobación
};

// --- Estado de Venta ---
export const SALES_STATUS = {
  // Estado consistente en todas las páginas
  isSalesOpen: false as boolean, // false = "Por confirmar", true = "Abierto"
  soldOut: false as boolean,
  availableSpots: 0 as number, // 0 = "Por confirmar"
  waitlistCount: 0 as number,
  status: 'pending' as const, // 'open' | 'pending' | 'closed' | 'sold_out'
};

// --- Atributos de Cohorte (transparentes e inclusivos) ---
export const COHORT_ATTRIBUTES = {
  // Atributos de perfil esperados - NUNCA sensibles discriminatorios
  expectedProfile: {
    // Perfil esperado - descriptions transparentes, sin inferir atributos sensibles
    description: 'Profesionales interesados en networking presencial de alta calidad',
    includes: ['Interés en conexiones reales', 'Disponibilidad para eventos presenciales'],
    excludes: [], // NUNCA atributos sensibles como género, raza, etc. como criterio de exclusión
  },
  admissionCriteria: [
    'Aceptación de las reglas de conducta RONDA',
    'Disponibilidad para la fecha y venue del evento',
    'Pago confirmado o reserva en waitlist',
  ],
  // CRITICAL: NUNCA agregar criterios que infrinjan derechos humanos o sean discriminatorios
  discriminatoryProhibited: true,
};

// Exporta helper para obtener estado neutral
export function getNeutralStatus(field: keyof typeof SALES_STATUS): string {
  const mapping: Record<keyof typeof SALES_STATUS, string> = {
    isSalesOpen: 'Por confirmar',
    soldOut: 'No',
    availableSpots: 'Por confirmar',
    waitlistCount: 'Por confirmar',
    status: 'Por confirmar',
  };
  return mapping[field] || 'Por confirmar';
}