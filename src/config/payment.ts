/**
 * src/config/payment.ts — Configuración de pasarela de pago con feature flag.
 * RONDA opera por defecto en modo Nequi con comprobante y verificación manual.
 * El modo Wompi solo se activa explícitamente mediante VITE_PAYMENT_MODE='wompi'.
 */

export type PaymentMode = 'nequi_manual' | 'wompi';

const env = (import.meta as any).env || {};

/**
 * Modo de pago activo desde variables de entorno. Default: 'nequi_manual'.
 * Reversible: definir VITE_PAYMENT_MODE='wompi' para reactivar la pasarela Wompi.
 */
export const PAYMENT_MODE: PaymentMode =
  env.VITE_PAYMENT_MODE === 'wompi' ? 'wompi' : 'nequi_manual';

/** Retorna true solo si la pasarela Wompi está explícitamente habilitada. */
export function isWompiEnabled(): boolean {
  return PAYMENT_MODE === 'wompi';
}

/** Número Nequi oficial de recaudo de RONDA. */
export const NEQUI_PHONE: string = String(env.VITE_NEQUI_PHONE || '3169749677').trim();

/** Número Nequi formateado para lectura rápida (ej. 316 974 9677). */
export function formatNequiPhone(phone: string = NEQUI_PHONE): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return phone;
}

/** Ruta o URL del código QR de Nequi (opcional). */
export const NEQUI_QR_URL: string = String(env.VITE_NEQUI_QR_URL || '/nequi-qr.png').trim();

/** Línea WhatsApp Concierge / Mesa Ops para soporte de pagos. */
export const CONCIERGE_WHATSAPP: string = String(
  env.VITE_CONCIERGE_WHATSAPP || '573026543854'
).replace(/\D/g, '');

/** Genera una referencia trazable para pagos manuales por Nequi. */
export function generateNequiReference(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `NEQ-${ts}-${rnd}`;
}
