import {
	ingestPayloadSchema,
	sendEmailPayloadSchema,
	formatZodIssues,
} from "./schema.js";
import { persistToFirestore, persistInboxEmail } from "./firestore.js";
import { sendViaResend, resolveSenderAddress } from "./resend.js";

// Ventana de rate limiting: 60 s, máximo 30 peticiones por IP.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;
const rateLimitMap = new Map();

function clientIp(request) {
	const forwarded = request.headers.get("x-forwarded-for");
	if (forwarded) {
		return forwarded.split(",")[0].trim();
	}
	return request.headers.get("cf-connecting-ip") || "unknown";
}

function rateLimitCheck(ip) {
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

function buildCorsHeaders(env, request) {
	const rawAllowed = env?.ALLOWED_ORIGIN || "";
	const allowedList = rawAllowed
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);

	if (allowedList.length === 0) {
		// Fail-closed: sin origen permitido explícito, no se refleja el Origin del cliente.
		return {
			"Access-Control-Allow-Methods": "POST, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type, X-Ronda-Key",
			"Access-Control-Max-Age": "86400",
		};
	}

	const reqOrigin = request?.headers?.get("Origin")?.trim() || "";
	const matchedOrigin =
		reqOrigin && allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0];

	return {
		"Access-Control-Allow-Origin": matchedOrigin,
		Vary: "Origin",
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, X-Ronda-Key",
		"Access-Control-Max-Age": "86400",
	};
}

function securityHeaders(env, extraHeaders = {}, request = null) {
	return {
		"Content-Type": "application/json; charset=utf-8",
		"Strict-Transport-Security": "max-age=31536000; includeSubDomains",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "strict-origin-when-cross-origin",
		...buildCorsHeaders(env, request),
		...extraHeaders,
	};
}

function jsonResponse(body, status, env, extraHeaders = {}, request = null) {
	return new Response(JSON.stringify(body), {
		status,
		headers: securityHeaders(env, extraHeaders, request),
	});
}

function timingSafeEqual(a, b) {
	const encoder = new TextEncoder();
	const aBytes = encoder.encode(a);
	const bBytes = encoder.encode(b);
	if (aBytes.length !== bBytes.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < aBytes.length; i += 1) {
		diff |= aBytes[i] ^ bBytes[i];
	}
	return diff === 0;
}

function extractSimpleEmailBody(rawText) {
	if (!rawText) return { textBody: "", htmlBody: "" };
	const splitIdx = rawText.indexOf("\r\n\r\n") !== -1 ? rawText.indexOf("\r\n\r\n") : rawText.indexOf("\n\n");
	const body = splitIdx !== -1 ? rawText.slice(splitIdx).trim() : rawText.trim();
	const trimmed = body.slice(0, 50_000);
	const looksHtml = /<(?:html|body|div|p|table|br)\b/i.test(trimmed);
	return looksHtml
		? { textBody: trimmed.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), htmlBody: trimmed }
		: { textBody: trimmed, htmlBody: "" };
}

export function createWorkerHandler(deps = {}) {
	const persist = deps.persistToFirestore || persistToFirestore;
	const persistInbox = deps.persistInboxEmail || persistInboxEmail;
	const sendEmail = deps.sendViaResend || sendViaResend;

	return {
		async email(message, env, ctx) {
			const id = crypto.randomUUID();
			const rawText = await new Response(message.raw).text().catch(() => "");
			const { textBody, htmlBody } = extractSimpleEmailBody(rawText);
			const subject = message.headers.get("subject") || "(Sin asunto)";
			const fromHeader = message.headers.get("from") || message.from || "";
			const fromNameMatch = fromHeader.match(/^"?([^"<]+)"?\s*</);
			const fromName = fromNameMatch ? fromNameMatch[1].trim() : "";

			const record = {
				id,
				from: message.from || "",
				fromName,
				to: message.to || "",
				subject,
				snippet: (textBody || "").slice(0, 180),
				textBody,
				htmlBody,
				messageId: message.headers.get("message-id") || "",
				receivedAt: new Date().toISOString(),
			};

			ctx.waitUntil(persistInbox(record, env));

			if (env?.FORWARD_TO_EMAIL) {
				try {
					await message.forward(env.FORWARD_TO_EMAIL);
				} catch (err) {
					console.error("[ronda-mailer] Error reenviando correo entrante:", err);
				}
			}
		},
		async fetch(request, env, ctx) {
			// Rate limiting por IP antes de cualquier otro procesamiento.
			const ip = clientIp(request);
			if (!rateLimitCheck(ip)) {
				return jsonResponse(
					{
						ok: false,
						error: "Too Many Requests",
						message: "Demasiadas peticiones al servicio de correo. Intente nuevamente más tarde.",
					},
					429,
					env,
					{ "Retry-After": "60" },
					request
				);
			}

			if (request.method === "OPTIONS") {
				return new Response(null, {
					status: 204,
					headers: securityHeaders(env, {}, request),
				});
			}

			if (request.method !== "POST") {
				return jsonResponse(
					{
						ok: false,
						error: "Method Not Allowed",
						message: "Este endpoint solo acepta peticiones POST.",
					},
					405,
					env,
					{ Allow: "POST, OPTIONS" },
					request
				);
			}

			// WORKER_API_KEY es obligatorio. Rechaza si no está configurado o si la clave es inválida.
			const workerApiKey = env?.WORKER_API_KEY || "";
			if (!workerApiKey) {
				return jsonResponse(
					{
						ok: false,
						error: "Service Unavailable",
						message: "El servicio de correo no está configurado (falta WORKER_API_KEY).",
					},
					503,
					env,
					{},
					request
				);
			}
			const providedKey = request.headers.get("X-Ronda-Key") || "";
			if (!providedKey || !timingSafeEqual(providedKey, workerApiKey)) {
				return jsonResponse(
					{
						ok: false,
						error: "Unauthorized",
						message: "Header X-Ronda-Key inválido o ausente.",
					},
					401,
					env,
					{},
					request
				);
			}

			const contentType = request.headers.get("content-type") || "";
			if (!contentType.toLowerCase().includes("application/json")) {
				return jsonResponse(
					{
						ok: false,
						error: "Unsupported Media Type",
						message: "Content-Type debe ser application/json.",
					},
					415,
					env,
					{},
					request
				);
			}

			let rawBody;
			try {
				rawBody = await request.json();
			} catch {
				return jsonResponse(
					{
						ok: false,
						error: "Invalid JSON",
						message: "El cuerpo de la petición no es un JSON válido.",
					},
					400,
					env,
					{},
					request
				);
			}

			const isEmailSendRequest =
				rawBody !== null &&
				typeof rawBody === "object" &&
				!Array.isArray(rawBody) &&
				Object.prototype.hasOwnProperty.call(rawBody, "to");

			if (isEmailSendRequest) {
				const parsedEmail = sendEmailPayloadSchema.safeParse(rawBody);
				if (!parsedEmail.success) {
					return jsonResponse(
						{
							ok: false,
							error: "Validation Error",
							issues: formatZodIssues(parsedEmail.error),
						},
						400,
						env,
						{},
						request
					);
				}

				const resendApiKey = env?.RESEND_API_KEY || "";
				if (!resendApiKey) {
					return jsonResponse(
						{
							ok: false,
							error: "Service Unavailable",
							message: "El servicio de correo no está configurado (falta RESEND_API_KEY).",
						},
						503,
						env,
						{},
						request
					);
				}

				const fromAddress = resolveSenderAddress(parsedEmail.data.from, env);
				const requestId = crypto.randomUUID();
				const queuedAt = new Date().toISOString();

				try {
					const { id: resendId } = await sendEmail({
						apiKey: resendApiKey,
						from: fromAddress,
						to: parsedEmail.data.to,
						subject: parsedEmail.data.subject,
						html: parsedEmail.data.html,
						replyTo: parsedEmail.data.replyTo,
					});

					ctx.waitUntil(
						persist(
							{
								requestId,
								queuedAt,
								eventType: "email_sent",
								email: parsedEmail.data.to,
								subject: parsedEmail.data.subject,
								source: "ronda-mailer",
								metadata: {
									resendId,
									from: fromAddress,
								},
							},
							env
						).catch(() => {})
					);

					return jsonResponse(
						{
							ok: true,
							id: resendId,
							requestId,
						},
						200,
						env,
						{},
						request
					);
				} catch (err) {
					return jsonResponse(
						{
							ok: false,
							error: err?.message || "Error al enviar correo con Resend.",
							details: err?.details || null,
						},
						err?.statusCode || 502,
						env,
						{},
						request
					);
				}
			}

			const parsed = ingestPayloadSchema.safeParse(rawBody);
			if (!parsed.success) {
				return jsonResponse(
					{
						ok: false,
						error: "Validation Error",
						issues: formatZodIssues(parsed.error),
					},
					400,
					env,
					{},
					request
				);
			}

			const requestId = crypto.randomUUID();
			const queuedAt = new Date().toISOString();
			const record = {
				requestId,
				queuedAt,
				...parsed.data,
			};

			// Persistencia en Firestore en segundo plano sin bloquear la respuesta HTTP
			ctx.waitUntil(persist(record, env));

			return jsonResponse(
				{
					ok: true,
					status: "accepted",
					requestId,
					queuedAt,
				},
				202,
				env,
				{},
				request
			);
		},
	};
}

export default createWorkerHandler();
