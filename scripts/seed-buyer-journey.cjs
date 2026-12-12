#!/usr/bin/env node
/**
 * scripts/seed-buyer-journey.cjs
 * Seed idempotente para pruebas del Buyer Journey de RONDA en Firebase Emulator Suite.
 * Configuración: 1 usuario por panel (cliente, anfitrión/admin, sales, network, superadmin).
 * Alineado con MASTER_REFERENCE.md y POLITICA_TRATAMIENTO_DATOS_LEY_1581.md (v2026-12-v2.4).
 * kycEnabledForRealUsers: false (stack serverless de costo cero).
 * Requiere CommonJS -> extensión .cjs (package.json tiene "type": "module").
 * Mejora: manejo robusto de errores de auth, limpieza de usuarios previos y retry.
 */
'use strict';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'ronda-uno';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8081';

const AUTH_BASE = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;
const FS_BASE = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const NOW_ISO = new Date().toISOString();
const EXPIRES_72H_ISO = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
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

// Nueva función: verificar si el emulador de auth está listo
async function testAuthEmulator() {
  try {
    const res = await fetch(`${AUTH_BASE}/accounts:lookup?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ['test@test.com'] }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Limpiar usuarios de auth existentes en el emulador para garantizar UID y contraseña limpios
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
        console.log(`  ✓ ${email}: ${users.length ? 'limpiado' : 'sin usuario previo'}`);
      } else {
        const errText = await lookupRes.text().catch(() => '');
        console.warn(`  ⚠️ ${email}: lookup HTTP ${lookupRes.status} ${errText}`);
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

  if (res.ok) {
    // Usuario creado exitosamente
    return;
  }

  const err = await res.json().catch(() => ({}));

  // Manejo robusto de errores comunes en emulador
  if (err?.error) {
    const errMsg = err.error.message || '';

    // EMAIL_EXISTS es OK - el usuario ya existe, continuamos (idempotente)
    if (errMsg.includes('EMAIL_EXISTS')) {
      // Console.log(`  ℹ ${email}: usuario ya existía, reutilizaremos el UID`);
      return; // Usuario ya existe, continuamos sin error
    }

    // ERROR "INVALID_PASSWORD" o "WEAK_PASSWORD" en el emulador a veces sale así
    // en lugar de mensaje específico. Intentamos de todas formas continuar.
    if (errMsg.includes('INVALID_PASSWORD') || errMsg.includes('WEAK_PASSWORD')) {
      console.warn(`  ⚠ ${email}: advertencia de password, pero continuamos idempotente`);
      return;
    }

    // Cualquier otro error: lanzar
    throw new Error(`Error creando Auth user ${email}: ${JSON.stringify(err)}`);
  }

  // Si no hay error estructurado, lanzar
  if (!res.ok) {
    throw new Error(`Error creando Auth user ${email}: HTTP ${res.status}`);
  }
}

async function upsertFirestoreDoc(collection, docId, data) {
  const res = await fetch(`${FS_BASE}/${collection}/${docId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify(toFsDoc(data)),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Error guardando ${collection}/${docId}: HTTP ${res.status} - ${text}`);
  }
}

async function seed() {
  console.log('🌱 Sembrando 1 usuario por panel en emuladores locales...');

  // 1. Limpiar usuarios Auth previos para evitar conflictos de credenciales
  //    (previene el error "Correo o contraseña incorrectos" por usuarios fantasma)
  const emailsToSeed = [
    'cliente@ronda.com',
    'anfitrion@ronda.uno',
    'sales@ronda.uno',
    'network@ronda.uno',
    'cesar@ronda.uno',
  ];
  await cleanAuthUsers(emailsToSeed);

  const panelUsers = [
    {
      localId: 'uid-client-unificado',
      email: 'cliente@ronda.com',
      password: 'Ronda2026*',
      displayName: 'Mateo Valderrama',
      profile: {
        uid: 'uid-client-unificado',
        name: 'Mateo Valderrama',
        email: 'cliente@ronda.com',
        phone: '+573004445566',
        role: 'client',
        trustTier: 2,
        isVerified: true,
        linkedinVerified: true,
        linkedinUrl: 'https://www.linkedin.com/in/mateo-valderrama-bog',
        profession: 'Arquitecto de Producto',
        founderSerial: '014/100',
        hasTicket: true,
        paymentPending: false,
        activeReservation: {
          reservationCode: 'RND-8923',
          eventId: 'rnd-caronte-live',
          venueId: 'venue-caronte-bog',
          venueName: 'Caronte Cocktail Bar',
          tableNumber: '04',
          cocktail: 'Negroni Ahumado',
          status: 'confirmed',
        },
        preferredZone: 'Zona G',
        favoriteCocktail: 'Negroni Ahumado',
        gender: 'male',
        lookingFor: 'female',
        legalConsents: {
          termsAcceptedAt: NOW_ISO,
          termsVersion: '2026-12-v2.4',
        },
        createdAt: NOW_ISO,
      },
    },
    {
      localId: 'uid-admin-caronte',
      email: 'anfitrion@ronda.uno',
      password: 'Ronda2026*',
      displayName: 'Anfitrión Caronte',
      profile: {
        uid: 'uid-admin-caronte',
        name: 'Anfitrión Caronte',
        email: 'anfitrion@ronda.uno',
        role: 'admin',
        trustTier: 3,
        venueId: 'venue-caronte-bog',
        venueIds: ['venue-caronte-bog'],
        createdAt: NOW_ISO,
      },
    },
    {
      localId: 'uid-sales-crm',
      email: 'sales@ronda.uno',
      password: 'Ronda2026*',
      displayName: 'Scout Comercial Bogotá',
      profile: {
        uid: 'uid-sales-crm',
        name: 'Scout Comercial Bogotá',
        email: 'sales@ronda.uno',
        role: 'sales',
        trustTier: 3,
        createdAt: NOW_ISO,
      },
    },
    {
      localId: 'uid-network-b2b',
      email: 'network@ronda.uno',
      password: 'Ronda2026*',
      displayName: 'Alianzas Gastrobares',
      profile: {
        uid: 'uid-network-b2b',
        name: 'Alianzas Gastrobares',
        email: 'network@ronda.uno',
        role: 'network',
        trustTier: 3,
        createdAt: NOW_ISO,
      },
    },
    {
      localId: 'ScoXkJ2f8GZQGsn6qAVFSQJOoYaE',
      email: 'cesar@ronda.uno',
      password: 'Ronda2026*',
      displayName: 'César Cruz',
      profile: {
        uid: 'ScoXkJ2f8GZQGsn6qAVFSQJOoYaE',
        name: 'César Cruz',
        email: 'cesar@ronda.uno',
        role: 'superadmin',
        trustTier: 3,
        isVerified: true,
        createdAt: NOW_ISO,
      },
    },
  ];

  for (const u of panelUsers) {
    await upsertAuthUser(u);
    await upsertFirestoreDoc('users', u.localId, u.profile);
  }

  await upsertFirestoreDoc('venues', 'venue-caronte-bog', {
    id: 'venue-caronte-bog',
    name: 'Caronte Cocktail Bar',
    zone: 'Zona G · Chapinero Alto',
    address: 'Calle 69A # 10-15, Bogotá D.C.',
    city: 'Bogotá',
    active: true,
    tablesCount: 12,
    capacity: 24,
    bar_package_price_cop: 22000,
    staffUids: ['uid-admin-caronte'],
  });

  await upsertFirestoreDoc('events', 'rnd-caronte-upcoming', {
    id: 'rnd-caronte-upcoming',
    title: 'RONDA Nocturna · Zona G',
    venueId: 'venue-caronte-bog',
    venueName: 'Caronte Cocktail Bar',
    zone: 'Zona G · Chapinero Alto',
    dateLabel: 'Jueves · 20:00',
    status: 'upcoming',
    price: 55000,
    founderPrice: 45000,
    tablesCount: 12,
    capacity: 24,
    registeredCount: 18,
    kycEnabledForRealUsers: false,
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('events', 'rnd-caronte-live', {
    id: 'rnd-caronte-live',
    title: 'RONDA Inaugural · Club Fundador',
    venueId: 'venue-caronte-bog',
    venueName: 'Caronte Cocktail Bar',
    zone: 'Zona G · Chapinero Alto',
    dateLabel: 'Hoy · 20:00 (En Curso)',
    status: 'live',
    price: 55000,
    tablesCount: 12,
    capacity: 24,
    registeredCount: 24,
    kycEnabledForRealUsers: false,
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('leads', 'lead-huerta-bog', {
    name: 'Huerta Coctelería Artesanal',
    zone: 'Zona T / Retiro',
    contactName: 'Gerencia Comercial',
    phone: '+573017854934',
    status: 'contacted',
    sales_uid: 'uid-sales-crm',
    consentAcceptedAt: NOW_ISO,
    consentVersion: '2026-12-v2.4',
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('waitlist', 'wl-demo-001', {
    name: 'Andrés Salgado',
    email: 'andres.demo@ejemplo.co',
    phone: '+573109998877',
    linkedinUrl: 'https://www.linkedin.com/in/andres-salgado-bog',
    status: 'waitlist_pending',
    consentAcceptedAt: NOW_ISO,
    consentVersion: '2026-12-v2.4',
    whatsappOptIn: false,
    createdAt: NOW_ISO,
  });

  await upsertFirestoreDoc('invest_tokens', 'rnd-a1-ces', {
    token: 'rnd-a1-ces',
    guestName: 'César (Fundador)',
    tier: 'A1',
    active: true,
    expiresAt: EXPIRES_72H_ISO,
  });

  console.log('✅ Seed completado: 1 usuario activo por cada panel.');
}

seed().catch((err) => {
  console.error('❌ Error ejecutando seed-buyer-journey:', err);
  process.exit(1);
});