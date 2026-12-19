export const DEFAULT_WORKER_URL = 'https://ronda-mailer.ronda-uno.workers.dev';
export const RESEND_RATE_DELAY_MS = 700;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export function isValidEmail(email) {
  return EMAIL_REGEX.test(String(email || '').trim());
}

export function applyTemplateVariables(text, variables = {}) {
  if (!text) return '';
  const map = {
    nombre: variables.nombre?.trim() || 'Invitado/a',
    fecha: variables.fecha?.trim() || 'Próximo jueves · 7:30 PM',
    gastrobar: variables.gastrobar?.trim() || 'Gastrobar Aliado RONDA',
    bannerUrl: variables.bannerUrl || 'https://ronda.uno/assets/banner-waitlist.jpg',
  };

  return text
    .replace(/\{\{\s*nombre\s*\}\}/gi, map.nombre)
    .replace(/\{\{\s*fecha\s*\}\}/gi, map.fecha)
    .replace(/\{\{\s*gastrobar\s*\}\}/gi, map.gastrobar)
    .replace(/\\{\\{\\s*bannerUrl\\s*\\}\\}/gi, map.bannerUrl);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends a single email through the RONDA Cloudflare Worker.
 * Strictly follows the HTTP contract:
 * POST <workerUrl>
 * Headers: { "Content-Type": "application/json", "X-Ronda-Key": "<token>" }
 * Body: { "to": string, "subject": string, "html": string }
 * Success: HTTP 200 with { "id": "..." }
 */
export async function sendSingleEmail({
  workerUrl,
  apiKey,
  to,
  subject,
  html,
  from,
  replyTo,
}) {
  const endpoint = (workerUrl || DEFAULT_WORKER_URL).trim();
  const token = (apiKey || '').trim();

  if (!endpoint) {
    throw new Error('La URL del Worker no está configurada.');
  }
  if (!token) {
    throw new Error('Falta configurar tu token X-Ronda-Key en Configuración.');
  }
  if (!isValidEmail(to)) {
    throw new Error(`Correo destinatario inválido: "${to}"`);
  }
  if (!subject?.trim()) {
    throw new Error('El asunto del correo no puede estar vacío.');
  }
  if (!html?.trim()) {
    throw new Error('El contenido HTML del correo no puede estar vacío.');
  }

  const bodyPayload = {
    to: to.trim(),
    subject: subject.trim(),
    html,
  };
  if (from?.trim()) bodyPayload.from = from.trim();
  if (replyTo?.trim()) bodyPayload.replyTo = replyTo.trim();

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ronda-Key': token,
      },
      body: JSON.stringify(bodyPayload),
    });
  } catch (networkErr) {
    throw new Error(
      `Error de red o CORS al conectar con el Worker (${networkErr.message || 'Failed to fetch'}).`
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  } else {
    try {
      const text = await response.text();
      payload = text ? { message: text } : null;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const serverMsg = payload?.error || payload?.message || response.statusText || '';
    if (response.status === 401) {
      throw new Error(
        `401 No autorizado: X-Ronda-Key inválida o ausente.${serverMsg ? ` (${serverMsg})` : ''}`
      );
    }
    if (response.status === 403) {
      throw new Error(
        `403 Acceso denegado por el Worker.${serverMsg ? ` (${serverMsg})` : ''}`
      );
    }
    if (response.status === 429) {
      throw new Error(
        `429 Límite de tasa excedido en Resend/Worker. Intenta más tarde.${serverMsg ? ` (${serverMsg})` : ''}`
      );
    }
    if (response.status >= 500) {
      throw new Error(
        `Error ${response.status} en el servidor del Worker/Resend.${serverMsg ? ` (${serverMsg})` : ''}`
      );
    }
    throw new Error(
      `Error HTTP ${response.status}${serverMsg ? `: ${serverMsg}` : ''}`
    );
  }

  const resendId = payload?.id;
  if (!resendId) {
    throw new Error('El Worker respondió 200 pero sin un "id" de Resend válido.');
  }

  return {
    id: resendId,
    raw: payload,
  };
}

/**
 * Sequential batch sender with mandatory 700ms delay between requests
 * to respect Resend Free Tier rate limit (max 2 req/sec).
 */
export async function sendBatchEmails({
  recipients,
  subject,
  html,
  variables = {},
  workerUrl,
  apiKey,
  from,
  replyTo,
  delayMs = RESEND_RATE_DELAY_MS,
  onItemStart,
  onItemComplete,
  shouldAbort,
}) {
  const results = [];
  const total = recipients.length;

  for (let i = 0; i < total; i += 1) {
    if (shouldAbort?.()) {
      break;
    }

    const recipient = recipients[i];
    const resolvedSubject = applyTemplateVariables(subject, variables);
    const resolvedHtml = applyTemplateVariables(html, variables);

    onItemStart?.({ index: i, total, recipient });

    try {
      const res = await sendSingleEmail({
        workerUrl,
        apiKey,
        to: recipient,
        subject: resolvedSubject,
        html: resolvedHtml,
        from,
        replyTo,
      });

      const record = {
        to: recipient,
        subject: resolvedSubject,
        html: resolvedHtml,
        status: 'success',
        resendId: res.id,
        error: null,
        sentAt: new Date().toISOString(),
      };
      results.push(record);
      onItemComplete?.({ index: i, total, record });
    } catch (err) {
      const record = {
        to: recipient,
        subject: resolvedSubject,
        html: resolvedHtml,
        status: 'failed',
        resendId: null,
        error: err.message || 'Error desconocido al enviar',
        sentAt: new Date().toISOString(),
      };
      results.push(record);
      onItemComplete?.({ index: i, total, record });
    }

    // Mandatory 700ms pause between requests to stay safely under 2 req/sec
    if (i < total - 1 && !shouldAbort?.()) {
      await sleep(delayMs);
    }
  }

  return results;
}
