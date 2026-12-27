/**
 * number-format.ts — Módulo canónico de aritmética y formateo numérico seguro para RONDA.
 *
 * Garantiza que ningún panel, KPI, recibo o exportación pueda mostrar `$NaN COP`,
 * `NaN %`, `Infinity` o `undefined` ante datos incompletos, nulos o con esquema legado
 * provenientes de Firestore.
 */

export type NightClosingStatus = 'draft' | 'submitted' | 'approved' | 'settled';

export interface NightClosingShape {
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
  status: NightClosingStatus;
  notes?: string;
  adjustmentLog?: {
    at: string;
    by: string;
    reason: string;
    amountDeltaCop: number;
  }[];
}

const VALID_CLOSING_STATUSES = new Set<NightClosingStatus>([
  'draft',
  'submitted',
  'approved',
  'settled'
]);

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Convierte un valor desconocido a un número finito seguro.
 * Rechaza NaN, Infinity, -Infinity, null, undefined, booleanos, objetos y strings no numéricos.
 */
export function toSafeNumber(value: unknown, fallback = 0): number {
  const parsed = parseFiniteNumber(value);
  if (parsed !== null) return parsed;
  return typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
}

/**
 * Convierte un valor desconocido a un número finito >= 0.
 */
export function toNonNegativeNumber(value: unknown, fallback = 0): number {
  const n = toSafeNumber(value, fallback);
  return n < 0 ? 0 : n;
}

/**
 * Parsea un monto COP que puede venir como número o texto formateado (ej. "$55.000 COP").
 */
export function parseCopAmount(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return toSafeNumber(value, fallback);
  if (typeof value !== 'string') return toSafeNumber(fallback, 0);
  const digits = value.replace(/[^0-9-]/g, '');
  if (!digits || digits === '-') return toSafeNumber(fallback, 0);
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : toSafeNumber(fallback, 0);
}

/**
 * División segura que evita NaN / Infinity cuando el denominador es 0 o inválido.
 */
export function safeDivide(numerator: unknown, denominator: unknown, fallback = 0): number {
  const num = parseFiniteNumber(numerator);
  const den = parseFiniteNumber(denominator);
  if (num === null || den === null || den === 0) {
    return toSafeNumber(fallback, 0);
  }
  const result = num / den;
  return Number.isFinite(result) ? result : toSafeNumber(fallback, 0);
}

/**
 * Porcentaje entero seguro (por defecto acotado a [0, 100]).
 */
export function safePercent(
  part: unknown,
  total: unknown,
  options?: { clamp?: boolean }
): number {
  const clamp = options?.clamp ?? true;
  const p = parseFiniteNumber(part);
  const t = parseFiniteNumber(total);
  if (p === null || t === null || t <= 0) return 0;
  const raw = Math.round((p / t) * 100);
  if (!Number.isFinite(raw)) return 0;
  return clamp ? Math.max(0, Math.min(100, raw)) : raw;
}

/**
 * Formatea un entero con separadores de miles `es-CO`, garantizando salida finita.
 */
export function formatNumber(value: unknown, fallback = 0): string {
  const n = Math.round(toSafeNumber(value, fallback));
  return n.toLocaleString('es-CO');
}

export interface FormatCopOptions {
  /** Incluir sufijo " COP" al final. Por defecto: true. */
  suffix?: boolean;
  /** Permitir montos negativos (ej. "-$25.000 COP"). Por defecto: false (acota a 0). */
  allowNegative?: boolean;
  /** Texto alternativo si el valor de entrada no es numérico finito. */
  fallback?: string;
}

/**
 * Formatea un monto en Pesos Colombianos (COP) de forma blindada contra NaN/undefined/Infinity.
 * Ejemplos:
 * - formatCop(528000) -> "$528.000 COP"
 * - formatCop(528000, { suffix: false }) -> "$528.000"
 * - formatCop(undefined) -> "$0 COP"
 * - formatCop(NaN) -> "$0 COP"
 */
export function formatCop(amount: unknown, options?: FormatCopOptions): string {
  const suffix = options?.suffix ?? true;
  const allowNegative = options?.allowNegative ?? false;
  const parsed = parseFiniteNumber(amount);

  if (parsed === null) {
    if (options?.fallback !== undefined) return options.fallback;
    return suffix ? '$0 COP' : '$0';
  }

  const rounded = Math.round(parsed);
  if (rounded < 0 && !allowNegative) {
    return suffix ? '$0 COP' : '$0';
  }

  const sign = rounded < 0 ? '-' : '';
  const absFormatted = Math.abs(rounded).toLocaleString('es-CO');
  return `${sign}$${absFormatted}${suffix ? ' COP' : ''}`;
}

function hasFiniteNumber(value: unknown): boolean {
  return parseFiniteNumber(value) !== null;
}

/**
 * Normaliza un documento de `night_closings` desde Firestore, garantizando que todos
 * los campos numéricos sean finitos y reconciliando esquemas legados o de seed
 * (como `barSettlementCop`, `cocktailsServed`, `barPackagePriceCop`, `closedByUid`).
 */
export function normalizeNightClosing(
  raw: Record<string, unknown> | null | undefined,
  docId?: string
): NightClosingShape {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(docId || src.id || src.closingId || '');
  const venueId = String(src.venueId || '');
  const eventId = String(src.eventId || '');
  const closingId = String(src.closingId || id);

  const attendeesCount = toNonNegativeNumber(src.attendeesCount, 0);
  const includedDrinksCount = hasFiniteNumber(src.includedDrinksCount)
    ? toNonNegativeNumber(src.includedDrinksCount, 0)
    : hasFiniteNumber(src.cocktailsServed)
      ? toNonNegativeNumber(src.cocktailsServed, 0)
      : attendeesCount;

  const extraDrinksCop = toNonNegativeNumber(src.extraDrinksCop, 0);
  const foodCop = toNonNegativeNumber(src.foodCop, 0);
  const rondaCommissionCop = toNonNegativeNumber(src.rondaCommissionCop, 0);
  const barPackagePriceCop = toNonNegativeNumber(src.barPackagePriceCop, 0);

  let barTotalCop: number;
  if (hasFiniteNumber(src.barTotalCop)) {
    barTotalCop = toNonNegativeNumber(src.barTotalCop, 0);
  } else if (hasFiniteNumber(src.barSettlementCop)) {
    barTotalCop = toNonNegativeNumber(src.barSettlementCop, 0);
  } else if (includedDrinksCount > 0 && barPackagePriceCop > 0) {
    barTotalCop = Math.round(includedDrinksCount * barPackagePriceCop + extraDrinksCop + foodCop);
  } else {
    barTotalCop = Math.round(extraDrinksCop + foodCop);
  }

  const netVenueCop = hasFiniteNumber(src.netVenueCop)
    ? Math.round(toSafeNumber(src.netVenueCop, 0))
    : Math.round(barTotalCop - rondaCommissionCop);

  const rawStatus = typeof src.status === 'string' ? src.status.toLowerCase().trim() : '';
  const status: NightClosingStatus = VALID_CLOSING_STATUSES.has(rawStatus as NightClosingStatus)
    ? (rawStatus as NightClosingStatus)
    : 'draft';

  const closedAt = typeof src.closedAt === 'string' ? src.closedAt : '';
  const operatorUid = String(src.operatorUid || src.closedByUid || '');
  const notesRaw = src.notes ?? src.hostNotes;
  const notes = typeof notesRaw === 'string' && notesRaw.trim() ? notesRaw : undefined;

  const normalized: NightClosingShape = {
    ...(src as Record<string, unknown>),
    id,
    closingId,
    venueId,
    eventId,
    closedAt,
    operatorUid,
    attendeesCount,
    includedDrinksCount,
    extraDrinksCop,
    foodCop,
    barTotalCop,
    rondaCommissionCop,
    netVenueCop,
    status
  };

  if (notes !== undefined) {
    normalized.notes = notes;
  }

  return normalized;
}
