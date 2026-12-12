import { z } from "zod";

const metadataPrimitiveSchema = z.union([
	z.string().max(500),
	z.number().finite(),
	z.boolean(),
	z.null(),
]);

/**
 * Esquema estricto para ingesta asíncrona de eventos/mensajes en RONDA.
 * `.strict()` rechaza cualquier propiedad extra o basura antes de encolar la escritura.
 */
export const ingestPayloadSchema = z
	.object({
		eventType: z
			.string()
			.trim()
			.min(1, "eventType es requerido")
			.max(64, "eventType excede 64 caracteres"),
		email: z
			.string()
			.trim()
			.email("email debe ser un correo válido")
			.max(254, "email excede 254 caracteres"),
		subject: z.string().trim().min(1).max(200).optional(),
		message: z.string().trim().min(1).max(5000).optional(),
		source: z.string().trim().min(1).max(64).default("ronda-app"),
		metadata: z
			.record(z.string().min(1).max(64), metadataPrimitiveSchema)
			.refine(
				(record) => Object.keys(record).length <= 20,
				"metadata admite máximo 20 claves"
			)
			.optional(),
	})
	.strict();

export function formatZodIssues(error) {
	return error.issues.map((issue) => ({
		path: issue.path.join(".") || "(root)",
		code: issue.code,
		message: issue.message,
	}));
}
