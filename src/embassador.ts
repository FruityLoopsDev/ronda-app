/**
 * src/embassador.ts
 * Sistema de embassadores para la adquisición de fundadores.
 * 
 * Reglas de negocio:
 * - Una recompensa solo es válida cuando cumple condiciones comerciales aprobadas.
 * - Evitar pagos automáticos o premios duplicados.
 * - Cada embassador tiene un código único y enlace de invitación.
 */

export interface Embassador {
  id: string;                           // UID del embassador (Firebase Auth)
  codigoUnico: string;                  // Código de invitación único (ej. RND-ABC123)
  enlaceInvitacion: string;             // URL de invitación con código (ej. ronda.uno/invite/RND-ABC123)
  leadsAtribuidos: number;              // Cantidad total de leads atribuidos
  registrosVerificados: number;         // Cuántos leads pasaron KYC/verificación
  comprasConfirmadas: number;           // Transacciones de pago confirmadas
  asistencias: number;                  // Eventos asistidos por leads atribuidos
  recompensasPendientes: number;        // Recompensas por entregar
  recompensasAprobadas: number;         // Recompensas ya entregadas
  estado: 'activo' | 'inactivo' | 'suspendido';
  fechaCreacion: string;                // ISO timestamp
  ultimaActualizacion: string;          // ISO timestamp
}

// Schema para Firestore: collection 'embassadors/{embassadorId}'
export const EMBASADOR_FIRESTORE_SCHEMA = {
  collection: 'embassadors',
  fields: {
    codigoUnico: 'string',
    enlaceInvitacion: 'string',
    leadsAtribuidos: 'number',
    registrosVerificados: 'number',
    comprasConfirmadas: 'number',
    asistencias: 'number',
    recompensasPendientes: 'number',
    recompensasAprobadas: 'number',
    estado: 'string', // 'activo' | 'inactivo' | 'suspendido'
    fechaCreacion: 'timestamp',
    ultimaActualizacion: 'timestamp',
  },
};

// Datos por lead atribuido
export interface LeadAtribuido {
  leadId: string;
  embassadorId: string;              // Código del embassador que lo refirió
  fechaAtribucion: string;           // ISO timestamp
  estado: 'pending' | 'verified' | 'converted' | 'attended' | 'cancelled';
  recompensaElegible: boolean;       // Si cumple condiciones para recompensa
  recompensaEntregada: boolean;      // Evitar duplicados
}

// Reglas de validación de recompensas
export const REWARD_VALIDATION_RULES = {
  // Una recompensa se considera válida solo cuando:
  minLeadsVerificados: 1,           // Mínimo 1 lead verificado
  minComprasConfirmadas: 1,         // Mínimo 1 compra confirmada
  recompensaPorLead: 0,             // En COP - 0 significa "Por confirmar"
  recompensaPorCompra: 0,           // En COP - 0 significa "Por confirmar"
  maxRecompensasPorembassador: 0,    // 0 significa "Por confirmar"
  requiereAprobacionComercial: true,
};

/**
 * Genera un código único de embassador basado en el UID.
 */
export function generarCodigoUnico(uid: string): string {
  const hash = uid.substring(uid.length - 6).toUpperCase();
  return `RND-${hash}`;
}

/**
 * Genera el enlace de invitación para un embassador.
 */
export function generarEnlaceInvitacion(codigoUnico: string): string {
  return `https://ronda.uno/invite/${codigoUnico}`;
}

/**
 * Valida si un embassador es elegible para recibir una recompensa.
 * Una recompensa solo se entrega cuando cumple condiciones aprobadas.
 */
export function esElegibleParaRecompensa(embassador: Embassador): boolean {
  if (!REWARD_VALIDATION_RULES.requiereAprobacionComercial) {
    return false;
  }
  return (
    embassador.registrosVerificados >= REWARD_VALIDATION_RULES.minLeadsVerificados &&
    embassador.comprasConfirmadas >= REWARD_VALIDATION_RULES.minComprasConfirmadas &&
    embassador.recompensasPendientes < (REWARD_VALIDATION_RULES.maxRecompensasPorembassador || Infinity)
  );
}

/**
 * Calcula la recompensa pendiente para un embassador.
 * Retorna el monto en COP.
 */
export function calcularRecompensaPendiente(embassador: Embassador): number {
  if (!esElegibleParaRecompensa(embassador)) {
    return 0;
  }
  return (
    embassador.registrosVerificados * REWARD_VALIDATION_RULES.recompensaPorLead +
    embassador.comprasConfirmadas * REWARD_VALIDATION_RULES.recompensaPorCompra
  );
}

/**
 * Estado inicial para un nuevo embassador.
 */
export function estadoInicialEmbassador(uid: string): Embassador {
  const codigoUnico = generarCodigoUnico(uid);
  const enlaceInvitacion = generarEnlaceInvitacion(codigoUnico);
  const now = new Date().toISOString();

  return {
    id: uid,
    codigoUnico,
    enlaceInvitacion,
    leadsAtribuidos: 0,
    registrosVerificados: 0,
    comprasConfirmadas: 0,
    asistencias: 0,
    recompensasPendientes: 0,
    recompensasAprobadas: 0,
    estado: 'activo',
    fechaCreacion: now,
    ultimaActualizacion: now,
  };
}
