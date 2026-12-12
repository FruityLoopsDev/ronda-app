import { escapeHtml } from '../utils.js';

export const RONDA_MAILER_URL = 'https://ronda-mailer.ronda-uno.workers.dev';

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
 * Envía un correo transaccional a través del Worker productivo de Cloudflare (`ronda-mailer`).
 * Nunca expone credenciales de Resend en el cliente.
 */
export async function sendRondaEmail({
  to,
  subject,
  html
}: RondaEmailPayload): Promise<string> {
  const cleanTo = typeof to === 'string' ? to.trim() : '';
  const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
  const cleanHtml = typeof html === 'string' ? html.trim() : '';

  if (!cleanTo) {
    throw new Error('El destinatario (to) es obligatorio para enviar el correo.');
  }
  if (!cleanSubject) {
    throw new Error('El asunto (subject) es obligatorio para enviar el correo.');
  }
  if (!cleanHtml) {
    throw new Error('El contenido HTML (html) es obligatorio para enviar el correo.');
  }

  const response = await fetch(RONDA_MAILER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: cleanTo,
      subject: cleanSubject,
      html: cleanHtml
    })
  });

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
  } catch {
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
