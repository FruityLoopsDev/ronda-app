#!/usr/bin/env node
'use strict';

/**
 * seed-emulator-users.cjs
 * Siembra todo el buyer journey en el Firebase Local Emulator Suite
 * (Auth puerto 9099 + Firestore puerto 8081):
 * - 4 usuarios (superadmin, admin/anfitrión, sales, client)
 * - 1 único local activo (visible en admin y superadmin)
 * - 1 único evento activo vinculado al local y al cliente
 *
 * Uso:
 *   npm run emulator:seed
 */

const PROJECT = 'ronda-uno';
const AUTH_URL = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const DOCS_BASE = `http://127.0.0.1:8081/v1/projects/${PROJECT}/databases/(default)/documents`;
const HEADERS = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer owner',
};

const DEFAULT_PASSWORD = process.env.RONDA_EMULATOR_PASSWORD || 'Ronda2026*';
const VENUE_ID = 'emu-venue-caronte';
const EVENT_ID = 'emu-evt-ronda-noche';

const TEST_USERS = [
  { email: 'superadmin@ronda.uno', password: DEFAULT_PASSWORD, name: 'SuperAdmin Local', role: 'superadmin' },
  { email: 'admin@ronda.uno', password: DEFAULT_PASSWORD, name: 'Anfitrión Bar Local', role: 'admin' },
  { email: 'sales@ronda.uno', password: DEFAULT_PASSWORD, name: 'Ventas CRM Local', role: 'sales' },
  { email: 'client@ronda.uno', password: DEFAULT_PASSWORD, name: 'Cliente Prueba', role: 'client' },
];

function nextThursdayLabel() {
  const d = new Date(Date.now() + 3 * 86_400_000);
  const formatted = d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return {
    dayDate: `${formatted}, 08:00 p. m.`,
    scheduledAt: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 0, 0).toISOString(),
  };
}

async function ensureAuthUser(u) {
  const createRes = await fetch(`${AUTH_URL}/accounts`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({
      email: u.email,
      password: u.password,
      displayName: u.name,
      emailVerified: true,
    }),
  });

  if (createRes.ok) {
    const data = await createRes.json();
    return data.localId;
  }

  const lookupRes = await fetch(`${AUTH_URL}/accounts:lookup`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ email: [u.email] }),
  });

  if (!lookupRes.ok) {
    throw new Error(`Auth error para ${u.email}: ${await lookupRes.text()}`);
  }
  const lookupData = await lookupRes.json();
  const uid = lookupData?.users?.[0]?.localId;
  if (!uid) throw new Error(`No se pudo obtener UID para ${u.email}`);
  return uid;
}

async function upsertDoc(collection, id, fields) {
  const res = await fetch(`${DOCS_BASE}/${collection}/${id}`, {
    method: 'PATCH',
    headers: HEADERS,
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`Firestore error en ${collection}/${id}: ${await res.text()}`);
  }
}

async function deleteDocIfExists(collection, id) {
  await fetch(`${DOCS_BASE}/${collection}/${id}`, { method: 'DELETE', headers: HEADERS }).catch(() => {});
}

async function main() {
  console.log('🌱 Sembrando buyer journey completo en Firebase Emulator...');
  const uids = {};
  for (const u of TEST_USERS) {
    uids[u.role] = await ensureAuthUser(u);
  }

  const { dayDate, scheduledAt } = nextThursdayLabel();

  // Limpiar eventos legacy de seed anterior para garantizar 1 solo evento
  for (const oldId of ['emu-evt-zona-g', 'emu-evt-chapinero', 'emu-evt-quinta']) {
    await deleteDocIfExists('events', oldId);
  }

  // 1. Único local activo (visible en admin y superadmin)
  await upsertDoc('venues', VENUE_ID, {
    id: { stringValue: VENUE_ID },
    name: { stringValue: 'CARONTE Cocktail Bar' },
    address: { stringValue: 'Calle 69A # 4-15, Zona G' },
    zone: { stringValue: 'Zona G' },
    lat: { doubleValue: 4.6532 },
    lng: { doubleValue: -74.0558 },
    status: { stringValue: 'active' },
    tablesCount: { integerValue: '12' },
    capacity: { integerValue: '24' },
    bar_package_price_cop: { integerValue: '25000' },
    ownerUid: { stringValue: uids.admin },
    staffUids: { arrayValue: { values: [{ stringValue: uids.admin }, { stringValue: uids.superadmin }] } },
    description: { stringValue: 'Bar de coctelería de autor para noches RONDA.' },
    publicPublished: { booleanValue: true },
    cocktails: {
      arrayValue: {
        values: [
          { mapValue: { fields: { name: { stringValue: 'Penicillin Ahumado' }, ingredients: { stringValue: 'Whisky escocés, jengibre, miel, limón' } } } },
          { mapValue: { fields: { name: { stringValue: 'Caronte Sour' }, ingredients: { stringValue: 'Pisco acholado, infusión botánica, angostura' } } } },
        ],
      },
    },
  });

  // 2. Único evento activo vinculado al local
  await upsertDoc('events', EVENT_ID, {
    id: { stringValue: EVENT_ID },
    name: { stringValue: 'RONDA · Noche Zona G' },
    venueId: { stringValue: VENUE_ID },
    venueName: { stringValue: 'CARONTE Cocktail Bar' },
    venueAddress: { stringValue: 'Calle 69A # 4-15, Zona G' },
    zone: { stringValue: 'Zona G' },
    dayDate: { stringValue: dayDate },
    scheduledAt: { stringValue: scheduledAt },
    status: { stringValue: 'waiting' },
    price: { integerValue: '55000' },
    priceFormatted: { stringValue: '$55.000 COP' },
    capacity: { integerValue: '24' },
    tables: { integerValue: '12' },
    tablesCount: { integerValue: '12' },
    currentRound: { integerValue: '0' },
    participants: { arrayValue: { values: [{ stringValue: uids.client }] } },
    verificationPolicy: {
      mapValue: {
        fields: {
          requirement: { stringValue: 'at_door' },
          allowedMethods: { arrayValue: { values: [{ stringValue: 'in_person_id' }, { stringValue: 'host_validation' }] } },
        },
      },
    },
    menu: {
      mapValue: {
        fields: {
          priceCop: { integerValue: '25000' },
          cocktails: {
            arrayValue: {
              values: [
                { mapValue: { fields: { name: { stringValue: 'Penicillin Ahumado' }, ingredients: { stringValue: 'Whisky escocés, jengibre, miel, limón' } } } },
                { mapValue: { fields: { name: { stringValue: 'Caronte Sour' }, ingredients: { stringValue: 'Pisco acholado, infusión botánica, angostura' } } } },
              ],
            },
          },
        },
      },
    },
  });

  // 3. Perfiles de usuarios y buyer journey completo del cliente
  for (const u of TEST_USERS) {
    const uid = uids[u.role];
    const baseFields = {
      uid: { stringValue: uid },
      email: { stringValue: u.email },
      name: { stringValue: u.name },
      role: { stringValue: u.role },
      isVerified: { booleanValue: true },
      kycStatus: { stringValue: 'approved' },
      trustTier: { integerValue: '2' },
    };

    if (u.role === 'admin') {
      baseFields.venueId = { stringValue: VENUE_ID };
      baseFields.venueIds = { arrayValue: { values: [{ stringValue: VENUE_ID }] } };
    }

    if (u.role === 'client') {
      baseFields.hasTicket = { booleanValue: true };
      baseFields.paymentPending = { booleanValue: false };
      baseFields.paymentMethod = { stringValue: 'nequi' };
      baseFields.activeEventId = { stringValue: EVENT_ID };
      baseFields.activeReservation = {
        mapValue: {
          fields: {
            eventId: { stringValue: EVENT_ID },
            venueName: { stringValue: 'CARONTE Cocktail Bar' },
            venueAddress: { stringValue: 'Calle 69A # 4-15, Zona G' },
            mapsUrl: { stringValue: 'https://maps.google.com/?q=4.6532,-74.0558' },
            dayDate: { stringValue: dayDate },
            tableNumber: { stringValue: 'Mesa 1' },
            cocktailName: { stringValue: 'Penicillin Ahumado' },
            bookingCode: { stringValue: 'RND-EMU1' },
            priceFormatted: { stringValue: '$55.000 COP' },
            status: { stringValue: 'confirmed' },
          },
        },
      };
    }

    await upsertDoc('users', uid, baseFields);
    console.log(`  ✅ ${u.role.padEnd(10)} | ${u.email} (uid: ${uid})`);
  }

  console.log(`  ✅ local      | ${VENUE_ID} (CARONTE Cocktail Bar · activo)`);
  console.log(`  ✅ evento     | ${EVENT_ID} (${dayDate})`);
  console.log(`\n🔑 Contraseña común: ${DEFAULT_PASSWORD}`);
}

main().catch((err) => {
  console.error('❌ Error en seed:', err.message);
  process.exit(1);
});
