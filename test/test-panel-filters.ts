import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  normalizeFilterText,
  matchesSearchQuery,
  matchesSuperAdminEventFilter,
  matchesHostNightFilter,
  matchesBookingPaymentFilter,
  matchesMetricsPeriod
} from '../src/utils/panel-filters.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('=== Suite de Pruebas: Filtros Canónicos de Paneles RONDA ===');

test('normalizeFilterText elimina tildes, mayúsculas y espacios extra', () => {
  assert.equal(normalizeFilterText('  Usaquén  ·  Bogotá  '), 'usaquen · bogota');
  assert.equal(normalizeFilterText('César De La Croix'), 'cesar de la croix');
  assert.equal(normalizeFilterText(null), '');
  assert.equal(normalizeFilterText(undefined), '');
});

test('matchesSearchQuery soporta acentos y múltiples términos', () => {
  assert.equal(matchesSearchQuery(['Camila Gómez', 'Usaquén', 'RND-4410'], 'gomez usaquen'), true);
  assert.equal(matchesSearchQuery(['Camila Gómez', 'Usaquén'], 'chapinero'), false);
  assert.equal(matchesSearchQuery(['Vintrash Bar'], ''), true);
});

test('matchesSuperAdminEventFilter clasifica todos los estados de eventos', () => {
  assert.equal(matchesSuperAdminEventFilter('waiting', 'all'), true);
  assert.equal(matchesSuperAdminEventFilter('waiting', 'upcoming'), true);
  assert.equal(matchesSuperAdminEventFilter('upcoming', 'upcoming'), true);
  assert.equal(matchesSuperAdminEventFilter('live', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('active', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('in_progress', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('finished', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('completed', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('cancelled', 'upcoming'), false);
  assert.equal(matchesSuperAdminEventFilter('pending_approval', 'upcoming'), false);

  assert.equal(matchesSuperAdminEventFilter('live', 'live'), true);
  assert.equal(matchesSuperAdminEventFilter('active', 'live'), true);
  assert.equal(matchesSuperAdminEventFilter('in_progress', 'live'), true);
  assert.equal(matchesSuperAdminEventFilter('waiting', 'live'), false);

  assert.equal(matchesSuperAdminEventFilter('finished', 'past'), true);
  assert.equal(matchesSuperAdminEventFilter('completed', 'past'), true);
  assert.equal(matchesSuperAdminEventFilter('waiting', 'past'), false);

  assert.equal(matchesSuperAdminEventFilter('cancelled', 'cancelled'), true);
  assert.equal(matchesSuperAdminEventFilter('pending_approval', 'pending_approval'), true);
});

test('matchesHostNightFilter alinea completed/finished y waiting/live', () => {
  assert.equal(matchesHostNightFilter('waiting', 'all'), true);
  assert.equal(matchesHostNightFilter('cancelled', 'all'), false);
  assert.equal(matchesHostNightFilter('waiting', 'waiting'), true);
  assert.equal(matchesHostNightFilter('in_progress', 'waiting'), true);
  assert.equal(matchesHostNightFilter('active', 'waiting'), true);
  assert.equal(matchesHostNightFilter('completed', 'completed'), true);
  assert.equal(matchesHostNightFilter('finished', 'completed'), true);
  assert.equal(matchesHostNightFilter('upcoming', 'upcoming'), true);
  assert.equal(matchesHostNightFilter('waiting', 'upcoming'), true);
  assert.equal(matchesHostNightFilter('cancelled', 'cancelled'), true);
  assert.equal(matchesHostNightFilter('pending_approval', 'pending_approval'), true);
});

test('matchesBookingPaymentFilter resuelve mismatch pending_door vs pending_por_validar', () => {
  const paidUser = { paymentPending: false, hasTicket: true };
  const pendingUser = { paymentPending: true, hasTicket: false };
  const unpaidUser = { paymentPending: false, hasTicket: false };

  assert.equal(matchesBookingPaymentFilter(paidUser, 'all'), true);
  assert.equal(matchesBookingPaymentFilter(paidUser, 'paid'), true);
  assert.equal(matchesBookingPaymentFilter(paidUser, 'confirmed'), true);
  assert.equal(matchesBookingPaymentFilter(paidUser, 'pending_door'), false);
  assert.equal(matchesBookingPaymentFilter(paidUser, 'pending'), false);

  assert.equal(matchesBookingPaymentFilter(pendingUser, 'pending_door'), true);
  assert.equal(matchesBookingPaymentFilter(pendingUser, 'pending_por_validar'), true);
  assert.equal(matchesBookingPaymentFilter(pendingUser, 'pending'), true);
  assert.equal(matchesBookingPaymentFilter(pendingUser, 'confirmed'), false);

  assert.equal(matchesBookingPaymentFilter(unpaidUser, 'pending'), true);
  assert.equal(matchesBookingPaymentFilter(unpaidUser, 'paid'), false);
});

test('matchesMetricsPeriod filtra correctamente por mes, trimestre e histórico', () => {
  const now = new Date('2026-12-27T12:00:00Z').getTime();
  const sameMonth = new Date('2026-12-05T12:00:00Z').getTime();
  const sameQuarterDiffMonth = new Date('2026-10-15T12:00:00Z').getTime();
  const prevQuarter = new Date('2026-08-15T12:00:00Z').getTime();

  assert.equal(matchesMetricsPeriod(sameMonth, 'month', now), true);
  assert.equal(matchesMetricsPeriod(sameQuarterDiffMonth, 'month', now), false);
  assert.equal(matchesMetricsPeriod(sameQuarterDiffMonth, 'quarter', now), true);
  assert.equal(matchesMetricsPeriod(prevQuarter, 'quarter', now), false);
  assert.equal(matchesMetricsPeriod(prevQuarter, 'all', now), true);
  assert.equal(matchesMetricsPeriod(0, 'month', now), false);
});

test('Regresión estructural: superadmin.ts no usa #sa-stage y tiene todos los filtros conectados', () => {
  const src = fs.readFileSync('src/superadmin.ts', 'utf8');
  assert.equal(src.includes("getElementById('sa-stage')"), false, 'No debe referenciar #sa-stage');
  assert.equal(src.includes("getElementById('sa-filter-events')"), true);
  assert.equal(src.includes("getElementById('sa-search-booking')"), true);
  assert.equal(src.includes("getElementById('sa-filter-booking')"), true);
  assert.equal(src.includes("getElementById('sa-metrics-period')"), true);
});

test('Regresión estructural: host-admin.ts actualiza tbody sin destruir input de búsqueda', () => {
  const src = fs.readFileSync('src/host-admin.ts', 'utf8');
  assert.equal(src.includes('id="host-bookings-tbody"'), true);
  assert.equal(src.includes('matchesBookingPaymentFilter'), true);
  assert.equal(src.includes('matchesHostNightFilter'), true);
});

console.log(`\n✅ ${passed}/${passed} pruebas de filtros superadas.`);
