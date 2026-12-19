import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkerHandler } from "./src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);

function loadDevVars() {
	const envPath = path.join(__dirname, ".dev.vars");
	const env = {
		FIREBASE_PROJECT_ID: "ronda-uno",
		FIRESTORE_DATABASE_ID: "(default)",
		FIRESTORE_COLLECTION: "worker_events",
	};
	if (!fs.existsSync(envPath)) return env;
	const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const eqIdx = trimmed.indexOf("=");
		if (eqIdx === -1) continue;
		const key = trimmed.slice(0, eqIdx).trim();
		let val = trimmed.slice(eqIdx + 1).trim();
		if (
			(val.startsWith('"') && val.endsWith('"')) ||
			(val.startsWith("'") && val.endsWith("'"))
		) {
			val = val.slice(1, -1);
		}
		env[key] = val;
	}
	return env;
}

const worker = createWorkerHandler();

const server = http.createServer(async (req, res) => {
	const env = loadDevVars();
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const bodyBuffer = Buffer.concat(chunks);
	const url = `http://${req.headers.host || `127.0.0.1:${PORT}`}${req.url || "/"}`;

	const webRequest = new Request(url, {
		method: req.method,
		headers: req.headers,
		body: ["GET", "HEAD"].includes(req.method) ? undefined : bodyBuffer,
	});

	const ctx = {
		waitUntil(promise) {
			Promise.resolve(promise).catch(() => {});
		},
	};

	const webResponse = await worker.fetch(webRequest, env, ctx);
	res.writeHead(webResponse.status, Object.fromEntries(webResponse.headers.entries()));
	const respBuf = Buffer.from(await webResponse.arrayBuffer());
	res.end(respBuf);
});

server.listen(PORT, "127.0.0.1", () => {
	console.log(`[ronda-mailer local-dev] Escuchando en http://127.0.0.1:${PORT}`);
});
