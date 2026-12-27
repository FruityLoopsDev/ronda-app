/**
 * Módulo canónico y puro de filtrado para todos los paneles de RONDA.
 * Centraliza normalización de texto (sin tildes/mayúsculas) y clasificación
 * de estados para evitar divergencias entre UI, Firestore y paneles.
 */

export type SuperAdminEventFilter =
  | 'all'
  | 'upcoming'
  | 'live'
  | 'past'
  | 'cancelled'
  | 'pending_approval';

export type HostNightFilter =
  | 'all'
  | 'waiting'
  | 'upcoming'
  | 'completed'
  | 'cancelled'
  | 'pending_approval';

export type BookingPaymentFilter =
  | 'all'
  | 'confirmed'
  | 'paid'
  | 'pending'
  | 'pending_door'
  | 'pending_por_validar';

export type MetricsPeriodFilter = 'month' | 'quarter' | 'all';

/**
 * Normaliza cualquier texto para búsquedas y comparaciones de zonas:
 * minúsculas, sin diacríticos/tildes y espacios colapsados.
 */
export function normalizeFilterText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Evalúa si un conjunto de campos coincide con una consulta de búsqueda.
 * Soporta múltiples palabras separadas por espacio (todas deben aparecer).
 */
export function matchesSearchQuery(fields: unknown[], query: string): boolean {
  const qNorm = normalizeFilterText(query);
  if (!qNorm) return true;
  const haystack = normalizeFilterText(fields.filter((f) => f !== null && f !== undefined).join(' '));
  if (!haystack) return false;
  const tokens = qNorm.split(' ').filter(Boolean);
  return tokens.every((token) => haystack.includes(token));
}

const LIVE_EVENT_STATUSES = new Set(['live', 'active', 'in_progress']);
const PAST_EVENT_STATUSES = new Set(['finished', 'completed']);
const CANCELLED_EVENT_STATUSES = new Set(['cancelled', 'canceled', 'rejected']);
const PENDING_APPROVAL_STATUSES = new Set(['pending_approval']);

/**
 * Clasificación canónica de noches/eventos en el panel SuperAdmin (`#sa-filter-events`).
 */
export function matchesSuperAdminEventFilter(
  rawStatus: string | undefined | null,
  filter: SuperAdminEventFilter
): boolean {
  const st = normalizeFilterText(rawStatus || 'waiting');
  switch (filter) {
    case 'all':
      return true;
    case 'live':
      return LIVE_EVENT_STATUSES.has(st);
    case 'past':
      return PAST_EVENT_STATUSES.has(st);
    case 'cancelled':
      return CANCELLED_EVENT_STATUSES.has(st);
    case 'pending_approval':
      return PENDING_APPROVAL_STATUSES.has(st);
    case 'upcoming':
      return (
        !LIVE_EVENT_STATUSES.has(st) &&
        !PAST_EVENT_STATUSES.has(st) &&
        !CANCELLED_EVENT_STATUSES.has(st) &&
        !PENDING_APPROVAL_STATUSES.has(st)
      );
    default:
      return true;
  }
}

/**
 * Clasificación canónica de noches en el panel Host Admin (`/admin`).
 */
export function matchesHostNightFilter(
  rawStatus: string | undefined | null,
  filter: HostNightFilter
): boolean {
  const st = normalizeFilterText(rawStatus || 'waiting');
  switch (filter) {
    case 'all':
      return !CANCELLED_EVENT_STATUSES.has(st);
    case 'waiting':
      // "Próxima en Sala": listas en espera o ya en vivo en sala
      return st === 'waiting' || LIVE_EVENT_STATUSES.has(st);
    case 'upcoming':
      // "Futuras": programadas/abiertas (incluye waiting si aún no inicia)
      return st === 'upcoming' || st === 'open' || st === 'scheduled' || st === 'waiting';
    case 'completed':
      // "Cerradas": tanto completed como finished
      return PAST_EVENT_STATUSES.has(st);
    case 'cancelled':
      return CANCELLED_EVENT_STATUSES.has(st);
    case 'pending_approval':
      return PENDING_APPROVAL_STATUSES.has(st);
    default:
      return true;
  }
}

/**
 * Clasificación unificada de estado de pago para Reservas (SuperAdmin y Host Admin).
 */
export function matchesBookingPaymentFilter(
  user: { paymentPending?: boolean; hasTicket?: boolean } | null | undefined,
  filter: BookingPaymentFilter
): boolean {
  if (filter === 'all') return true;
  const isPending = Boolean(user?.paymentPending) || !user?.hasTicket;
  if (filter === 'confirmed' || filter === 'paid') {
    return !user?.paymentPending && Boolean(user?.hasTicket);
  }
  if (filter === 'pending' || filter === 'pending_door' || filter === 'pending_por_validar') {
    return isPending;
  }
  return true;
}

/**
 * Evalúa si un timestamp (ms) pertenece al periodo seleccionado en Métricas.
 */
export function matchesMetricsPeriod(
  timestampMs: number,
  period: MetricsPeriodFilter,
  nowMs: number = Date.now()
): boolean {
  if (period === 'all') return true;
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  const now = new Date(nowMs);
  const dt = new Date(timestampMs);
  if (period === 'month') {
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }
  if (period === 'quarter') {
    const currentQ = Math.floor(now.getMonth() / 3);
    const dtQ = Math.floor(dt.getMonth() / 3);
    return dt.getFullYear() === now.getFullYear() && dtQ === currentQ;
  }
  return true;
}
