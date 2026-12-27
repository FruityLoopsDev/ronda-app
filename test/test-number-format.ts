import assert from 'node:assert/strict';
import {
  toSafeNumber,
  toNonNegativeNumber,
  parseCopAmount,
  safeDivide,
  safePercent,
  formatNumber,
  formatCop,
  normalizeNightClosing
} from '../src/utils/number-format.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('=== Suite de Pruebas: Formateo Numérico Seguro y Normalización de Cierres ===');

test('toSafeNumber rechaza NaN, Infinity, null, undefined, booleanos y texto inválido', () => {
  assert.equal(toSafeNumber(42), 42);
  assert.equal(toSafeNumber(' 1500 '), 1500);
  assert.equal(toSafeNumber(-10), -10);
  assert.equal(toSafeNumber(NaN), 0);
  assert.equal(toSafeNumber(Infinity), 0);
  assert.equal(toSafeNumber(-Infinity), 0);
  assert.equal(toSafeNumber(undefined), 0);
  assert.equal(toSafeNumber(null), 0);
  assert.equal(toSafeNumber(true), 0);
  assert.equal(toSafeNumber(''), 0);
  assert.equal(toSafeNumber('N/A', 99), 99);
  assert.equal(toSafeNumber({}, 7), 7);
});

test('toNonNegativeNumber acota valores negativos e inválidos a 0', () => {
  assert.equal(toNonNegativeNumber(25000), 25000);
  assert.equal(toNonNegativeNumber(-500), 0);
  assert.equal(toNonNegativeNumber(undefined), 0);
  assert.equal(toNonNegativeNumber(NaN), 0);
});

test('parseCopAmount extrae enteros de montos formateados o numéricos', () => {
  assert.equal(parseCopAmount('$55.000 COP'), 55000);
  assert.equal(parseCopAmount(75000), 75000);
  assert.equal(parseCopAmount(''), 0);
  assert.equal(parseCopAmount(undefined), 0);
});

test('safeDivide y safePercent nunca devuelven NaN ni Infinity', () => {
  assert.equal(safeDivide(100, 4), 25);
  assert.equal(safeDivide(100, 0), 0);
  assert.equal(safeDivide(undefined, 10), 0);
  assert.equal(safeDivide(NaN, NaN, -1), -1);

  assert.equal(safePercent(20, 24), 83);
  assert.equal(safePercent(30, 24), 100);
  assert.equal(safePercent(0, 0), 0);
  assert.equal(safePercent(undefined, 24), 0);
  assert.equal(safePercent(10, NaN), 0);
});

test('formatCop nunca produce $NaN COP ante entradas corruptas o faltantes', () => {
  const badInputs: unknown[] = [undefined, null, NaN, Infinity, -Infinity, '', 'NaN', 'abc', {}, []];
  for (const input of badInputs) {
    const out = formatCop(input);
    assert.equal(out.includes('NaN'), false, `formatCop(${String(input)}) devolvió ${out}`);
    assert.equal(out.includes('Infinity'), false, `formatCop(${String(input)}) devolvió ${out}`);
    assert.equal(out, '$0 COP');
  }
  assert.equal(formatCop(528000), `$${(528000).toLocaleString('es-CO')} COP`);
  assert.equal(formatCop(528000, { suffix: false }), `$${(528000).toLocaleString('es-CO')}`);
  assert.equal(formatCop(-5000), '$0 COP');
  assert.equal(formatCop(-5000, { allowNegative: true }), `-$${(5000).toLocaleString('es-CO')} COP`);
  assert.equal(formatCop(undefined, { fallback: '—' }), '—');
});

test('formatNumber formatea enteros seguros sin NaN', () => {
  assert.equal(formatNumber(12345), (12345).toLocaleString('es-CO'));
  assert.equal(formatNumber(NaN), '0');
  assert.equal(formatNumber(undefined), '0');
});

test('normalizeNightClosing reconcilia documentos de seed/legados con barSettlementCop sin barTotalCop', () => {
  const seededDoc = {
    venueId: 'venue-caronte',
    eventId: 'evt-seed-finished-001',
    status: 'approved',
    attendeesCount: 20,
    cocktailsServed: 20,
    barPackagePriceCop: 22000,
    barSettlementCop: 440000,
    closedByUid: 'admin-1',
    hostNotes: 'Noche excelente',
    closedAt: '2026-12-26T04:00:00.000Z'
  };

  const normalized = normalizeNightClosing(seededDoc, 'venue-caronte_evt-seed-finished-001');
  assert.equal(normalized.id, 'venue-caronte_evt-seed-finished-001');
  assert.equal(normalized.barTotalCop, 440000);
  assert.equal(normalized.netVenueCop, 440000);
  assert.equal(normalized.includedDrinksCount, 20);
  assert.equal(normalized.extraDrinksCop, 0);
  assert.equal(normalized.foodCop, 0);
  assert.equal(normalized.rondaCommissionCop, 0);
  assert.equal(normalized.operatorUid, 'admin-1');
  assert.equal(normalized.notes, 'Noche excelente');
  assert.equal(formatCop(normalized.barTotalCop), `$${(440000).toLocaleString('es-CO')} COP`);
});

test('normalizeNightClosing calcula barTotalCop desde cocktailsServed * barPackagePriceCop si faltan totales', () => {
  const partialDoc = {
    venueId: 'venue-1',
    eventId: 'evt-2',
    status: 'submitted',
    attendeesCount: 24,
    cocktailsServed: 24,
    barPackagePriceCop: 22000,
    extraDrinksCop: 60000,
    foodCop: 40000,
    rondaCommissionCop: 50000
  };

  const normalized = normalizeNightClosing(partialDoc, 'venue-1_evt-2');
  assert.equal(normalized.barTotalCop, 24 * 22000 + 60000 + 40000);
  assert.equal(normalized.netVenueCop, 24 * 22000 + 60000 + 40000 - 50000);
});

test('normalizeNightClosing blinda documentos totalmente vacíos o corruptos con 0 finito', () => {
  const corruptDoc = {
    barTotalCop: NaN,
    attendeesCount: undefined,
    extraDrinksCop: 'invalid',
    foodCop: Infinity,
    status: 'unknown_status'
  };

  const normalized = normalizeNightClosing(corruptDoc, 'corrupt-id');
  assert.equal(normalized.barTotalCop, 0);
  assert.equal(normalized.attendeesCount, 0);
  assert.equal(normalized.extraDrinksCop, 0);
  assert.equal(normalized.foodCop, 0);
  assert.equal(normalized.netVenueCop, 0);
  assert.equal(normalized.status, 'draft');
  assert.equal(formatCop(normalized.barTotalCop), '$0 COP');
});

console.log(`\n✅ ${passed}/${passed} pruebas aprobadas.`);
