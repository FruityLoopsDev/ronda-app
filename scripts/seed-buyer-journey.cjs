#!/usr/bin/env node
/**
 * scripts/seed-buyer-journey.cjs
 * Seed idempotente para pruebas completas de RONDA en Firebase Emulator Suite.
 * Incluye:
 * - 1 usuario por cada panel (cliente, anfitrión/admin, sales, network, superadmin)
 * - 2 contrapartes de match reales (valeria.match@ronda.com y camila.match@ronda.com)
 * - Local Caronte Cocktail Bar + 3 eventos (próximo, en vivo y NOCHE COMPLETADA)
 * - Experiencia "El Día Después" (postEventState, likes mutuos, chats efímeros 48h con mensajes,
 *   cierre operativo de barra en night_closings)
 * - Bandeja de entrada en inbox_emails para RONDA Mail Studio
 *
 * Alineado con MASTER_REFERENCE.md y POLITICA_TRATAMIENTO_DATOS_LEY_1581.md (v2026-12-v2.4).
 * Requiere CommonJS -> extensión .cjs (package.json tiene "type": "module").
 */
'use strict';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'ronda-uno';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8081';

const AUTH_BASE = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;
const FS_BASE = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const NOW_MS = Date.now();
const NOW_ISO = new Date(NOW_MS).toISOString();
const YESTERDAY_DATE = new Date(NOW_MS - 24 * 60 * 60 * 1000);
const YESTERDAY_ISO = YESTERDAY_DATE.toISOString();
const YESTERDAY_LABEL = `${YESTERDAY_DATE.toLocaleDateString('es-CO', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})} · 20:00`;
const VOTE_CUTOFF_ISO = new Date(NOW_MS - 2 * 60 * 60 * 1000).toISOString();
const REVEAL_AT_ISO = new Date(NOW_MS - 60 * 60 * 1000).toISOString();
const CHAT_EXPIRES_48H_MS = NOW_MS + 48 * 60 * 60 * 1000;
const CHAT_EXPIRES_48H_ISO = new Date(CHAT_EXPIRES_48H_MS).toISOString();
const EXPIRES_72H_ISO = new Date(NOW_MS + 72 * 60 * 60 * 1000).toISOString();
const DEFAULT_PASSWORD = process.env.RONDA_EMULATOR_PASSWORD || 'Ronda2026*';

const VENUE_ID = 'venue-caronte-bog';
const VENUE_HUERTA_ID = 'venue-huerta-bog';
const EVENT_UPCOMING_ID = 'rnd-caronte-upcoming';
const EVENT_LIVE_ID = 'rnd-caronte-live';
const EVENT_FINISHED_ID = 'rnd-caronte-finished';
const EVENT_FINISHED_2_ID = 'rnd-huerta-finished-01';
const EVENT_FINISHED_3_ID = 'rnd-caronte-finished-02';

function daysAgoLabel(daysAgo) {
  const d = new Date(NOW_MS - daysAgo * 24 * 60 * 60 * 1000);
  return {
    date: d,
    iso: d.toISOString(),
    label: `${d.toLocaleDateString('es-CO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    })} · 20:00`,
  };
}

// Marcador para serializar Timestamps nativos de Firestore (requerido por rules is timestamp / orderBy)
function ts(iso) {
  return { __fsTimestamp: iso };
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'object' && typeof val.__fsTimestamp === 'string') {
    return { timestampValue: val.__fsTimestamp };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFsValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFsDoc(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    fields[k] = toFsValue(v);
  }
  return { fields };
}

function buildChatId(eventId, uid1, uid2) {
  const sorted = [uid1, uid2].sort().join('_');
  const safeEvent = String(eventId || 'ronda').replace(/[^a-zA-Z0-9_-]/g, '');
  return `chat_${safeEvent}_${sorted}`;
}

async function cleanAuthUsers(emails) {
  console.log('🧹 Limpiando usuarios Auth previos...');
  for (const email of emails) {
    try {
      const lookupRes = await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts:lookup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer owner',
        },
        body: JSON.stringify({ email: [email] }),
      });
      if (lookupRes.ok) {
        const data = await lookupRes.json();
        const users = data.users || [];
        for (const u of users) {
          if (u.localId) {
            await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts:delete`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer owner',
              },
              body: JSON.stringify({ localId: u.localId }),
            });
          }
        }
      }
    } catch (err) {
      console.warn(`  ⚠️ ${email}: ${err.message}`);
    }
  }
}

async function upsertAuthUser({ localId, email, password, displayName }) {
  const res = await fetch(`${AUTH_BASE}/projects/${PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({
      localId,
      email,
      password,
      displayName,
      emailVerified: true,
    }),
  });

  if (res.ok) return;

  const err = await res.json().catch(() => ({}));
  const errMsg = err?.error?.message || '';
  if (errMsg.includes('EMAIL_EXISTS')) return;
  if (errMsg.includes('INVALID_PASSWORD') || errMsg.includes('WEAK_PASSWORD')) {
    console.warn(`  ⚠ ${email}: advertencia de password (${errMsg})`);
    return;
  }
  throw new Error(`Error creando Auth user ${email}: HTTP ${res.status} ${JSON.stringify(err)}`);
}

async function upsertFirestoreDoc(collectionPath, docId, data) {
  const res = await fetch(`${FS_BASE}/${collectionPath}/${docId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify(toFsDoc(data)),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Error guardando ${collectionPath}/${docId}: HTTP ${res.status} - ${text}`);
  }
}

async function seed() {
  console.log('🌱 Sembrando entorno completo (incluye Noche Completada + El Día Después + Mail Studio)...');

  const clientUid = 'uid-client-unificado';
  const valeriaUid = 'uid-match-valeria';
  const camilaUid = 'uid-match-camila';
  const adminUid = 'uid-admin-caronte';
  const salesUid = 'uid-sales-crm';
  const networkUid = 'uid-network-b2b';
  const superAdminUid = 'ScoXkJ2f8GZQGsn6qAVFSQJOoYaE';

  const emailsToSeed = [
    'cliente@ronda.com',
    'valeria.match@ronda.com',
    'camila.match@ronda.com',
    'anfitrion@ronda.uno',
    'sales@ronda.uno',
    'network@ronda.uno',
    'cesar@ronda.uno',
  ];
  await cleanAuthUsers(emailsToSeed);

  const matchValeriaSummary = {
    uid: valeriaUid,
    id: valeriaUid,
    name: 'Valeria Montoya',
    age: '29',
    profession: 'Directora de Diseño',
    zone: 'Quinta Camacho',
    icebreakerSummary: 'Ambos eligieron Negroni Ahumado y coincidieron en su gusto por el cine independiente y el café de especialidad.',
  };

  const matchCamilaSummary = {
    uid: camilaUid,
    id: camilaUid,
    name: 'Camila Restrepo',
    age: '31',
    profession: 'Médica Pediatra',
    zone: 'Zona G',
    icebreakerSummary: 'Gran conversación en la Ronda 2 sobre viajes en bici por Boyacá y coctelería botánica.',
  };

  const matchMateoSummary = {
    uid: clientUid,
    id: clientUid,
    name: 'Mateo Valderrama',
    age: '32',
    profession: 'Arquitecto de Producto',
    zone: 'Zona G',
    icebreakerSummary: 'Coincidieron en Ronda 1 en Caronte y compartieron historias sobre diseño urbano y bares escondidos de Bogotá.',
  };

  const panelUsers = [
    {
      localId: clientUid,
      email: 'cliente@ronda.com',
      password: DEFAULT_PASSWORD,
      displayName: 'Mateo Valderrama',
      profile: {
        uid: clientUid,
        name: 'Mateo Valderrama',
        email: 'cliente@ronda.com',
        phone: '+573004445566',
        role: 'client',
        trustTier: 2,
        isVerified: true,
        kycStatus: 'approved',
        linkedinVerified: true,
        linkedinUrl: 'https://www.linkedin.com/in/mateo-valderrama-bog',
        profession: 'Arquitecto de Producto',
        age: 32,
        founderSerial: '014/100',
        hasTicket: true,
        paymentPending: false,
        preferredZone: 'Zona G',
        favoriteCocktail: 'Negroni Ahumado',
        gender: 'male',
        lookingFor: 'female',
        activeEventId: EVENT_FINISHED_ID,
        // Experiencia "El Día Después": sobre sellado con 2 matches mutuos listo para abrir
        postEventState: {
          eventId: EVENT_FINISHED_ID,
          venueName: 'Caronte Cocktail Bar',
          dayDate: YESTERDAY_LABEL,
          revealTimeIso: REVEAL_AT_ISO,
          isRevealed: false,
          isLetterBurned: false,
          chatExpiresAtIso: CHAT_EXPIRES_48H_ISO,
          secondDateBooking: null,
          matches: [matchValeriaSummary, matchCamilaSummary],
          resting: [],
        },
        legalConsents: {
          termsAcceptedAt: NOW_ISO,
          termsVersion: '2026-12-v2.4',
        },
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: valeriaUid,
      email: 'valeria.match@ronda.com',
      password: DEFAULT_PASSWORD,
      displayName: 'Valeria Montoya',
      profile: {
        uid: valeriaUid,
        name: 'Valeria Montoya',
        email: 'valeria.match@ronda.com',
        phone: '+573105556677',
        role: 'client',
        trustTier: 2,
        isVerified: true,
        kycStatus: 'approved',
        linkedinVerified: true,
        linkedinUrl: 'https://www.linkedin.com/in/valeria-montoya-ux',
        profession: 'Directora de Diseño',
        age: 29,
        founderSerial: '019/100',
        hasTicket: true,
        paymentPending: false,
        preferredZone: 'Quinta Camacho',
        favoriteCocktail: 'Negroni Ahumado',
        gender: 'female',
        lookingFor: 'male',
        activeEventId: EVENT_FINISHED_ID,
        // Estado "El Día Después" YA ABIERTO (chat activo 48h + 2ª cita agendada)
        postEventState: {
          eventId: EVENT_FINISHED_ID,
          venueName: 'Caronte Cocktail Bar',
          dayDate: YESTERDAY_LABEL,
          revealTimeIso: REVEAL_AT_ISO,
          isRevealed: true,
          isLetterBurned: true,
          chatExpiresAtIso: CHAT_EXPIRES_48H_ISO,
          secondDateBooking: {
            date: 'Sábado próximo',
            time: '19:30',
            venueName: 'Caronte Cocktail Bar',
          },
          matches: [matchMateoSummary],
          resting: [],
        },
        legalConsents: {
          termsAcceptedAt: NOW_ISO,
          termsVersion: '2026-12-v2.4',
        },
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: camilaUid,
      email: 'camila.match@ronda.com',
      password: DEFAULT_PASSWORD,
      displayName: 'Camila Restrepo',
      profile: {
        uid: camilaUid,
        name: 'Camila Restrepo',
        email: 'camila.match@ronda.com',
        phone: '+573158889900',
        role: 'client',
        trustTier: 2,
        isVerified: true,
        kycStatus: 'approved',
        linkedinVerified: true,
        linkedinUrl: 'https://www.linkedin.com/in/camila-restrepo-md',
        profession: 'Médica Pediatra',
        age: 31,
        hasTicket: true,
        paymentPending: false,
        preferredZone: 'Zona G',
        favoriteCocktail: 'Caronte Sour',
        gender: 'female',
        lookingFor: 'male',
        activeEventId: EVENT_FINISHED_ID,
        postEventState: {
          eventId: EVENT_FINISHED_ID,
          venueName: 'Caronte Cocktail Bar',
          dayDate: YESTERDAY_LABEL,
          revealTimeIso: REVEAL_AT_ISO,
          isRevealed: true,
          isLetterBurned: false,
          chatExpiresAtIso: CHAT_EXPIRES_48H_ISO,
          secondDateBooking: null,
          matches: [matchMateoSummary],
          resting: [],
        },
        legalConsents: {
          termsAcceptedAt: NOW_ISO,
          termsVersion: '2026-12-v2.4',
        },
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: adminUid,
      email: 'anfitrion@ronda.uno',
      password: DEFAULT_PASSWORD,
      displayName: 'Anfitrión Caronte',
      profile: {
        uid: adminUid,
        name: 'Anfitrión Caronte',
        email: 'anfitrion@ronda.uno',
        role: 'admin',
        trustTier: 3,
        isVerified: true,
        venueId: VENUE_ID,
        venueIds: [VENUE_ID],
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: salesUid,
      email: 'sales@ronda.uno',
      password: DEFAULT_PASSWORD,
      displayName: 'Scout Comercial Bogotá',
      profile: {
        uid: salesUid,
        name: 'Scout Comercial Bogotá',
        email: 'sales@ronda.uno',
        role: 'sales',
        trustTier: 3,
        isVerified: true,
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: networkUid,
      email: 'network@ronda.uno',
      password: DEFAULT_PASSWORD,
      displayName: 'Alianzas Gastrobares',
      profile: {
        uid: networkUid,
        name: 'Alianzas Gastrobares',
        email: 'network@ronda.uno',
        role: 'network',
        trustTier: 3,
        isVerified: true,
        createdAt: YESTERDAY_ISO,
      },
    },
    {
      localId: superAdminUid,
      email: 'cesar@ronda.uno',
      password: DEFAULT_PASSWORD,
      displayName: 'César Cruz',
      profile: {
        uid: superAdminUid,
        name: 'César Cruz',
        email: 'cesar@ronda.uno',
        role: 'superadmin',
        trustTier: 3,
        isVerified: true,
        createdAt: YESTERDAY_ISO,
      },
    },
  ];

  for (const u of panelUsers) {
    await upsertAuthUser(u);
    await upsertFirestoreDoc('users', u.localId, u.profile);
  }

  // 1. Locales aliados
  await upsertFirestoreDoc('venues', VENUE_ID, {
    id: VENUE_ID,
    name: 'Caronte Cocktail Bar',
    zone: 'Zona G · Chapinero Alto',
    address: 'Calle 69A # 10-15, Bogotá D.C.',
    city: 'Bogotá',
    active: true,
    status: 'active',
    publicPublished: true,
    tablesCount: 12,
    capacity: 24,
    bar_package_price_cop: 22000,
    staffUids: [adminUid, superAdminUid],
    cocktails: [
      { name: 'Negroni Ahumado', ingredients: 'Gin botánico, vermut rojo, campari, romero' },
      { name: 'Caronte Sour', ingredients: 'Pisco acholado, infusión cítrica, angostura' },
    ],
  });

  await upsertFirestoreDoc('venues', VENUE_HUERTA_ID, {
    id: VENUE_HUERTA_ID,
    name: 'Huerta Coctelería Artesanal',
    zone: 'Zona T / Retiro',
    address: 'Calle 85 # 12-55, Bogotá D.C.',
    city: 'Bogotá',
    active: true,
    status: 'active',
    publicPublished: true,
    tablesCount: 12,
    capacity: 24,
    bar_package_price_cop: 24000,
    staffUids: [adminUid, superAdminUid],
    cocktails: [
      { name: 'Botánico 85', ingredients: 'Ginebra artesanal, pepino, albahaca, tónica' },
      { name: 'Mezcal de la Huerta', ingredients: 'Mezcal joven, maracuyá, sal de gusano' },
    ],
  });

  // 2. Evento próximo
  await upsertFirestoreDoc('events', EVENT_UPCOMING_ID, {
    id: EVENT_UPCOMING_ID,
    name: 'RONDA Nocturna · Zona G',
    title: 'RONDA Nocturna · Zona G',
    venueId: VENUE_ID,
    venueName: 'Caronte Cocktail Bar',
    venueAddress: 'Calle 69A # 10-15, Bogotá D.C.',
    zone: 'Zona G · Chapinero Alto',
    dayDate: 'Próximo Jueves · 20:00',
    dateLabel: 'Jueves · 20:00',
    status: 'upcoming',
    price: 55000,
    priceFormatted: '$55.000 COP',
    founderPrice: 45000,
    tablesCount: 12,
    capacity: 24,
    registeredCount: 18,
    kycEnabledForRealUsers: false,
    createdAt: NOW_ISO,
  });

  // 3. Evento en vivo
  await upsertFirestoreDoc('events', EVENT_LIVE_ID, {
    id: EVENT_LIVE_ID,
    name: 'RONDA Inaugural · Club Fundador',
    title: 'RONDA Inaugural · Club Fundador',
    venueId: VENUE_ID,
    venueName: 'Caronte Cocktail Bar',
    venueAddress: 'Calle 69A # 10-15, Bogotá D.C.',
    zone: 'Zona G · Chapinero Alto',
    dayDate: 'Hoy · 20:00 (En Curso)',
    dateLabel: 'Hoy · 20:00 (En Curso)',
    status: 'live',
    currentRound: 2,
    price: 55000,
    priceFormatted: '$55.000 COP',
    tablesCount: 12,
    capacity: 24,
    registeredCount: 24,
    participants: [clientUid, valeriaUid, camilaUid],
    kycEnabledForRealUsers: false,
    createdAt: NOW_ISO,
  });

  // 4. BASE DE DATOS DE 3 EVENTOS CONCLUIDOS (Histórico para paneles + "El Día Después")
  const finished8d = daysAgoLabel(8);
  const finished15d = daysAgoLabel(15);

  const concludedEvents = [
    {
      id: EVENT_FINISHED_ID,
      name: 'RONDA Edición Anterior · Zona G',
      venueId: VENUE_ID,
      venueName: 'Caronte Cocktail Bar',
      venueAddress: 'Calle 69A # 10-15, Bogotá D.C.',
      zone: 'Zona G · Chapinero Alto',
      dayDate: YESTERDAY_LABEL,
      currentRound: 5,
      registeredCount: 20,
      attendeesCount: 20,
      noShowsCount: 2,
      barPackagePriceCop: 22000,
      grossTicketRevenueCop: 1100000,
      barSettlementCop: 440000,
      closingStatus: 'submitted',
      hostNotes: 'Noche fluida, 5 rondas completadas sin incidentes. Alta satisfacción con el Negroni Ahumado.',
      createdAt: YESTERDAY_ISO,
      finishedAt: new Date(NOW_MS - 18 * 60 * 60 * 1000).toISOString(),
      voteCutoffAt: VOTE_CUTOFF_ISO,
      revealTimeIso: REVEAL_AT_ISO,
      chatExpiresAtIso: CHAT_EXPIRES_48H_ISO,
      matches: [
        { pair: [clientUid, valeriaUid], status: 'matched' },
        { pair: [clientUid, camilaUid], status: 'matched' },
      ],
      likes: [
        { id: `${clientUid}_${valeriaUid}`, fromUid: clientUid, targetUid: valeriaUid, liked: true },
        { id: `${valeriaUid}_${clientUid}`, fromUid: valeriaUid, targetUid: clientUid, liked: true },
        { id: `${clientUid}_${camilaUid}`, fromUid: clientUid, targetUid: camilaUid, liked: true },
        { id: `${camilaUid}_${clientUid}`, fromUid: camilaUid, targetUid: clientUid, liked: true },
      ],
    },
    {
      id: EVENT_FINISHED_2_ID,
      name: 'RONDA Botánica · Zona T',
      venueId: VENUE_HUERTA_ID,
      venueName: 'Huerta Coctelería Artesanal',
      venueAddress: 'Calle 85 # 12-55, Bogotá D.C.',
      zone: 'Zona T / Retiro',
      dayDate: finished8d.label,
      currentRound: 6,
      registeredCount: 22,
      attendeesCount: 22,
      noShowsCount: 2,
      barPackagePriceCop: 24000,
      grossTicketRevenueCop: 1210000,
      barSettlementCop: 528000,
      closingStatus: 'approved',
      hostNotes: 'Excelente rotación en barra principal. 6 rondas completadas y 6 matches mutuos confirmados.',
      createdAt: finished8d.iso,
      finishedAt: new Date(finished8d.date.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      voteCutoffAt: new Date(finished8d.date.getTime() + 14 * 60 * 60 * 1000).toISOString(),
      revealTimeIso: new Date(finished8d.date.getTime() + 14 * 60 * 60 * 1000).toISOString(),
      chatExpiresAtIso: new Date(finished8d.date.getTime() + 62 * 60 * 60 * 1000).toISOString(),
      matches: [
        { pair: [clientUid, valeriaUid], status: 'matched' },
      ],
      likes: [
        { id: `${clientUid}_${valeriaUid}`, fromUid: clientUid, targetUid: valeriaUid, liked: true },
        { id: `${valeriaUid}_${clientUid}`, fromUid: valeriaUid, targetUid: clientUid, liked: true },
        { id: `${camilaUid}_${clientUid}`, fromUid: camilaUid, targetUid: clientUid, liked: false },
      ],
    },
    {
      id: EVENT_FINISHED_3_ID,
      name: 'RONDA Clásica · Full House Zona G',
      venueId: VENUE_ID,
      venueName: 'Caronte Cocktail Bar',
      venueAddress: 'Calle 69A # 10-15, Bogotá D.C.',
      zone: 'Zona G · Chapinero Alto',
      dayDate: finished15d.label,
      currentRound: 6,
      registeredCount: 24,
      attendeesCount: 24,
      noShowsCount: 0,
      barPackagePriceCop: 22000,
      grossTicketRevenueCop: 1320000,
      barSettlementCop: 528000,
      closingStatus: 'approved',
      hostNotes: 'Lleno total (24/24) sin no-shows. Mejor edición histórica en tasa de match (58%).',
      createdAt: finished15d.iso,
      finishedAt: new Date(finished15d.date.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      voteCutoffAt: new Date(finished15d.date.getTime() + 14 * 60 * 60 * 1000).toISOString(),
      revealTimeIso: new Date(finished15d.date.getTime() + 14 * 60 * 60 * 1000).toISOString(),
      chatExpiresAtIso: new Date(finished15d.date.getTime() + 62 * 60 * 60 * 1000).toISOString(),
      matches: [
        { pair: [clientUid, camilaUid], status: 'matched' },
      ],
      likes: [
        { id: `${clientUid}_${camilaUid}`, fromUid: clientUid, targetUid: camilaUid, liked: true },
        { id: `${camilaUid}_${clientUid}`, fromUid: camilaUid, targetUid: clientUid, liked: true },
      ],
    },
  ];

  for (const ev of concludedEvents) {
    await upsertFirestoreDoc('events', ev.id, {
      id: ev.id,
      name: ev.name,
      title: ev.name,
      venueId: ev.venueId,
      venueName: ev.venueName,
      venueAddress: ev.venueAddress,
      zone: ev.zone,
      dayDate: ev.dayDate,
      dateLabel: ev.dayDate,
      status: 'finished',
      currentRound: ev.currentRound,
      price: 55000,
      priceFormatted: '$55.000 COP',
      tablesCount: 12,
      capacity: 24,
      registeredCount: ev.registeredCount,
      participants: [clientUid, valeriaUid, camilaUid],
      voteCutoffAt: ts(ev.voteCutoffAt),
      postEventState: {
        eventId: ev.id,
        venueName: ev.venueName,
        dayDate: ev.dayDate,
        revealTimeIso: ev.revealTimeIso,
        isRevealed: true,
        isLetterBurned: false,
        chatExpiresAtIso: ev.chatExpiresAtIso,
        secondDateBooking: null,
        matches: ev.matches,
        resting: [],
        activeMatches: [],
      },
      kycEnabledForRealUsers: false,
      createdAt: ev.createdAt,
      finishedAt: ev.finishedAt,
    });

    // 5. Likes de cada evento concluido
    for (const like of ev.likes) {
      await upsertFirestoreDoc(`events/${ev.id}/likes`, like.id, {
        fromUid: like.fromUid,
        targetUid: like.targetUid,
        liked: like.liked,
        createdAt: ts(ev.finishedAt),
      });
    }

    // 6. Cierre operativo de barra (night_closings) de cada evento concluido
    const closingDocId = `${ev.venueId}_${ev.id}`;
    const includedDrinksCount = Number(ev.attendeesCount || 0);
    const barTotalCop = Number(ev.barSettlementCop || includedDrinksCount * Number(ev.barPackagePriceCop || 0));
    await upsertFirestoreDoc('night_closings', closingDocId, {
      id: closingDocId,
      closingId: closingDocId,
      venueId: ev.venueId,
      venueName: ev.venueName,
      eventId: ev.id,
      eventName: ev.name,
      status: ev.closingStatus,
      operatorUid: adminUid,
      closedByUid: adminUid,
      attendeesCount: includedDrinksCount,
      noShowsCount: Number(ev.noShowsCount || 0),
      includedDrinksCount,
      cocktailsServed: includedDrinksCount,
      extraDrinksCop: 0,
      foodCop: 0,
      barPackagePriceCop: Number(ev.barPackagePriceCop || 0),
      grossTicketRevenueCop: Number(ev.grossTicketRevenueCop || 0),
      barTotalCop,
      barSettlementCop: barTotalCop,
      rondaCommissionCop: 0,
      netVenueCop: barTotalCop,
      notes: ev.hostNotes,
      hostNotes: ev.hostNotes,
      closedAt: ev.finishedAt,
    });
  }

  // 6b. Canjes de beneficios en barra (histórico para paneles)
  await upsertFirestoreDoc('benefit_redemptions', 'red-seed-001', {
    id: 'red-seed-001',
    venueId: VENUE_ID,
    eventId: EVENT_FINISHED_ID,
    userId: clientUid,
    userName: 'Mateo Valderrama',
    benefitName: 'Cóctel de Bienvenida · Negroni Ahumado',
    redeemedAt: new Date(NOW_MS - 20 * 60 * 60 * 1000).toISOString(),
    redeemedByUid: adminUid,
  });
  await upsertFirestoreDoc('benefit_redemptions', 'red-seed-002', {
    id: 'red-seed-002',
    venueId: VENUE_HUERTA_ID,
    eventId: EVENT_FINISHED_2_ID,
    userId: valeriaUid,
    userName: 'Valeria Montoya',
    benefitName: 'Cóctel de Bienvenida · Botánico 85',
    redeemedAt: finished8d.iso,
    redeemedByUid: adminUid,
  });

  // 7. Chats efímeros post-evento (ventana abierta 48h con mensajes)
  const chatValeriaId = buildChatId(EVENT_FINISHED_ID, clientUid, valeriaUid);
  await upsertFirestoreDoc('chats', chatValeriaId, {
    id: chatValeriaId,
    eventId: EVENT_FINISHED_ID,
    participants: [clientUid, valeriaUid].sort(),
    createdAt: ts(REVEAL_AT_ISO),
    revealAt: ts(REVEAL_AT_ISO),
    chatExpiresAt: ts(CHAT_EXPIRES_48H_ISO),
    lastMessage: '¡Me encantó la charla de ayer! ¿Te parece repetir el sábado en Caronte?',
    updatedAt: NOW_MS - 12 * 60 * 1000,
  });
  await upsertFirestoreDoc(`chats/${chatValeriaId}/messages`, 'msg-seed-1', {
    senderId: valeriaUid,
    text: '¡Hola Mateo! Qué alegría ver que hicimos match después de la ronda de ayer.',
    createdAt: ts(new Date(NOW_MS - 25 * 60 * 1000).toISOString()),
    timestamp: NOW_MS - 25 * 60 * 1000,
  });
  await upsertFirestoreDoc(`chats/${chatValeriaId}/messages`, 'msg-seed-2', {
    senderId: clientUid,
    text: '¡Igualmente Valeria! Definitivamente el Negroni Ahumado fue un buen augurio.',
    createdAt: ts(new Date(NOW_MS - 18 * 60 * 1000).toISOString()),
    timestamp: NOW_MS - 18 * 60 * 1000,
  });
  await upsertFirestoreDoc(`chats/${chatValeriaId}/messages`, 'msg-seed-3', {
    senderId: valeriaUid,
    text: '¡Me encantó la charla de ayer! ¿Te parece repetir el sábado en Caronte?',
    createdAt: ts(new Date(NOW_MS - 12 * 60 * 1000).toISOString()),
    timestamp: NOW_MS - 12 * 60 * 1000,
  });

  const chatCamilaId = buildChatId(EVENT_FINISHED_ID, clientUid, camilaUid);
  await upsertFirestoreDoc('chats', chatCamilaId, {
    id: chatCamilaId,
    eventId: EVENT_FINISHED_ID,
    participants: [clientUid, camilaUid].sort(),
    createdAt: ts(REVEAL_AT_ISO),
    revealAt: ts(REVEAL_AT_ISO),
    chatExpiresAt: ts(CHAT_EXPIRES_48H_ISO),
    lastMessage: '¡Hola Mateo! Me reí muchísimo en nuestra mesa, avísame cuando vayas a rodar por Boyacá.',
    updatedAt: NOW_MS - 35 * 60 * 1000,
  });
  await upsertFirestoreDoc(`chats/${chatCamilaId}/messages`, 'msg-seed-1', {
    senderId: camilaUid,
    text: '¡Hola Mateo! Me reí muchísimo en nuestra mesa, avísame cuando vayas a rodar por Boyacá.',
    createdAt: ts(new Date(NOW_MS - 35 * 60 * 1000).toISOString()),
    timestamp: NOW_MS - 35 * 60 * 1000,
  });

  // 8. Bandeja de entrada para RONDA Mail Studio (inbox_emails)
  const inboxSeeds = [
    {
      id: 'mail-seed-day-after',
      from: 'valeria.montoya@ejemplo.co',
      fromName: 'Valeria Montoya',
      to: 'hola@ronda.uno',
      subject: 'Gracias por la noche de ayer en Caronte',
      textBody: 'Hola equipo RONDA,\n\nLa edición de anoche estuvo increíble. Me encantó el ambiente, el ritmo de las rondas y la sorpresa de El Día Después. ¡Ya agendé segunda cita!\n\nSaludos,\nValeria',
      read: false,
      source: 'cloudflare-email-routing',
      receivedAt: ts(new Date(NOW_MS - 20 * 60 * 1000).toISOString()),
    },
    {
      id: 'mail-seed-waitlist',
      from: 'andres.salgado@ejemplo.co',
      fromName: 'Andrés Salgado',
      to: 'hola@ronda.uno',
      subject: 'Consulta sobre cupos próximos en Zona G',
      textBody: 'Hola,\n\nMe inscribí en la waitlist esta semana. ¿Cuándo abren la próxima fecha en Chapinero Alto?\n\nGracias,\nAndrés',
      read: false,
      source: 'cloudflare-email-routing',
      receivedAt: ts(new Date(NOW_MS - 3 * 60 * 60 * 1000).toISOString()),
    },
    {
      id: 'mail-seed-partner',
      from: 'gerencia@huertacocteleria.co',
      fromName: 'Huerta Coctelería Artesanal',
      to: 'alianzas@ronda.uno',
      subject: 'Interés en ser bar aliado RONDA los miércoles',
      textBody: 'Buen día,\n\nTenemos disponibilidad en nuestra barra principal los miércoles por la noche en Zona T y nos gustaría recibir la propuesta comercial para bares aliados.\n\nAtentamente,\nGerencia Comercial',
      read: true,
      source: 'cloudflare-email-routing',
      receivedAt: ts(new Date(NOW_MS - 19 * 60 * 60 * 1000).toISOString()),
    },
  ];
  for (const mail of inboxSeeds) {
    const { id, ...data } = mail;
    await upsertFirestoreDoc('inbox_emails', id, {
      ...data,
      snippet: data.textBody.slice(0, 160),
      htmlBody: '',
    });
  }

  // 9. Leads, waitlist e invest_token
  await upsertFirestoreDoc('leads', 'lead-huerta-bog', {
    name: 'Huerta Coctelería Artesanal',
    zone: 'Zona T / Retiro',
    contactName: 'Gerencia Comercial',
    phone: '+573017854934',
    status: 'contacted',
    sales_uid: salesUid,
    consentAcceptedAt: NOW_ISO,
    consentVersion: '2026-12-v2.4',
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('waitlist', 'wl-demo-001', {
    name: 'Andrés Salgado',
    email: 'andres.demo@ejemplo.co',
    whatsapp: '+573109998877',
    linkedin: 'https://www.linkedin.com/in/andres-salgado-bog',
    interestZone: 'Zona G',
    source: 'seed-emulator',
    status: 'waitlist_pending',
    consentAcceptedAt: NOW_ISO,
    consentVersion: '2026-12-v2.4',
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('invest_tokens', 'rnd-a1-ces', {
    token: 'rnd-a1-ces',
    guestName: 'César (Fundador)',
    tier: 'A1',
    active: true,
    expiresAt: EXPIRES_72H_ISO,
  });

  console.log('✅ Seed completo finalizado.');
  console.log('   • Eventos concluidos (3): rnd-caronte-finished (ayer · submitted), rnd-huerta-finished-01 (-8d · approved), rnd-caronte-finished-02 (-15d · approved)');
  console.log('   • Locales aliados (2): venue-caronte-bog, venue-huerta-bog');
  console.log('   • El Día Después (sobre sellado): cliente@ronda.com (2 matches mutuos)');
  console.log('   • El Día Después (chat abierto 48h): valeria.match@ronda.com');
  console.log('   • Bandeja Mail Studio: 3 correos en inbox_emails');
  console.log(`   • Contraseña común: ${DEFAULT_PASSWORD}`);
}

seed().catch((err) => {
  console.error('❌ Error ejecutando seed-buyer-journey:', err);
  process.exit(1);
});
