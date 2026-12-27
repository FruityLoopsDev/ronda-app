const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_FROM_ADDRESS = "RONDA <hola@ronda.uno>";

/**
 * Extrae el correo puro desde un formato "Nombre <email@dominio>" o "email@dominio".
 */
function extractEmailAddress(value) {
	const trimmed = String(value || "").trim();
	const angleMatch = trimmed.match(/<([^>]+)>/);
	return (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
}

/**
 * Resuelve el remitente seguro: solo permite alias del dominio `@ronda.uno`
 * o el remitente configurado en `env.RESEND_DEFAULT_FROM` (ej. `onboarding@resend.dev` en sandbox).
 */
export function resolveSenderAddress(requestedFrom, env) {
	const fallback = (env?.RESEND_DEFAULT_FROM || DEFAULT_FROM_ADDRESS).trim();
	if (String(env?.RESEND_FORCE_FROM || "").toLowerCase() === "true") {
		return fallback;
	}
	if (!requestedFrom) {
		return fallback;
	}
	const pureEmail = extractEmailAddress(requestedFrom);
	const fallbackEmail = extractEmailAddress(fallback);
	if (
		pureEmail.endsWith("@ronda.uno") ||
		pureEmail === "onboarding@resend.dev" ||
		pureEmail === fallbackEmail
	) {
		return requestedFrom.trim();
	}
	return fallback;
}

/**
 * Envía un correo transaccional mediante la API REST de Resend.
 * Retorna `{ id }` en éxito o lanza un error con `.statusCode` y `.details`.
 */
export async function sendViaResend(
	{ apiKey, from, to, subject, html, replyTo },
	fetchImpl = fetch
) {
	const payload = {
		from,
		to,
		subject,
		html,
	};
	if (replyTo) {
		payload.reply_to = replyTo;
	}

	const response = await fetchImpl(RESEND_API_URL, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(payload),
	});

	let data = null;
	try {
		data = await response.json();
	} catch {
		data = null;
	}

	if (!response.ok) {
		const message =
			data?.message || data?.error?.message || `Resend respondió HTTP ${response.status}`;
		const err = new Error(message);
		err.statusCode = response.status >= 400 && response.status < 600 ? response.status : 502;
		err.details = data;
		throw err;
	}

	if (!data?.id) {
		const err = new Error("Resend respondió 200 pero sin un id de envío.");
		err.statusCode = 502;
		err.details = data;
		throw err;
	}

	return { id: data.id };
}
