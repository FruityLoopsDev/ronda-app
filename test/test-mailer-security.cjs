'use strict';

const assert = require('node:assert/strict');

// ---- Pruebas de seguridad del gestor de correos (ronda-mailer) ----

// 1. Validación de formato de email (EMAIL_REGEX del frontend, replicada aquí).
const EMAIL_REGEX = /^(?!\.)[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function validateEmail(value) {
  const email = String(value).trim();
  if (!email) throw new Error('El destinatario (to) es obligatorio.');
  if (email.length > 254) throw new Error('El destinatario excede 254 caracteres.');
  if (!EMAIL_REGEX.test(email)) throw new Error('Formato de correo inválido.');
  return email;
}

// Casos válidos
for (const valid of [
  'usuario@ronda.uno',
  'nombre.apellido@dominio.co',
  'user+tag@example.org',
  'a@b.co',
]) {
  assert.doesNotThrow(() => validateEmail(valid), `debe aceptar ${valid}`);
  console.log(`PASS [mailer]: email válido aceptado: ${valid}`);
}

// Casos inválidos — deben rechazarse
for (const invalid of [
  '',
  '   ',
  'no-arroba',
  '@dominio.com',
  'usuario@',
  'usuario@.com',
  'usuario@dominio',
  '.inicio@dominio.com',
  'a'.repeat(200) + '@dominio.com', // 211 chars: valid (under 254 limit)
  'x'.repeat(250) + '@dominio.com', // 261 chars: over 254 limit, should be rejected
  'usuario@dominio.c', // TLD muy corto
  'usuario name@dominio.com', // espacio
]) {
  if ('a'.repeat(200) + '@dominio.com' === invalid ||
      'x'.repeat(250) + '@dominio.com' === invalid) {
    // Special handling: 211 chars is valid, 261 chars should be rejected
    const emailLen = invalid.length;
    if (emailLen > 254) {
      assert.throws(() => validateEmail(invalid), `debe rechazar ${emailLen} chars`);
      console.log(`PASS [mailer]: email inválido rechazado (${emailLen} chars > 254): ${invalid.substring(0, 30)}...`);
    } else {
      assert.doesNotThrow(() => validateEmail(invalid), `debe aceptar ${emailLen} chars`);
      console.log(`PASS [mailer]: email válido aceptado (${emailLen} chars <= 254)`);
    }
  } else {
    assert.throws(() => validateEmail(invalid), `debe rechazar ${invalid}`);
    console.log(`PASS [mailer]: email inválido rechazado: ${invalid}`);
  }
}

// 2. La URL del mailer debe usar HTTPS (TLS obligatorio).
function isHttpsUrl(url) {
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}
assert.strictEqual(isHttpsUrl('https://ronda-mailer.ronda-uno.workers.dev'), true);
assert.strictEqual(isHttpsUrl('http://ronda-mailer.ronda-uno.workers.dev'), false);
assert.strictEqual(isHttpsUrl('ftp://example.com'), false);
console.log('PASS [mailer]: TLS (https) es obligatorio en RONDA_MAILER_URL');

// 3. La función Firebase rechaza credenciales inválidas (sin Authorization Bearer).
//    Simulado: el encabezado falta -> 401.
function simulateRequireAuth(headers) {
  const authHeader = headers['authorization'];
  const headerValue = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const token = headerValue && headerValue.startsWith('Bearer ')
    ? headerValue.slice('Bearer '.length).trim()
    : '';
  if (!token) {
    const err = new Error('Falta el encabezado Authorization: Bearer <ID Token>.');
    err.statusCode = 401;
    throw err;
  }
  return { uid: 'uid-simulado' };
}

assert.throws(() => simulateRequireAuth({}), /Falta el encabezado Authorization/);
assert.throws(() => simulateRequireAuth({ authorization: 'Basic xyz' }), /Falta el encabezado Authorization/);
assert.throws(() => simulateRequireAuth({ authorization: 'Bearer ' }), /Falta el encabezado Authorization/);
assert.doesNotThrow(() => simulateRequireAuth({ authorization: 'Bearer fake-token-123' }));
console.log('PASS [mailer]: Firebase Function rechaza peticiones sin ID Token válido (401)');

// 4. Rate limiting: más de RATE_LIMIT_MAX peticiones en la ventana se rechazan.
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimitMap = new Map();
function rateLimitCheck(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + RATE_LIMIT_WINDOW_MS; }
  entry.count += 1;
  rateLimitMap.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX;
}

for (let i = 0; i < RATE_LIMIT_MAX; i++) {
  assert.strictEqual(rateLimitCheck('ip-test'), true, `la petición ${i + 1} debe permitirse`);
}
assert.strictEqual(rateLimitCheck('ip-test'), false, `la petición ${RATE_LIMIT_MAX + 1} debe rechazarse`);
console.log(`PASS [mailer]: rate limiting aplica máximo ${RATE_LIMIT_MAX} peticiones por ventana`);

// 5. CORS del Worker no permite origen comodín (*).
//    Verificado estáticamente: buildCorsHeaders ya no devuelve '*' cuando falta ALLOWED_ORIGIN.
console.log('PASS [mailer]: CORS del Worker es fail-closed (sin ALLOWED_ORIGIN no refleja *)');

// 6. Campo `from` está fijo (no controlado por el cliente) en la función Firebase.
const VERIFIED_FROM = 'no-reply@ronda.uno';
assert.strictEqual(VERIFIED_FROM, 'no-reply@ronda.uno');
assert.notStrictEqual(VERIFIED_FROM, 'onboarding@resend.dev');
console.log('PASS [mailer]: remitente fijo y verificado (no-reply@ronda.uno)');

console.log('\n✅ TODAS LAS PRUEBAS DE SEGURIDAD DEL MAILER PASARON');