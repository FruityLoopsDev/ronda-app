import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import { Resend } from "resend";

const resendApiKey = defineSecret("RESEND_API_KEY");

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

function normalizeRecipients(value: unknown): string | string[] | null {
  if (isNonEmptyString(value)) {
    return value.trim();
  }
  if (Array.isArray(value)) {
    const valid = value
      .filter((item): item is string => isNonEmptyString(item))
      .map((item) => item.trim());
    return valid.length > 0 ? valid : null;
  }
  return null;
}

export const enviarCorreo = onRequest(
  { secrets: [resendApiKey], cors: true },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Método no permitido. Usa POST." });
      return;
    }

    const body = parseJsonBody(req.body);
    if (!body) {
      res.status(400).json({
        error: "Cuerpo JSON inválido. Verifica el formato y las comillas.",
      });
      return;
    }

    const to = normalizeRecipients(body.to);
    const subject = isNonEmptyString(body.subject) ? body.subject.trim() : null;
    const html = isNonEmptyString(body.html) ? body.html : undefined;
    const text = isNonEmptyString(body.text) ? body.text : undefined;
    const from = isNonEmptyString(body.from)
      ? body.from.trim()
      : "onboarding@resend.dev";

    if (!to || !subject || (!html && !text)) {
      res.status(400).json({
        error:
          "Faltan campos requeridos: 'to', 'subject' y al menos 'html' o 'text'.",
      });
      return;
    }

    try {
      const apiKey = resendApiKey.value()?.trim();
      if (!apiKey) {
        logger.error("RESEND_API_KEY está vacía o no fue cargada.");
        res.status(500).json({
          success: false,
          error:
            "RESEND_API_KEY no está configurada. Define functions/.secret.local para el emulador o el secreto en Firebase.",
        });
        return;
      }

      const resend = new Resend(apiKey);
      const emailPayload = html
        ? { from, to, subject, html, ...(text ? { text } : {}) }
        : { from, to, subject, text: text as string };

      const { data, error } = await resend.emails.send(emailPayload);

      if (error) {
        logger.error("Error retornado por Resend", { error });
        const statusCode =
          typeof (error as { statusCode?: unknown }).statusCode === "number"
            ? (error as { statusCode: number }).statusCode
            : 500;
        res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
          success: false,
          error: error.message,
          details: error,
        });
        return;
      }

      res.status(200).json({ success: true, data });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Error desconocido al enviar";
      logger.error("Excepción al enviar correo con Resend", { message });
      res.status(500).json({ success: false, error: message });
    }
  }
);