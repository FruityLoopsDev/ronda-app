import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import { getAuth } from "firebase-admin/auth";
import { initializeApp } from "firebase-admin/app";
import { Resend } from "resend";

initializeApp();

const resendApiKey = defineSecret("RESEND_API_KEY");

// Remitente único y verificado. El cliente nunca debe poder elegir el `from`.
const VERIFIED_FROM = "no-reply@ronda.uno";

// Expresión razonable para validar formato de correo electrónico (RFC 5322 simplificado).
const EMAIL_REGEX = /^(?!\.)[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

// Rate limiting en memoria: 60 s, máximo 20 peticiones por IP.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function clientIp(req: { headers: Record<string, string | string[] | undefined> }): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    return value.split(",")[0].trim();
  }
  const cf = req.headers["cf-connecting-ip"];
  return (Array.isArray(cf) ? cf[0] : cf) || "unknown";
}

function rateLimitCheck(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }
  entry.count += 1;
  rateLimitMap.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX;
}

function securityHeaders(): Record<string, string> {
  return {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

interface EnviarCorreoBody {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  html?: unknown;
  text?: unknown;
}

function parseJsonBody(rawBody: unknown): EnviarCorreoBody | null {
  if (typeof rawBody === "string") {
    const trimmed = rawBody.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as EnviarCorreoBody)
        : null;
    } catch {
      return null;
    }
  }

  if (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)) {
    return rawBody as EnviarCorreoBody;
  }

  return rawBody === undefined ? {} : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeRecipients(value: unknown): string | null {
  if (isNonEmptyString(value)) {
    return value.trim();
  }
  return null;
}

function validateEmail(value: string): string {
  const email = value.trim();
  if (!email) {
    throw new Error("El destinatario (to) es obligatorio.");
  }
  if (email.length > 254) {
    throw new Error("El destinatario (to) excede los 254 caracteres permitidos.");
  }
  if (!EMAIL_REGEX.test(email)) {
    throw new Error("El destinatario (to) no tiene un formato de correo válido.");
  }
  return email;
}

async function requireAuth(req: { headers: Record<string, string | string[] | undefined> }): Promise<{ uid: string }> {
  const authHeader = req.headers["authorization"];
  const headerValue = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const idToken = headerValue && headerValue.startsWith("Bearer ")
    ? headerValue.slice("Bearer ".length).trim()
    : "";
  if (!idToken) {
    const err: any = new Error("Falta el encabezado Authorization: Bearer <ID Token>.");
    err.statusCode = 401;
    throw err;
  }
  const decoded = await getAuth().verifyIdToken(idToken);
  return { uid: decoded.uid };
}

export const enviarCorreo = onRequest(
  { secrets: [resendApiKey], cors: true },
  async (req, res) => {
    // Rate limiting por IP antes de cualquier otro procesamiento.
    const ip = clientIp(req as any);
    if (!rateLimitCheck(ip)) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({
        success: false,
        error: "Demasiadas peticiones al servicio de correo. Intente nuevamente más tarde.",
      });
      return;
    }

    // Preflight CORS.
    if (req.method === "OPTIONS") {
      res.set(securityHeaders());
      res.status(204).end();
      return;
    }

    if (req.method !== "POST") {
      res.set(securityHeaders());
      res.status(405).json({ error: "Método no permitido. Usa POST." });
      return;
    }

    // Autenticación obligatoria: solo usuarios autenticados de Firebase pueden enviar correos.
    let callerUid: string;
    try {
      const { uid } = await requireAuth(req as any);
      callerUid = uid;
    } catch (err: any) {
      res.set(securityHeaders());
      res.status(err.statusCode || 401).json({
        success: false,
        error: err.message || "No autorizado.",
      });
      return;
    }

    const body = parseJsonBody(req.body);
    if (!body) {
      res.set(securityHeaders());
      res.status(400).json({
        error: "Cuerpo JSON inválido. Verifica el formato y las comillas.",
      });
      return;
    }

    let to: string;
    try {
      to = validateEmail(normalizeRecipients(body.to) || "");
    } catch (err: any) {
      res.set(securityHeaders());
      res.status(400).json({ error: err.message || "Destinatario inválido." });
      return;
    }

    const subject = isNonEmptyString(body.subject) ? body.subject.trim() : null;
    const html = isNonEmptyString(body.html) ? body.html : undefined;
    const text = isNonEmptyString(body.text) ? body.text : undefined;

    if (!to || !subject || (!html && !text)) {
      res.set(securityHeaders());
      res.status(400).json({
        error: "Faltan campos requeridos: 'to', 'subject' y al menos 'html' o 'text'.",
      });
      return;
    }

    try {
      const apiKey = resendApiKey.value()?.trim();
      if (!apiKey) {
        logger.error("RESEND_API_KEY está vacía o no fue cargada.");
        res.set(securityHeaders());
        res.status(500).json({
          success: false,
          error:
            "RESEND_API_KEY no está configurada. Define functions/.secret.local para el emulador o el secreto en Firebase.",
        });
        return;
      }

      const resend = new Resend(apiKey);
      const emailPayload = html
        ? { from: VERIFIED_FROM, to, subject, html, ...(text ? { text } : {}) }
        : { from: VERIFIED_FROM, to, subject, text: text as string };

      const { data, error } = await resend.emails.send(emailPayload);

      if (error) {
        logger.error("Error retornado por Resend", { error, uid: callerUid, to });
        const statusCode =
          typeof (error as { statusCode?: unknown }).statusCode === "number"
            ? (error as { statusCode: number }).statusCode
            : 500;
        res.set(securityHeaders());
        res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
          success: false,
          error: error.message,
          details: error,
        });
        return;
      }

      logger.info("Correo enviado correctamente", { uid: callerUid, to, messageId: data?.id });
      res.set(securityHeaders());
      res.status(200).json({ success: true, data });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Error desconocido al enviar";
      logger.error("Excepción al enviar correo con Resend", { message, uid: callerUid, to });
      res.set(securityHeaders());
      res.status(500).json({ success: false, error: message });
    }
  }
);