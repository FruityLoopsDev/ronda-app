import {
	env,
	createExecutionContext,
	waitOnExecutionContext,
} from "cloudflare:test";
import { describe, it, expect, vi } from "vitest";
import worker, { createWorkerHandler } from "../src/index.js";
import {
	toFirestoreDocument,
	buildFirestoreEndpoint,
	persistToFirestore,
} from "../src/firestore.js";

const TEST_API_KEY = "test-ronda-worker-key";
const authEnv = { ...env, WORKER_API_KEY: TEST_API_KEY };

function createPostRequest(body, headers = {}) {
	return new Request("https://ronda-mailer.ronda-uno.workers.dev/", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Ronda-Key": TEST_API_KEY,
			...headers,
		},
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

describe("ronda-mailer async Firestore Worker", () => {
	it("rechaza métodos distintos a POST con 405 Method Not Allowed", async () => {
		const persistMock = vi.fn();
		const handler = createWorkerHandler({ persistToFirestore: persistMock });

		for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
			const ctx = createExecutionContext();
			const res = await handler.fetch(
				new Request("https://ronda-mailer.ronda-uno.workers.dev/", { method }),
				authEnv,
				ctx
			);
			await waitOnExecutionContext(ctx);

			expect(res.status).toBe(405);
			expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
			const data = await res.json();
			expect(data.ok).toBe(false);
		}
		expect(persistMock).not.toHaveBeenCalled();
	});

	it("responde 204 a preflight OPTIONS", async () => {
		const ctx = createExecutionContext();
		const res = await worker.fetch(
			new Request("https://ronda-mailer.ronda-uno.workers.dev/", { method: "OPTIONS" }),
			authEnv,
			ctx
		);
		await waitOnExecutionContext(ctx);
		expect(res.status).toBe(204);
		expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
	});

	it("falla cerrado con 503 si falta WORKER_API_KEY en env", async () => {
		const persistMock = vi.fn();
		const handler = createWorkerHandler({ persistToFirestore: persistMock });

		const ctx = createExecutionContext();
		const res = await handler.fetch(
			createPostRequest({ eventType: "lead_created", email: "cesar@ronda.uno" }),
			{ ...env, WORKER_API_KEY: "" },
			ctx
		);
		await waitOnExecutionContext(ctx);

		expect(res.status).toBe(503);
		expect(persistMock).not.toHaveBeenCalled();
	});

	it("exige X-Ronda-Key válido y rechaza con 401 si es incorrecto", async () => {
		const persistMock = vi.fn();
		const handler = createWorkerHandler({ persistToFirestore: persistMock });

		const ctx = createExecutionContext();
		const res = await handler.fetch(
			createPostRequest(
				{ eventType: "lead_created", email: "cesar@ronda.uno" },
				{ "X-Ronda-Key": "wrong-key" }
			),
			authEnv,
			ctx
		);
		await waitOnExecutionContext(ctx);

		expect(res.status).toBe(401);
		expect(persistMock).not.toHaveBeenCalled();
	});

	it("rechaza Content-Type distinto a application/json con 415", async () => {
		const ctx = createExecutionContext();
		const res = await worker.fetch(
			new Request("https://ronda-mailer.ronda-uno.workers.dev/", {
				method: "POST",
				headers: {
					"Content-Type": "text/plain",
					"X-Ronda-Key": TEST_API_KEY,
				},
				body: "hola",
			}),
			authEnv,
			ctx
		);
		await waitOnExecutionContext(ctx);
		expect(res.status).toBe(415);
	});

	it("rechaza JSON malformado con 400", async () => {
		const ctx = createExecutionContext();
		const res = await worker.fetch(createPostRequest("{json-invalido"), authEnv, ctx);
		await waitOnExecutionContext(ctx);
		expect(res.status).toBe(400);
		const data = await res.json();
		expect(data.error).toBe("Invalid JSON");
	});

	it("filtra payloads inválidos y campos basura con Zod sin llamar a persistencia", async () => {
		const persistMock = vi.fn();
		const handler = createWorkerHandler({ persistToFirestore: persistMock });

		// Caso 1: email inválido y eventType vacío
		const ctx1 = createExecutionContext();
		const res1 = await handler.fetch(
			createPostRequest({ eventType: "   ", email: "no-es-correo" }),
			authEnv,
			ctx1
		);
		await waitOnExecutionContext(ctx1);
		expect(res1.status).toBe(400);
		const body1 = await res1.json();
		expect(body1.ok).toBe(false);
		expect(body1.error).toBe("Validation Error");
		expect(body1.issues.length).toBeGreaterThanOrEqual(2);

		// Caso 2: payload con campos basura no permitidos (.strict())
		const ctx2 = createExecutionContext();
		const res2 = await handler.fetch(
			createPostRequest({
				eventType: "waitlist_join",
				email: "ana@ronda.uno",
				__proto_garbage__: "drop table",
			}),
			authEnv,
			ctx2
		);
		await waitOnExecutionContext(ctx2);
		expect(res2.status).toBe(400);

		expect(persistMock).not.toHaveBeenCalled();
	});

	it("responde 202 Accepted de inmediato sin bloquear mientras ctx.waitUntil persiste en segundo plano", async () => {
		let resolveBackground;
		let backgroundFinished = false;

		const persistMock = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveBackground = () => {
						backgroundFinished = true;
						resolve({ ok: true, status: 200 });
					};
				})
		);

		const handler = createWorkerHandler({ persistToFirestore: persistMock });
		const ctx = createExecutionContext();

		const response = await handler.fetch(
			createPostRequest({
				eventType: "email_queued",
				email: "invitado@ronda.uno",
				subject: "Tu mesa está lista",
				message: "Te esperamos a las 7:30 PM",
				metadata: {
					tableNumber: 4,
					vip: true,
					score: 9.5,
					note: null,
				},
			}),
			authEnv,
			ctx
		);

		// La respuesta debe llegar ANTES de que termine la promesa en segundo plano
		expect(response.status).toBe(202);
		expect(backgroundFinished).toBe(false);
		expect(persistMock).toHaveBeenCalledTimes(1);

		const body = await response.json();
		expect(body.ok).toBe(true);
		expect(body.status).toBe("accepted");
		expect(typeof body.requestId).toBe("string");
		expect(typeof body.queuedAt).toBe("string");

		// Ahora completamos la tarea en segundo plano y esperamos el ExecutionContext
		resolveBackground();
		await waitOnExecutionContext(ctx);
		expect(backgroundFinished).toBe(true);
	});
});

describe("Firestore REST API mapping & persistence", () => {
	it("mapea tipos JS a Firestore REST Value correctamente", () => {
		const doc = toFirestoreDocument({
			eventType: "lead_created",
			count: 3,
			ratio: 0.75,
			active: true,
			empty: null,
			receivedAt: new Date("2026-12-12T14:00:00.000Z"),
			metadata: { city: "Bogota", tier: 2 },
		});

		expect(doc).toEqual({
			fields: {
				eventType: { stringValue: "lead_created" },
				count: { integerValue: "3" },
				ratio: { doubleValue: 0.75 },
				active: { booleanValue: true },
				empty: { nullValue: null },
				receivedAt: { timestampValue: "2026-12-12T14:00:00.000Z" },
				metadata: {
					mapValue: {
						fields: {
							city: { stringValue: "Bogota" },
							tier: { integerValue: "2" },
						},
					},
				},
			},
		});
	});

	it("construye endpoint REST usando variables de entorno y envía POST con Bearer token", async () => {
		const mockFetch = vi.fn(
			async () => new Response(JSON.stringify({ name: "doc" }), { status: 200 })
		);
		const testEnv = {
			FIREBASE_PROJECT_ID: "ronda-uno",
			FIRESTORE_DATABASE_ID: "(default)",
			FIRESTORE_COLLECTION: "worker_events",
			FIRESTORE_BEARER_TOKEN: "test-bearer-token",
		};

		const result = await persistToFirestore(
			{
				requestId: "req-123",
				queuedAt: "2026-12-12T14:00:00.000Z",
				eventType: "email_queued",
				email: "ana@ronda.uno",
				source: "ronda-app",
			},
			testEnv,
			mockFetch
		);

		expect(result).toEqual({ ok: true, status: 200 });
		expect(mockFetch).toHaveBeenCalledTimes(1);

		const [calledUrl, calledInit] = mockFetch.mock.calls[0];
		expect(calledUrl).toBe(
			"https://firestore.googleapis.com/v1/projects/ronda-uno/databases/(default)/documents/worker_events?documentId=req-123"
		);
		expect(calledInit.method).toBe("POST");
		expect(calledInit.headers.Authorization).toBe("Bearer test-bearer-token");

		const sentBody = JSON.parse(calledInit.body);
		expect(sentBody.fields.email).toEqual({ stringValue: "ana@ronda.uno" });
		expect(sentBody.fields.status).toEqual({ stringValue: "persisted" });
	});

	it("maneja errores HTTP de Firestore y variables faltantes sin lanzar excepciones no controladas", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		const failingFetch = vi.fn(async () => new Response("Permission denied", { status: 403 }));
		const res1 = await persistToFirestore(
			{
				requestId: "req-err",
				queuedAt: "2026-12-12T14:00:00.000Z",
				eventType: "audit",
				email: "ops@ronda.uno",
				source: "ronda-app",
			},
			{ FIREBASE_PROJECT_ID: "ronda-uno" },
			failingFetch
		);
		expect(res1).toEqual({ ok: false, status: 403 });

		const res2 = await persistToFirestore(
			{
				requestId: "req-missing-env",
				queuedAt: "2026-12-12T14:00:00.000Z",
				eventType: "audit",
				email: "ops@ronda.uno",
				source: "ronda-app",
			},
			{},
			failingFetch
		);
		expect(res2.ok).toBe(false);
		expect(res2.error).toContain("FIREBASE_PROJECT_ID");

		expect(() => buildFirestoreEndpoint({})).toThrow("FIREBASE_PROJECT_ID");
		errorSpy.mockRestore();
	});
});

describe("ronda-mailer envío de correos vía Resend", () => {
	it("falla cerrado con 503 si falta RESEND_API_KEY al enviar correo", async () => {
		const persistMock = vi.fn();
		const sendMock = vi.fn();
		const handler = createWorkerHandler({
			persistToFirestore: persistMock,
			sendViaResend: sendMock,
		});

		const ctx = createExecutionContext();
		const res = await handler.fetch(
			createPostRequest({
				to: "invitado@ejemplo.com",
				subject: "Hola RONDA",
				html: "<p>Bienvenido</p>",
			}),
			authEnv,
			ctx
		);
		await waitOnExecutionContext(ctx);

		expect(res.status).toBe(503);
		expect(sendMock).not.toHaveBeenCalled();
	});

	it("envía correo vía Resend con contrato { to, subject, html } y retorna { ok: true, id }", async () => {
		const persistMock = vi.fn(async () => ({ ok: true, status: 200 }));
		const sendMock = vi.fn(async () => ({ id: "re_123456789" }));
		const handler = createWorkerHandler({
			persistToFirestore: persistMock,
			sendViaResend: sendMock,
		});

		const ctx = createExecutionContext();
		const res = await handler.fetch(
			createPostRequest({
				to: "invitado@ejemplo.com",
				subject: "Confirmación de Cupo",
				html: "<h1>Tu mesa está lista</h1>",
				from: "RONDA Eventos <eventos@ronda.uno>",
				replyTo: "soporte@ronda.uno",
			}),
			{ ...authEnv, RESEND_API_KEY: "re_test_key" },
			ctx
		);
		await waitOnExecutionContext(ctx);

		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.ok).toBe(true);
		expect(body.id).toBe("re_123456789");
		expect(sendMock).toHaveBeenCalledWith({
			apiKey: "re_test_key",
			from: "RONDA Eventos <eventos@ronda.uno>",
			to: "invitado@ejemplo.com",
			subject: "Confirmación de Cupo",
			html: "<h1>Tu mesa está lista</h1>",
			replyTo: "soporte@ronda.uno",
		});
		expect(persistMock).toHaveBeenCalledTimes(1);
	});
});
