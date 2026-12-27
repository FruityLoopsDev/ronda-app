// scripts/stress-test.ts — Suite de Stress Test Algorítmico (Fase 23, T-23.1)
// Ejecutar: node scripts/stress-test.ts

declare const process: {
  exit(code?: number): never;
  memoryUsage(): { heapUsed: number; rss: number };
};

import { buildNightPlan } from '../src/mem-rr-v2/engine.ts';
import type { Participant, History, Encounter, RoomGraph, NightPlan } from '../src/mem-rr-v2/types.ts';

function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class MapHistory implements History {
  map = new Map<string, Encounter>();
  get(uid1: string, uid2: string): Encounter | null {
    const k = uid1 < uid2 ? `${uid1}|${uid2}` : `${uid2}|${uid1}`;
    return this.map.get(k) ?? null;
  }
  set(uid1: string, uid2: string, e: Encounter): void {
    const k = uid1 < uid2 ? `${uid1}|${uid2}` : `${uid2}|${uid1}`;
    this.map.set(k, e);
  }
}

function makeParticipants(nA: number, nB: number, seed: number): { sideA: Participant[]; sideB: Participant[] } {
  const rnd = mulberry32(seed);
  const interestsPool = ['salsa', 'vino', 'arte', 'jazz', 'cine', 'viajes'];
  const pickInterests = () => [
    interestsPool[Math.floor(rnd() * interestsPool.length)],
    interestsPool[Math.floor(rnd() * interestsPool.length)]
  ];

  const sideA: Participant[] = Array.from({ length: nA }, (_, i) => ({
    uid: `F${i}`,
    gender: 'F',
    orientation: 'M',
    age: 25 + Math.floor(rnd() * 14),
    interests: pickInterests(),
    verified: true,
    blocked: []
  }));
  const sideB: Participant[] = Array.from({ length: nB }, (_, i) => ({
    uid: `M${i}`,
    gender: 'M',
    orientation: 'F',
    age: 25 + Math.floor(rnd() * 14),
    interests: pickInterests(),
    verified: true,
    blocked: []
  }));

  return { sideA, sideB };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function assertOk(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function extractPairedPairs(plan: NightPlan): Set<string> {
  const pairs = new Set<string>();
  for (const r of plan.rounds) {
    for (const t of r.tables) {
      if (t.a && t.b) {
        const k = t.a.uid < t.b.uid ? `${t.a.uid}|${t.b.uid}` : `${t.b.uid}|${t.a.uid}`;
        pairs.add(k);
      }
      if (t.ap && t.bp) {
        for (const a of t.ap) {
          for (const b of t.bp) {
            const k = a.uid < b.uid ? `${a.uid}|${b.uid}` : `${b.uid}|${a.uid}`;
            pairs.add(k);
          }
        }
      }
    }
  }
  return pairs;
}

interface ScenarioMetrics {
  name: string;
  p50: number;
  p95: number;
  max: number;
  heapMb: number;
  coveragePct: number;
  passed: boolean;
  details: string;
}

function benchmarkScenario(
  name: string,
  iterations: number,
  slaMaxMs: number,
  fn: (iter: number) => { plan: NightPlan; extraCheck?: () => string }
): ScenarioMetrics {
  const times: number[] = [];
  let lastPlan!: NightPlan;
  let details = '';

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const res = fn(i);
    const elapsed = performance.now() - start;
    times.push(elapsed);
    lastPlan = res.plan;
    if (res.extraCheck) details = res.extraCheck();
  }

  const sorted = [...times].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const max = sorted[sorted.length - 1];
  const heapMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const passed = max < slaMaxMs;

  assertOk(
    passed,
    `${name} excedió SLA: max=${max.toFixed(2)} ms >= ${slaMaxMs} ms`
  );

  console.log(
    `✅ ${name}\n   p50=${p50.toFixed(2)} ms | p95=${p95.toFixed(2)} ms | max=${max.toFixed(2)} ms (SLA < ${slaMaxMs} ms) | heap=${heapMb.toFixed(1)} MB | cobertura=${lastPlan.metrics.coveragePct}%${details ? ' | ' + details : ''}`
  );

  return {
    name,
    p50,
    p95,
    max,
    heapMb,
    coveragePct: lastPlan.metrics.coveragePct,
    passed,
    details
  };
}

function runAll(): void {
  console.log('=== RONDA APP: STRESS TEST ALGORÍTMICO MEM-RR v2 (T-23.1) ===\n');
  const results: ScenarioMetrics[] = [];

  // 1. Sala Estándar (12M + 12H × 9 rondas): SLA < 50 ms
  results.push(
    benchmarkScenario('1. Sala Estándar (12M + 12H × 9 rondas)', 10, 50, (iter) => {
      const { sideA, sideB } = makeParticipants(12, 12, 100 + iter);
      const history = new MapHistory();
      const plan = buildNightPlan({ sideA, sideB, rounds: 9, history, config: { delta: 0 }, seed: iter + 1 });
      return {
        plan,
        extraCheck: () => {
          assertOk(plan.rounds.length === 9, 'Debe generar 9 rondas');
          return `rondas=${plan.rounds.length}`;
        }
      };
    })
  );

  // 2. Sala con Alta Densidad de Bloqueos (20M + 20H, 40% historial/vetos): 0 violaciones
  results.push(
    benchmarkScenario('2. Alta Densidad de Bloqueos (20M + 20H, 40% historial/vetos)', 5, 250, (iter) => {
      const { sideA, sideB } = makeParticipants(20, 20, 200 + iter);
      const rnd = mulberry32(300 + iter);
      const history = new MapHistory();
      const hardBlockedPairs = new Set<string>();

      for (const a of sideA) {
        for (const b of sideB) {
          const r = rnd();
          if (r < 0.25) {
            history.set(a.uid, b.uid, { n: 1, lastAtDaysAgo: 12, match: false });
          } else if (r < 0.40) {
            // Veto duro (bloqueo explícito)
            a.blocked!.push(b.uid);
            const k = a.uid < b.uid ? `${a.uid}|${b.uid}` : `${b.uid}|${a.uid}`;
            hardBlockedPairs.add(k);
          }
        }
      }

      const plan = buildNightPlan({ sideA, sideB, rounds: 9, history, config: { delta: 0 }, seed: iter + 1 });
      return {
        plan,
        extraCheck: () => {
          const used = extractPairedPairs(plan);
          let violations = 0;
          for (const k of used) {
            if (hardBlockedPairs.has(k)) violations++;
          }
          assertOk(violations === 0, `Se detectaron ${violations} violaciones de pares bloqueados`);
          return `vetos=${hardBlockedPairs.size}, violaciones=${violations}`;
        }
      };
    })
  );

  // 3. Caída Intra-Noche / No-Shows (15M + 15H, abandono de 4 personas en ronda 4): < 100 ms y 0 ausentes
  results.push(
    benchmarkScenario('3. Caída Intra-Noche / No-Shows (15M + 15H, -4 en ronda 4)', 5, 100, (iter) => {
      const { sideA, sideB } = makeParticipants(15, 15, 400 + iter);
      const history = new MapHistory();
      const initialPlan = buildNightPlan({ sideA, sideB, rounds: 9, history, config: { delta: 0 }, seed: iter + 1 });

      // Recolectar parejas que ya se conocieron en rondas 1..3
      const alreadyMet = new Set<string>();
      for (const r of initialPlan.rounds.slice(0, 3)) {
        for (const t of r.tables) {
          if (t.a && t.b) {
            const k = t.a.uid < t.b.uid ? `${t.a.uid}|${t.b.uid}` : `${t.b.uid}|${t.a.uid}`;
            alreadyMet.add(k);
          }
        }
      }

      // 4 personas abandonan antes de ronda 4 (2 de A, 2 de B)
      const droppedUids = new Set(['F0', 'F1', 'M0', 'M1']);
      const activeA = sideA.filter((p) => !droppedUids.has(p.uid));
      const activeB = sideB.filter((p) => !droppedUids.has(p.uid));

      const replan = buildNightPlan({
        sideA: activeA,
        sideB: activeB,
        rounds: 6, // rondas 4..9
        history,
        alreadyMet,
        config: { delta: 0 },
        seed: iter + 10
      });

      return {
        plan: replan,
        extraCheck: () => {
          let absentRefs = 0;
          let repeatsWithMet = 0;
          for (const r of replan.rounds) {
            for (const t of r.tables) {
              if (t.a && droppedUids.has(t.a.uid)) absentRefs++;
              if (t.b && droppedUids.has(t.b.uid)) absentRefs++;
              if (t.a && t.b) {
                const k = t.a.uid < t.b.uid ? `${t.a.uid}|${t.b.uid}` : `${t.b.uid}|${t.a.uid}`;
                if (alreadyMet.has(k)) repeatsWithMet++;
              }
            }
            for (const restP of r.rest) {
              if (droppedUids.has(restP.uid)) absentRefs++;
            }
          }
          assertOk(absentRefs === 0, `Referencias a ausentes: ${absentRefs}`);
          assertOk(repeatsWithMet === 0, `Repeticiones con alreadyMet: ${repeatsWithMet}`);
          return `ausentes=0, repeticiones=0`;
        }
      };
    })
  );

  // 4. Mesas de 4 + Grafo Espacial (tableSize: 4, delta: 0.35): cobertura >= 95%
  results.push(
    benchmarkScenario('4. Mesas de 4 + Grafo Espacial (tableSize: 4, delta: 0.35)', 5, 250, (iter) => {
      const { sideA, sideB } = makeParticipants(12, 12, 500 + iter);
      const history = new MapHistory();
      const room: RoomGraph = {
        maxDistance: 5,
        distance: (posA, posB) => Math.abs(posA - posB) / 5
      };

      const plan = buildNightPlan({
        sideA,
        sideB,
        rounds: 5,
        history,
        room,
        tableSize: 4,
        config: { delta: 0.35 },
        seed: iter + 1
      });

      return {
        plan,
        extraCheck: () => {
          assertOk(
            plan.metrics.coveragePct >= 95,
            `Cobertura esperada >= 95%, obtenida=${plan.metrics.coveragePct}%`
          );
          const hasTablesOf4 = plan.rounds.some((r) => r.tables.some((t) => (t.ap?.length ?? 0) === 2 && (t.bp?.length ?? 0) === 2));
          assertOk(hasTablesOf4, 'Debe generar mesas de 4 (2+2)');
          return `distTotal=${plan.metrics.totalDistance.toFixed(2)}`;
        }
      };
    })
  );

  // 5. Macro-Gala VIP (60M + 60H × 10 rondas): SLA < 1500 ms
  results.push(
    benchmarkScenario('5. Macro-Gala VIP (60M + 60H × 10 rondas)', 3, 1500, (iter) => {
      const { sideA, sideB } = makeParticipants(60, 60, 600 + iter);
      const history = new MapHistory();
      const plan = buildNightPlan({ sideA, sideB, rounds: 10, history, config: { delta: 0 }, seed: iter + 1 });
      return {
        plan,
        extraCheck: () => {
          assertOk(plan.rounds.length === 10, 'Debe generar 10 rondas');
          return `mesas/ronda=${plan.rounds[0]?.tables.length ?? 0}`;
        }
      };
    })
  );

  const allPassed = results.every((r) => r.passed);
  console.log(`\n${allPassed ? '✅' : '❌'} RESUMEN T-23.1: ${results.filter((r) => r.passed).length}/${results.length} escenarios aprobados.`);
  if (!allPassed) process.exit(1);
}

runAll();
