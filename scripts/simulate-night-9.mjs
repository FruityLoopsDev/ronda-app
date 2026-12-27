#!/usr/bin/env node
/**
 * scripts/simulate-night-9.mjs
 * Simula una noche completa de speed dating RONDA con 9 asistentes (5 mujeres + 4 hombres)
 * contra Firebase Local Emulator Suite (Auth :9099, Firestore :8081).
 *
 * - Usa el motor real `mem-rr-v2/engine.ts` (buildNightPlan) para generar las rondas
 *   y los descansos (silla de barra) propios de un grupo impar (N = 9).
 * - Persiste los 9 usuarios, el venue, el evento finalizado (`rnd-sim-9-noche`),
 *   los votos en `events/rnd-sim-9-noche/likes/{from}_{to}`, el cruce de matches mutuos
 *   y el `postEventState` individual para probar el flujo "El Día Después" en /app.
 *
 * Uso: node scripts/simulate-night-9.mjs
 */

import { buildNightPlan } from '../src/mem-rr-v2/engine.ts';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'ronda-uno';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8081';

const AUTH_BASE = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;
const FS_BASE = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const EVENT_ID = 'rnd-sim-9-noche';
const VENUE_ID = 'venue-caronte-bog';
const VENUE_NAME = 'Caronte Cocktail Bar';
const DAY_DATE = 'Jueves 18 Dic · 20:00';
const PASSWORD = 'Ronda2026*';
const NOW_ISO = new Date().toISOString();

// Fecha de revelación: mañana 10:00 AM America/Bogota
const REVEAL_TIME_ISO = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return d.toISOString();
})();

// 9 asistentes: 5 mujeres (sideA) + 4 hombres (sideB) -> N impar prueba silla de barra
const ATTENDEES = [
  // Side A (5 mujeres)
  {
    uid: 'sim9-f1-valentina',
    side: 'A',
    name: 'Valentina Ríos',
    email: 'valentina.sim@ronda.uno',
    gender: 'F',
    orientation: 'M',
    age: 29,
    profession: 'Directora de Arte',
    zone: 'Zona G',
    favoriteCocktail: 'Negroni Sbagliato',
    interests: ['arte', 'vinos', 'jazz', 'arquitectura'],
    icebreaker: 'Fan de los bares escondidos y el cine indie europeo.',
  },
  {
    uid: 'sim9-f2-camila',
    side: 'A',
    name: 'Camila Pardo',
    email: 'camila.sim@ronda.uno',
    gender: 'F',
    orientation: 'M',
    age: 31,
    profession: 'Médica Dermatóloga',
    zone: 'Chicó Norte',
    favoriteCocktail: 'Gin Tonic de Albahaca',
    interests: ['viajes', 'senderismo', 'vinos', 'gastronomia'],
    icebreaker: 'Siempre tiene un itinerario secreto para escaparse el puente.',
  },
  {
    uid: 'sim9-f3-sofia',
    side: 'A',
    name: 'Sofía Mejía',
    email: 'sofia.sim@ronda.uno',
    gender: 'F',
    orientation: 'M',
    age: 27,
    profession: 'Product Designer',
    zone: 'Chapinero Alto',
    favoriteCocktail: 'Mezcal Sour',
    interests: ['diseño', 'cafe', 'jazz', 'tecnologia'],
    icebreaker: 'Colecciona vinilos y discute cuál es el mejor café filtrado de Bogotá.',
  },
  {
    uid: 'sim9-f4-mariana',
    side: 'A',
    name: 'Mariana Gómez',
    email: 'mariana.sim@ronda.uno',
    gender: 'F',
    orientation: 'M',
    age: 33,
    profession: 'Abogada Corporativa',
    zone: 'Quinta Camacho',
    favoriteCocktail: 'Old Fashioned',
    interests: ['literatura', 'vinos', 'gastronomia', 'arte'],
    icebreaker: 'No perdona un mal libro ni una copa servida muy caliente.',
  },
  {
    uid: 'sim9-f5-isabela',
    side: 'A',
    name: 'Isabela Torres',
    email: 'isabela.sim@ronda.uno',
    gender: 'F',
    orientation: 'M',
    age: 28,
    profession: 'Arquitecta',
    zone: 'La Macarena',
    favoriteCocktail: 'Aperol Spritz',
    interests: ['arquitectura', 'cafe', 'senderismo', 'arte'],
    icebreaker: 'Fotografía fachadas antiguas y descubre panaderías de barrio.',
  },
  // Side B (4 hombres)
  {
    uid: 'sim9-m1-santiago',
    side: 'B',
    name: 'Santiago Vélez',
    email: 'santiago.sim@ronda.uno',
    gender: 'M',
    orientation: 'F',
    age: 31,
    profession: 'Ingeniero de Software',
    zone: 'Chapinero Alto',
    favoriteCocktail: 'Espresso Martini',
    interests: ['tecnologia', 'jazz', 'cafe', 'viajes'],
    icebreaker: 'Construye apps de día y busca buena música en vivo de noche.',
  },
  {
    uid: 'sim9-m2-diego',
    side: 'B',
    name: 'Diego Castaño',
    email: 'diego.sim@ronda.uno',
    gender: 'M',
    orientation: 'F',
    age: 32,
    profession: 'Chef Ejecutivo',
    zone: 'Zona G',
    favoriteCocktail: 'Negroni',
    interests: ['gastronomia', 'vinos', 'arte', 'viajes'],
    icebreaker: 'Convierte cualquier domingo lluvioso en una cena de tres tiempos.',
  },
  {
    uid: 'sim9-m3-mateo',
    side: 'B',
    name: 'Mateo Londoño',
    email: 'mateo.sim@ronda.uno',
    gender: 'M',
    orientation: 'F',
    age: 30,
    profession: 'Economista',
    zone: 'Quinta Camacho',
    favoriteCocktail: 'Whisky Sour',
    interests: ['literatura', 'vinos', 'senderismo', 'cafe'],
    icebreaker: 'Corre en el Virrey a las 6 AM y disfruta debatir sobre historia.',
  },
  {
    uid: 'sim9-m4-andres',
    side: 'B',
    name: 'Andrés Salazar',
    email: 'andres.sim@ronda.uno',
    gender: 'M',
    orientation: 'F',
    age: 34,
    profession: 'Consultor Financiero',
    zone: 'Rosales',
    favoriteCocktail: 'Manhattan',
    interests: ['viajes', 'gastronomia', 'tecnologia', 'literatura'],
    icebreaker: 'Prefiere una conversación honesta a diez chats interminables.',
  },
];

// Votos dirigidos explícitos para probar todos los escenarios del Día Después:
// - Valentina (f1): 2 matches mutuos (Santiago m1, Diego m2) + 1 unidireccional hacia Mateo (m3)
// - Camila (f2): 1 match mutuo (Mateo m3)
// - Sofía (f3): 1 match mutuo (Santiago m1)
// - Mariana (f4): 1 match mutuo (Diego m2)
// - Isabela (f5): 0 matches mutuos (dio like a Andrés m4, pero Andrés no reciprocó)
// - Andrés (m4): 0 matches mutuos (dio like a Valentina f1 y Mariana f4, sin reciprocidad)
const MUTUAL_LIKE_DESIRED = new Set([
  'sim9-f1-valentina->sim9-m1-santiago',
  'sim9-m1-santiago->sim9-f1-valentina',

  'sim9-f1-valentina->sim9-m2-diego',
  'sim9-m2-diego->sim9-f1-valentina',

  'sim9-f1-valentina->sim9-m3-mateo', // unilateral

  'sim9-f2-camila->sim9-m3-mateo',
  'sim9-m3-mateo->sim9-f2-camila',

  'sim9-f3-sofia->sim9-m1-santiago',
  'sim9-m1-santiago->sim9-f3-sofia',

  'sim9-f4-mariana->sim9-m2-diego',
  'sim9-m2-diego->sim9-f4-mariana',

  'sim9-f5-isabela->sim9-m4-andres', // unilateral (Andrés NO vota por Isabela)
  'sim9-m4-andres->sim9-f1-valentina', // unilateral
  'sim9-m4-andres->sim9-f4-mariana', // unilateral
]);

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFsDoc(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFsValue(v);
  }
  return { fields };
}

async function assertEmulatorsOnline() {
  try {
    const authRes = await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts:lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ email: ['probe@ronda.uno'] }),
    });
    const fsRes = await fetch(`${FS_BASE}/venues`, {
      headers: { Authorization: 'Bearer owner' },
    });
    if (!authRes.ok || !fsRes.ok) {
      throw new Error(`Status Auth=${authRes.status}, Firestore=${fsRes.status}`);
    }
  } catch (err) {
    console.error('❌ Emuladores Firebase no disponibles en 127.0.0.1:9099 / 8081:', err.message);
    process.exit(1);
  }
}

async function upsertAuthUser({ localId, email, password, displayName }) {
  // Eliminar si existía para garantizar UID y contraseña limpios
  const lookupRes = await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts:lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ email: [email] }),
  });
  if (lookupRes.ok) {
    const data = await lookupRes.json();
    for (const u of data.users || []) {
      await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts:delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ localId: u.localId }),
      });
    }
  }

  const createRes = await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({
      localId,
      email,
      password,
      displayName,
      emailVerified: true,
    }),
  });
  if (!createRes.ok) {
    const body = await createRes.text();
    throw new Error(`Error creando Auth user ${email}: HTTP ${createRes.status} ${body}`);
  }
}

async function upsertFsDoc(path, obj) {
  const res = await fetch(`${FS_BASE}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify(toFsDoc(obj)),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Error escribiendo Firestore ${path}: HTTP ${res.status} ${body}`);
  }
}

function findMutualMatchesFromLikes(likesList) {
  const likeMap = new Map();
  for (const item of likesList) {
    if (item.like !== true || !item.to) continue;
    const from = (typeof item.id === 'string' ? item.id.split('_')[0] : null) || item.from;
    const to = item.to;
    if (!from || from === to) continue;
    likeMap.set(`${from}_${to}`, true);
  }
  const matches = [];
  likeMap.forEach((_, key) => {
    const [from, to] = key.split('_');
    if (likeMap.has(`${to}_${from}`) && from < to) {
      matches.push({ user1: from, user2: to });
    }
  });
  return matches;
}

async function main() {
  console.log('🔍 Verificando emuladores Firebase locales...');
  await assertEmulatorsOnline();
  console.log('✅ Emuladores ONLINE (Auth :9099, Firestore :8081).');

  // 1. Asegurar venue Caronte
  await upsertFsDoc(`venues/${VENUE_ID}`, {
    id: VENUE_ID,
    name: VENUE_NAME,
    zone: 'Zona G · Chapinero Alto',
    address: 'Calle 69A # 10-15, Bogotá D.C.',
    city: 'Bogotá',
    active: true,
    tablesCount: 12,
    capacity: 24,
    bar_package_price_cop: 22000,
    staffUids: ['uid-admin-caronte'],
  });

  // 2. Ejecutar motor real MEM-RR v2 para 9 asistentes (5F x 4M, 5 rondas)
  const sideA = ATTENDEES.filter((a) => a.side === 'A').map((a) => ({
    uid: a.uid,
    name: a.name,
    gender: a.gender,
    orientation: a.orientation,
    age: a.age,
    interests: a.interests,
    verified: true,
    blocked: [],
  }));
  const sideB = ATTENDEES.filter((a) => a.side === 'B').map((a) => ({
    uid: a.uid,
    name: a.name,
    gender: a.gender,
    orientation: a.orientation,
    age: a.age,
    interests: a.interests,
    verified: true,
    blocked: [],
  }));

  const emptyHistory = {
    get: () => null,
    count: () => 0,
    lastRoundAgo: () => Infinity,
    size: 0,
  };

  const plan = buildNightPlan({
    sideA,
    sideB,
    rounds: 5,
    history: emptyHistory,
    alreadyMet: new Set(),
    config: { delta: 0 },
  });

  console.log(`🎯 Motor MEM-RR v2: modo=${plan.mode} · ${plan.rounds.length} rondas generadas para 9 asistentes (5F x 4M).`);

  const byUid = Object.fromEntries(ATTENDEES.map((a) => [a.uid, a]));
  const roundsSummary = plan.rounds.map((r, idx) => {
    const activeTables = [];
    const restUids = new Set((r.resting || []).map((p) => (typeof p === 'string' ? p : p.uid)));
    for (const t of r.tables) {
      const aUid = t.a?.uid || t.p1?.uid || '';
      const bUid = t.b?.uid || t.p2?.uid || '';
      if (aUid && bUid) {
        activeTables.push({
          table: activeTables.length + 1,
          a: aUid,
          b: bUid,
          aName: byUid[aUid]?.name || '',
          bName: byUid[bUid]?.name || '',
        });
      } else if (aUid) {
        restUids.add(aUid);
      } else if (bUid) {
        restUids.add(bUid);
      }
    }
    return {
      round: idx + 1,
      tables: activeTables,
      resting: Array.from(restUids),
    };
  });

  // 3. Registrar votos reales por cada encuentro jugado + asegurar votos clave
  const likesToWrite = new Map();
  for (const r of plan.rounds) {
    for (const t of r.tables) {
      const aUid = t.a?.uid || t.p1?.uid;
      const bUid = t.b?.uid || t.p2?.uid;
      if (!aUid || !bUid) continue;
      const abLike = MUTUAL_LIKE_DESIRED.has(`${aUid}->${bUid}`);
      const baLike = MUTUAL_LIKE_DESIRED.has(`${bUid}->${aUid}`);
      likesToWrite.set(`${aUid}_${bUid}`, { from: aUid, to: bUid, like: abLike, createdAt: NOW_ISO });
      likesToWrite.set(`${bUid}_${aUid}`, { from: bUid, to: aUid, like: baLike, createdAt: NOW_ISO });
    }
  }
  // Garantizar que las parejas deseadas existan incluso si el motor no las cruzó en 5 rondas
  for (const key of MUTUAL_LIKE_DESIRED) {
    const [from, to] = key.split('->');
    likesToWrite.set(`${from}_${to}`, { from, to, like: true, createdAt: NOW_ISO });
  }

  for (const [likeId, payload] of likesToWrite.entries()) {
    await upsertFsDoc(`events/${EVENT_ID}/likes/${likeId}`, payload);
  }

  const likesList = Array.from(likesToWrite.entries()).map(([id, d]) => ({ id, ...d }));
  const mutualPairs = findMutualMatchesFromLikes(likesList);

  const matchesByUid = {};
  for (const a of ATTENDEES) matchesByUid[a.uid] = [];
  for (const pair of mutualPairs) {
    matchesByUid[pair.user1].push(pair.user2);
    matchesByUid[pair.user2].push(pair.user1);
  }

  // 4. Crear evento finalizado en Firestore
  const allUids = ATTENDEES.map((a) => a.uid);
  await upsertFsDoc(`events/${EVENT_ID}`, {
    id: EVENT_ID,
    title: 'RONDA Simulación · Noche de 9 (Zona G)',
    venueId: VENUE_ID,
    venueName: VENUE_NAME,
    zone: 'Zona G · Chapinero Alto',
    dayDate: DAY_DATE,
    dateLabel: DAY_DATE,
    status: 'finished',
    price: 55000,
    founderPrice: 45000,
    tablesCount: 5,
    capacity: 10,
    registeredCount: ATTENDEES.length,
    participants: allUids,
    currentRound: plan.rounds.length,
    roundHistory: roundsSummary,
    simulated: true,
    createdAt: NOW_ISO,
    postEventState: {
      eventId: EVENT_ID,
      venueName: VENUE_NAME,
      dayDate: DAY_DATE,
      revealTimeIso: REVEAL_TIME_ISO,
      isRevealed: false,
      isLetterBurned: false,
      chatExpiresAtIso: '',
      chatHistory: [],
      secondDateBooking: null,
      matches: [],
      activeMatches: [],
      resting: [],
    },
  });

  // 5. Crear/actualizar los 9 usuarios en Auth + Firestore con su postEventState individual
  const restingCountByUid = {};
  for (const a of ATTENDEES) restingCountByUid[a.uid] = 0;
  for (const r of roundsSummary) {
    for (const rUid of r.resting) {
      if (restingCountByUid[rUid] !== undefined) restingCountByUid[rUid]++;
    }
  }

  for (let i = 0; i < ATTENDEES.length; i++) {
    const a = ATTENDEES[i];
    await upsertAuthUser({
      localId: a.uid,
      email: a.email,
      password: PASSWORD,
      displayName: a.name,
    });

    const myMatchCards = matchesByUid[a.uid].map((mUid) => {
      const m = byUid[mUid];
      return {
        id: m.uid,
        uid: m.uid,
        name: m.name,
        age: m.age,
        profession: m.profession,
        zone: m.zone,
        icebreakerSummary: m.icebreaker,
      };
    });

    const myRestRounds = roundsSummary
      .filter((r) => r.resting.includes(a.uid))
      .map((r) => r.round);

    await upsertFsDoc(`users/${a.uid}`, {
      uid: a.uid,
      name: a.name,
      email: a.email,
      role: 'client',
      gender: a.gender === 'F' ? 'Mujer' : 'Hombre',
      orientation: a.orientation === 'M' ? 'Hombres' : 'Mujeres',
      age: a.age,
      profession: a.profession,
      zone: a.zone,
      favoriteCocktail: a.favoriteCocktail,
      preferredZones: [a.zone],
      interests: a.interests,
      isVerified: true,
      kycStatus: 'approved',
      trustTier: 2,
      activeEventId: EVENT_ID,
      activeReservation: {
        eventId: EVENT_ID,
        venueName: VENUE_NAME,
        dayDate: DAY_DATE,
        tableNumber: (i % 4) + 1,
        bookingCode: `SIM9-${String(i + 1).padStart(2, '0')}`,
        checkInStatus: 'checked_in',
        checkedInAt: NOW_ISO,
        status: 'confirmed',
        paymentStatus: 'verified',
      },
      reservationsHistory: [
        {
          eventId: EVENT_ID,
          venueName: VENUE_NAME,
          dayDate: DAY_DATE,
          tableNumber: (i % 4) + 1,
          bookingCode: `SIM9-${String(i + 1).padStart(2, '0')}`,
          checkInStatus: 'checked_in',
          checkedInAt: NOW_ISO,
          status: 'completed',
          paymentStatus: 'verified',
        },
      ],
      matches: matchesByUid[a.uid],
      stats: {
        roundsPlayed: plan.rounds.length - restingCountByUid[a.uid],
        venuesVisited: 1,
        matchesCount: matchesByUid[a.uid].length,
      },
      postEventState: {
        eventId: EVENT_ID,
        venueName: VENUE_NAME,
        dayDate: DAY_DATE,
        revealTimeIso: REVEAL_TIME_ISO,
        isRevealed: false,
        isLetterBurned: false,
        chatExpiresAtIso: '',
        chatHistory: [],
        secondDateBooking: null,
        matches: myMatchCards,
        resting: myRestRounds.map((rNum) => `Ronda ${rNum}`),
      },
      createdAt: NOW_ISO,
    });
  }

  // 6. Reporte compacto
  console.log('\n📋 === RESUMEN DE NOCHE SIMULADA (9 ASISTENTES) ===');
  console.log(`Evento: ${EVENT_ID} · ${VENUE_NAME} · Estado: finished`);
  console.log(`Rondas: ${plan.rounds.length} · Votos totales: ${likesList.length} · Matches mutuos: ${mutualPairs.length}`);
  console.log(`Contraseña para TODAS las cuentas de prueba: ${PASSWORD}\n`);

  console.log('Rondas generadas (con descanso en silla de barra):');
  for (const r of roundsSummary) {
    const pairs = r.tables.map((t) => `M${t.table}:${t.aName.split(' ')[0]}↔${t.bName.split(' ')[0]}`).join(' | ');
    const restNames = r.resting.map((uid) => byUid[uid]?.name.split(' ')[0] || uid).join(', ') || 'ninguno';
    console.log(`  R${r.round}: ${pairs}  || Descanso: ${restNames}`);
  }

  console.log('\nAsistentes y resultado Día Después:');
  for (const a of ATTENDEES) {
    const mNames = matchesByUid[a.uid].map((u) => byUid[u].name.split(' ')[0]).join(', ') || '0 matches';
    console.log(`  - ${a.email.padEnd(26)} | ${a.name.padEnd(18)} | Descansos: ${restingCountByUid[a.uid]} | Matches (${matchesByUid[a.uid].length}): ${mNames}`);
  }

  console.log('\n🚀 Abre http://127.0.0.1:5002/app?emulator=true e inicia sesión con cualquier cuenta.');
}

main().catch((err) => {
  console.error('❌ Error en simulación de noche:', err);
  process.exit(1);
});
