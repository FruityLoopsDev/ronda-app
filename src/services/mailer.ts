import { escapeHtml } from '../utils.js';

export const RONDA_MAILER_URL = 'https://ronda-mailer.ronda-uno.workers.dev';

// Timeout de 10 s para la petición saliente al Worker de correo.
const MAILER_FETCH_TIMEOUT_MS = 10_000;

// Expresión razonable para validar formato de correo electrónico (RFC 5322 simplificado).
const EMAIL_REGEX = /^(?!\.)[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export interface RondaEmailPayload {
  to: string;
  subject: string;
  html: string;
}

interface RondaMailerResponse {
  id?: string;
  error?: string | { message?: string };
  message?: string;
}

/**
 * Lee la clave de API del Worker desde variables de entorno de Vite.
 * Nunca se envía al cliente un secreto de Resend; solo la clave de firma del Worker.
 */
function readWorkerApiKey(): string | undefined {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    return (import.meta as any).env.VITE_WORKER_API_KEY;
  }
  return undefined;
}

function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function validateEmail(value: string): string {
  const email = value.trim();
  if (!email) {
    throw new Error('El destinatario (to) es obligatorio para enviar el correo.');
  }
  if (email.length > 254) {
    throw new Error('El destinatario (to) excede los 254 caracteres permitidos.');
  }
  if (!EMAIL_REGEX.test(email)) {
    throw new Error('El destinatario (to) no tiene un formato de correo válido.');
  }
  return email;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Tiempo de espera agotado (${ms} ms) al contactar el servicio de correo.`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Envía un correo transaccional a través del Worker productivo de Cloudflare (`ronda-mailer`).
 * Nunca expone credenciales de Resend en el cliente. Exige TLS (https) y valida el formato del correo.
 */
export async function sendRondaEmail({
  to,
  subject,
  html
}: RondaEmailPayload): Promise<string> {
  if (!isHttpsUrl(RONDA_MAILER_URL)) {
    throw new Error('La URL del servicio de correo debe usar TLS (https://).');
  }

  const cleanTo = validateEmail(to);
  const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
  const cleanHtml = typeof html === 'string' ? html.trim() : '';

  if (!cleanSubject) {
    throw new Error('El asunto (subject) es obligatorio para enviar el correo.');
  }
  if (!cleanHtml) {
    throw new Error('El contenido HTML (html) es obligatorio para enviar el correo.');
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  const workerApiKey = readWorkerApiKey();
  if (workerApiKey) {
    headers['X-Ronda-Key'] = workerApiKey;
  }

  const response = await withTimeout(
    fetch(RONDA_MAILER_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: cleanTo,
        subject: cleanSubject,
        html: cleanHtml
      })
    }),
    MAILER_FETCH_TIMEOUT_MS
  );

  let data: RondaMailerResponse = {};
  try {
    data = (await response.json()) as RondaMailerResponse;
  } catch {
    data = {};
  }

  if (!response.ok) {
    const detail =
      typeof data.error === 'string'
        ? data.error
        : data.error?.message || data.message || `HTTP ${response.status}`;
    throw new Error(`Error enviando correo (${response.status}): ${detail}`);
  }

  if (!data.id || typeof data.id !== 'string') {
    throw new Error('El servicio de correo no retornó un identificador válido.');
  }

  return data.id;
}

/**
 * Envoltorio no bloqueante para correos secundarios al flujo principal.
 * Captura cualquier error de red o validación sin interrumpir la UI del usuario.
 */
export async function sendRondaEmailSafe(payload: RondaEmailPayload): Promise<string | null> {
  try {
    return await sendRondaEmail(payload);
  } catch (err) {
    // No interrumpe la UI del usuario, pero registra el fallo para auditoría de seguridad.
    console.warn('[ronda-mailer] Error no bloqueante al enviar correo:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Construye el layout HTML estándar de correos transaccionales de RONDA.
 * `bodyHtml` debe venir ya sanitizado por el llamador con `escapeHtml` en los campos dinámicos.
 */
export function buildRondaEmailHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:24px;background-color:#140f1a;color:#f3ede2;font-family:Inter,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#1c1424;border:1px solid rgba(240,168,48,0.3);border-radius:16px;padding:28px;">
      <tr>
        <td>
          <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#f0a830;font-weight:700;margin-bottom:8px;">RONDA</div>
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#f3ede2;">${escapeHtml(title)}</h1>
          <div style="font-size:14px;line-height:1.6;color:#d9d1c4;">
            ${bodyHtml}
          </div>
          <hr style="border:none;border-top:1px solid rgba(243,237,226,0.12);margin:24px 0 16px;" />
          <p style="margin:0;font-size:11px;color:#b9b0a2;">Este es un correo automático de RONDA. No respondas directamente a este mensaje.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
