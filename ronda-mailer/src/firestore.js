const DEFAULT_FIRESTORE_BASE_URL = "https://firestore.googleapis.com";
const DEFAULT_DATABASE_ID = "(default)";
const DEFAULT_COLLECTION = "worker_events";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";

/**
 * Convierte un valor JS nativo al formato typed Value de Firestore REST API v1.
 */
export function toFirestoreValue(value) {
	if (value === null || value === undefined) {
		return { nullValue: null };
	}
	if (value instanceof Date) {
		return { timestampValue: value.toISOString() };
	}
	if (typeof value === "boolean") {
		return { booleanValue: value };
	}
	if (typeof value === "number") {
		if (!Number.isFinite(value)) {
			throw new TypeError("Firestore no soporta números no finitos");
		}
		if (Number.isSafeInteger(value)) {
			return { integerValue: String(value) };
		}
		return { doubleValue: value };
	}
	if (typeof value === "string") {
		return { stringValue: value };
	}
	if (Array.isArray(value)) {
		return {
			arrayValue: {
				values: value.map((item) => toFirestoreValue(item)),
			},
		};
	}
	if (typeof value === "object") {
		return {
			mapValue: {
				fields: toFirestoreFields(value),
			},
		};
	}
	throw new TypeError(`Tipo de valor no soportado para Firestore: ${typeof value}`);
}

/**
 * Mapea un objeto plano a la estructura `{ fields: { ... } }` esperada por Firestore REST API.
 */
export function toFirestoreFields(record) {
	const fields = {};
	for (const [key, val] of Object.entries(record)) {
		if (val !== undefined) {
			fields[key] = toFirestoreValue(val);
		}
	}
	return fields;
}

export function toFirestoreDocument(record) {
	return { fields: toFirestoreFields(record) };
}

function base64UrlEncodeBytes(bytes) {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlEncodeJson(obj) {
	const bytes = new TextEncoder().encode(JSON.stringify(obj));
	return base64UrlEncodeBytes(bytes);
}

function pemToArrayBuffer(pem) {
	const normalized = pem
		.replace(/\\n/g, "\n")
		.replace(/-----BEGIN PRIVATE KEY-----/g, "")
		.replace(/-----END PRIVATE KEY-----/g, "")
		.replace(/\s+/g, "");
	const binary = atob(normalized);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes.buffer;
}

/**
 * Obtiene un Access Token OAuth2 de Google usando Web Crypto (RS256) sin dependencias Node.
 */
async function getServiceAccountAccessToken(clientEmail, privateKeyPem, fetchImpl) {
	const now = Math.floor(Date.now() / 1000);
	const header = base64UrlEncodeJson({ alg: "RS256", typ: "JWT" });
	const claimSet = base64UrlEncodeJson({
		iss: clientEmail,
		scope: FIRESTORE_SCOPE,
		aud: GOOGLE_OAUTH_TOKEN_URL,
		iat: now,
		exp: now + 3600,
	});
	const unsignedToken = `${header}.${claimSet}`;

	const cryptoKey = await crypto.subtle.importKey(
		"pkcs8",
		pemToArrayBuffer(privateKeyPem),
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["sign"]
	);

	const signature = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		cryptoKey,
		new TextEncoder().encode(unsignedToken)
	);
	const assertion = `${unsignedToken}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;

	const tokenResponse = await fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion,
		}),
	});

	if (!tokenResponse.ok) {
		throw new Error(`OAuth2 token exchange failed with HTTP ${tokenResponse.status}`);
	}

	const tokenData = await tokenResponse.json();
	if (!tokenData?.access_token) {
		throw new Error("OAuth2 token response missing access_token");
	}
	return tokenData.access_token;
}

export function buildFirestoreEndpoint(env, documentId) {
	const projectId = env?.FIREBASE_PROJECT_ID?.trim();
	if (!projectId) {
		throw new Error("Missing required environment variable: FIREBASE_PROJECT_ID");
	}

	const baseUrl = (env?.FIRESTORE_API_BASE_URL || DEFAULT_FIRESTORE_BASE_URL).replace(/\/+$/, "");
	const databaseId = encodeURIComponent(env?.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID);
	const collection = (env?.FIRESTORE_COLLECTION || DEFAULT_COLLECTION)
		.split("/")
		.filter(Boolean)
		.map(encodeURIComponent)
		.join("/");

	const url = new URL(
		`${baseUrl}/v1/projects/${encodeURIComponent(projectId)}/databases/${databaseId}/documents/${collection}`
	);

	if (documentId) {
		url.searchParams.set("documentId", documentId);
	}

	const hasBearerAuth = Boolean(
		env?.FIRESTORE_BEARER_TOKEN || (env?.FIREBASE_CLIENT_EMAIL && env?.FIREBASE_PRIVATE_KEY)
	);
	if (!hasBearerAuth && env?.FIREBASE_API_KEY) {
		url.searchParams.set("key", env.FIREBASE_API_KEY);
	}

	return url.toString();
}

async function resolveAuthHeader(env, fetchImpl) {
	if (env?.FIRESTORE_BEARER_TOKEN) {
		return `Bearer ${env.FIRESTORE_BEARER_TOKEN.trim()}`;
	}
	if (env?.FIREBASE_CLIENT_EMAIL && env?.FIREBASE_PRIVATE_KEY) {
		const token = await getServiceAccountAccessToken(
			env.FIREBASE_CLIENT_EMAIL.trim(),
			env.FIREBASE_PRIVATE_KEY,
			fetchImpl
		);
		return `Bearer ${token}`;
	}
	return null;
}

/**
 * Persiste el documento validado en Firestore vía REST API.
 * Diseñada para ejecutarse dentro de `ctx.waitUntil(...)`: captura y registra errores
 * sin propagar rechazos no manejados ni exponer credenciales.
 */
export async function persistToFirestore(record, env, fetchImpl = fetch) {
	try {
		const endpoint = buildFirestoreEndpoint(env, record.requestId);
		const headers = {
			"Content-Type": "application/json",
		};

		const authHeader = await resolveAuthHeader(env, fetchImpl);
		if (authHeader) {
			headers.Authorization = authHeader;
		}

		const documentPayload = toFirestoreDocument({
			requestId: record.requestId,
			eventType: record.eventType,
			email: record.email,
			subject: record.subject,
			message: record.message,
			source: record.source,
			metadata: record.metadata,
			status: "persisted",
			receivedAt: new Date(record.queuedAt),
		});

		const response = await fetchImpl(endpoint, {
			method: "POST",
			headers,
			body: JSON.stringify(documentPayload),
		});

		if (!response.ok) {
			let detail = "";
			try {
				detail = (await response.text()).slice(0, 300);
			} catch {
				detail = "";
			}
			console.error(
				`[ronda-mailer] Firestore write failed (requestId=${record.requestId}, status=${response.status}): ${detail}`
			);
			return { ok: false, status: response.status };
		}

		return { ok: true, status: response.status };
	} catch (error) {
		console.error(
			`[ronda-mailer] Firestore background persistence error (requestId=${record?.requestId || "unknown"}): ${error instanceof Error ? error.message : String(error)}`
		);
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Persiste un correo entrante (Cloudflare Email Routing) en la colección `inbox_emails`.
 */
export async function persistInboxEmail(record, env, fetchImpl = fetch) {
	try {
		const inboxEnv = {
			...env,
			FIRESTORE_COLLECTION: (env?.INBOX_COLLECTION || "inbox_emails").trim(),
		};
		const endpoint = buildFirestoreEndpoint(inboxEnv, record.id);
		const headers = {
			"Content-Type": "application/json",
		};

		const authHeader = await resolveAuthHeader(env, fetchImpl);
		if (authHeader) {
			headers.Authorization = authHeader;
		}

		const documentPayload = toFirestoreDocument({
			id: record.id,
			from: record.from,
			fromName: record.fromName || "",
			to: record.to,
			subject: record.subject || "(Sin asunto)",
			snippet: record.snippet || "",
			textBody: record.textBody || "",
			htmlBody: record.htmlBody || "",
			messageId: record.messageId || "",
			read: false,
			source: "cloudflare-email-routing",
			receivedAt: new Date(record.receivedAt || Date.now()),
		});

		const response = await fetchImpl(endpoint, {
			method: "POST",
			headers,
			body: JSON.stringify(documentPayload),
		});

		if (!response.ok) {
			const detail = await response.text().catch(() => "");
			console.error(
				`[ronda-mailer] Inbox Firestore write failed (id=${record.id}, status=${response.status}): ${detail.slice(0, 300)}`
			);
			return { ok: false, status: response.status };
		}
		return { ok: true, status: response.status };
	} catch (error) {
		console.error(
			`[ronda-mailer] Inbox persistence error: ${error instanceof Error ? error.message : String(error)}`
		);
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}
