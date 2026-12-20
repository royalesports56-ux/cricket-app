import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MAX_STORED_HASH_LENGTH,
  MIN_HASH_PASSWORD_LENGTH,
  verifyPassword,
} from "./crypto.js";
import {
  FirestoreNonceStore,
  InMemoryNonceStore,
  ReplayStoreError,
  type ReplayStore,
} from "./replay-store.js";
import {
  buildCanonicalResponse,
  hasDuplicateHeader,
  InstanceRateLimiter,
  MIN_SHARED_SECRET_LENGTH,
  NONCE_HEADER,
  sha256Hex,
  SIGNATURE_HEADER,
  signHmacHex,
  TIMESTAMP_HEADER,
  verifyRequestSignature,
} from "./security.js";

export const MAX_BODY_BYTES = 4096;

const ALLOWED_PATHS = new Set(["/v1/password/hash", "/v1/password/verify"]);
const SINGLE_VALUE_HEADERS = new Set([
  TIMESTAMP_HEADER,
  NONCE_HEADER,
  SIGNATURE_HEADER,
  "content-type",
  "content-length",
]);

export interface VerifierConfig {
  sharedSecret: string;
  /** Optional previous shared secret accepted during zero-downtime secret rotation. */
  previousSharedSecret?: string;
  pepper?: string;
  /** Durable replay store (required in production via FirestoreNonceStore). */
  replayStore?: ReplayStore;
  /** Max authenticated PBKDF2 requests per minute per instance (default 60). */
  maxRequestsPerMinute?: number;
  /** Coarse pre-auth flood cap per minute per instance (default 600) so bad signatures don't starve valid logins. */
  maxUnauthenticatedPerMinute?: number;
  nowSeconds?: () => number;
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Payload too large");
  }
}

function readLimitedBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.resume();
        fail(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on("error", (err) => fail(err));
  });
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
  signOpts?: { secret: string; requestNonce: string; nowSeconds: number }
): void {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(body.byteLength),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (signOpts) {
    const ts = String(signOpts.nowSeconds);
    const canonical = buildCanonicalResponse(
      signOpts.requestNonce,
      ts,
      statusCode,
      sha256Hex(body)
    );
    headers["X-Verifier-Timestamp"] = ts;
    headers["X-Verifier-Signature"] = signHmacHex(signOpts.secret, canonical);
  }

  res.writeHead(statusCode, headers);
  res.end(body);
}

function getHeader(req: IncomingMessage, name: string): string | undefined {
  const val = req.headers[name];
  return Array.isArray(val) ? val[0] : val;
}

export function createVerifierServer(config: VerifierConfig): Server {
  if (!config.sharedSecret || config.sharedSecret.length < MIN_SHARED_SECRET_LENGTH) {
    throw new Error(`VERIFIER_SHARED_SECRET must be at least ${MIN_SHARED_SECRET_LENGTH} characters.`);
  }
  const activeSecrets = [config.sharedSecret];
  if (config.previousSharedSecret) {
    if (config.previousSharedSecret.length < MIN_SHARED_SECRET_LENGTH) {
      throw new Error(
        `VERIFIER_SHARED_SECRET_PREVIOUS must be at least ${MIN_SHARED_SECRET_LENGTH} characters.`
      );
    }
    if (config.previousSharedSecret !== config.sharedSecret) {
      activeSecrets.push(config.previousSharedSecret);
    }
  }

  const preAuthLimiter = new InstanceRateLimiter(config.maxUnauthenticatedPerMinute ?? 600, 60_000);
  const cryptoLimiter = new InstanceRateLimiter(config.maxRequestsPerMinute ?? 60, 60_000);
  const replayStore: ReplayStore = config.replayStore ?? new InMemoryNonceStore();
  const nowSeconds = config.nowSeconds ?? (() => Math.floor(Date.now() / 1000));

  const server = createServer(async (req, res) => {
    try {
      const method = (req.method || "GET").toUpperCase();
      const rawUrl = req.url || "/";

      if (rawUrl === "/healthz" && method === "GET") {
        sendJson(res, 200, { status: "ok" });
        return;
      }

      // Strict raw-path equality rejects query strings, fragments, duplicate slashes, dot-segments, and percent-encoding.
      if (!ALLOWED_PATHS.has(rawUrl)) {
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }

      if (!preAuthLimiter.allow()) {
        sendJson(res, 429, { error: "Rate limit exceeded" });
        return;
      }

      if (hasDuplicateHeader(req.rawHeaders, SINGLE_VALUE_HEADERS)) {
        sendJson(res, 400, { error: "Duplicate security header rejected" });
        return;
      }

      const contentType = (getHeader(req, "content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        sendJson(res, 415, { error: "Content-Type must be application/json" });
        return;
      }

      const declaredLength = Number(getHeader(req, "content-length"));
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        sendJson(res, 413, { error: "Payload too large" });
        return;
      }

      let rawBody: Buffer;
      try {
        rawBody = await readLimitedBody(req, MAX_BODY_BYTES);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: "Payload too large" });
          return;
        }
        sendJson(res, 400, { error: "Invalid request body" });
        return;
      }

      const auth = verifyRequestSignature(
        activeSecrets,
        {
          method,
          pathname: rawUrl,
          timestampHeader: getHeader(req, TIMESTAMP_HEADER),
          nonceHeader: getHeader(req, NONCE_HEADER),
          signatureHeader: getHeader(req, SIGNATURE_HEADER),
          rawBody,
        },
        nowSeconds()
      );
      if (!auth.ok) {
        sendJson(res, auth.code, { error: auth.error });
        return;
      }

      // Durable atomic replay protection: reserve SHA-256(nonce) before running PBKDF2.
      let reserved: boolean;
      try {
        reserved = await replayStore.tryReserve(auth.nonce, nowSeconds() * 1000);
      } catch (err) {
        if (err instanceof ReplayStoreError) {
          sendJson(res, 503, { error: "Replay protection store unavailable" });
          return;
        }
        sendJson(res, 503, { error: "Replay protection store unavailable" });
        return;
      }
      if (!reserved) {
        sendJson(res, 409, { error: "Nonce already used" });
        return;
      }

      // Strict PBKDF2 budget applied AFTER signature + durable nonce checks so bad traffic cannot starve valid logins.
      if (!cryptoLimiter.allow()) {
        sendJson(res, 429, { error: "Rate limit exceeded" });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        const value: unknown = JSON.parse(rawBody.toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          sendJson(res, 400, { error: "JSON object required" });
          return;
        }
        parsed = value as Record<string, unknown>;
      } catch {
        sendJson(res, 400, { error: "Malformed JSON" });
        return;
      }

      const signOpts = {
        secret: auth.signingSecret,
        requestNonce: auth.nonce,
        nowSeconds: nowSeconds(),
      };

      if (rawUrl === "/v1/password/hash") {
        const password = typeof parsed.password === "string" ? parsed.password : "";
        if (password.length < MIN_HASH_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
          sendJson(res, 400, { error: "Invalid password length" }, signOpts);
          return;
        }
        const hash = await hashPassword(password, config.pepper);
        sendJson(res, 200, { hash }, signOpts);
        return;
      }

      const password = typeof parsed.password === "string" ? parsed.password : "";
      const hash = typeof parsed.hash === "string" ? parsed.hash : "";
      if (
        password.length === 0 ||
        password.length > MAX_PASSWORD_LENGTH ||
        hash.length === 0 ||
        hash.length > MAX_STORED_HASH_LENGTH
      ) {
        sendJson(res, 400, { error: "Invalid verify payload" }, signOpts);
        return;
      }

      const valid = await verifyPassword(password, hash, config.pepper);
      sendJson(res, 200, { valid }, signOpts);
    } catch {
      // Never log request bodies, passwords, hashes, signatures, nonces, or secrets.
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal verifier error" });
      } else {
        res.end();
      }
    }
  });

  server.requestTimeout = 5_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 5_000;

  return server;
}

const isDirectEntry =
  process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];

if (isDirectEntry) {
  const sharedSecret = process.env.VERIFIER_SHARED_SECRET || "";
  const previousSharedSecret = process.env.VERIFIER_SHARED_SECRET_PREVIOUS || undefined;
  const pepper = process.env.PASSWORD_PEPPER || undefined;
  const projectId = process.env.FIRESTORE_PROJECT_ID || "";
  const databaseId = process.env.FIRESTORE_DATABASE_ID || "";
  const collection = process.env.FIRESTORE_NONCE_COLLECTION || "nonces";
  const allowInMemoryDev = process.env.ALLOW_IN_MEMORY_REPLAY_FOR_LOCAL_DEV === "true";
  const maxRpm = Number(process.env.MAX_REQUESTS_PER_MINUTE || 60);
  const maxPreAuthRpm = Number(process.env.MAX_UNAUTH_REQUESTS_PER_MINUTE || 600);
  const port = Number(process.env.PORT || 8080);

  let replayStore: ReplayStore;
  if (projectId && databaseId) {
    replayStore = new FirestoreNonceStore({ projectId, databaseId, collection });
  } else if (allowInMemoryDev) {
    replayStore = new InMemoryNonceStore();
  } else {
    throw new Error(
      "FIRESTORE_PROJECT_ID and FIRESTORE_DATABASE_ID are required for durable replay protection."
    );
  }

  const server = createVerifierServer({
    sharedSecret,
    previousSharedSecret,
    pepper,
    replayStore,
    maxRequestsPerMinute: Number.isFinite(maxRpm) && maxRpm > 0 ? Math.floor(maxRpm) : 60,
    maxUnauthenticatedPerMinute:
      Number.isFinite(maxPreAuthRpm) && maxPreAuthRpm > 0 ? Math.floor(maxPreAuthRpm) : 600,
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`Password verifier listening on port ${port}`);
  });
}
