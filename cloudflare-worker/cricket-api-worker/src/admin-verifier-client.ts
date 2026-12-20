import { generateOpaqueToken, timingSafeEqualString } from "./admin-auth";
import type { AdminEnv } from "./admin-types";

export const VERIFIER_TIMESTAMP_HEADER = "X-Verifier-Timestamp";
export const VERIFIER_NONCE_HEADER = "X-Verifier-Nonce";
export const VERIFIER_SIGNATURE_HEADER = "X-Verifier-Signature";
export const MAX_CLOCK_SKEW_SECONDS = 30;
export const NONCE_TTL_SECONDS = 120;
export const MIN_VERIFIER_SECRET_LENGTH = 32;
export const MAX_VERIFIER_RESPONSE_BYTES = 4096;
export const DEFAULT_VERIFIER_TIMEOUT_MS = 5000;

const encoder = new TextEncoder();

export class VerifierUnavailableError extends Error {
  constructor(message = "Authentication verification service is temporarily unavailable.") {
    super(message);
    this.name = "VerifierUnavailableError";
  }
}

export function isRemoteVerifierRequired(env: AdminEnv): boolean {
  const mode = (env.AUTH_CRYPTO_MODE || "").trim().toLowerCase();
  if (mode === "remote") return true;
  return Boolean((env.PASSWORD_VERIFIER_URL || "").trim());
}

function getValidatedVerifierConfig(env: AdminEnv): {
  baseUrl: string;
  secret: string;
  timeoutMs: number;
} {
  const rawUrl = (env.PASSWORD_VERIFIER_URL || "").trim();
  const secret = env.PASSWORD_VERIFIER_SECRET || "";

  if (!rawUrl || secret.length < MIN_VERIFIER_SECRET_LENGTH) {
    throw new VerifierUnavailableError();
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new VerifierUnavailableError();
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.pathname !== "/" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    rawUrl.includes("?") ||
    rawUrl.includes("#")
  ) {
    throw new VerifierUnavailableError();
  }

  const rawTimeout = Number(env.PASSWORD_VERIFIER_TIMEOUT_MS || DEFAULT_VERIFIER_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(8000, Math.max(500, Math.floor(rawTimeout)))
    : DEFAULT_VERIFIER_TIMEOUT_MS;

  return {
    baseUrl: parsed.origin,
    secret,
    timeoutMs,
  };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return toHex(new Uint8Array(digest));
}

export function buildCanonicalRequest(
  method: string,
  pathname: string,
  timestamp: string,
  nonce: string,
  bodyDigestHex: string
): string {
  return `${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${bodyDigestHex}`;
}

export function buildCanonicalResponse(
  requestNonce: string,
  timestamp: string,
  statusCode: number,
  bodyDigestHex: string
): string {
  return `${requestNonce}\n${timestamp}\n${statusCode}\n${bodyDigestHex}`;
}

export async function signHmacHex(secret: string, canonical: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(canonical));
  return toHex(new Uint8Array(mac));
}

/**
 * Reserves a unique single-use nonce in D1 prior to invoking the stateless verifier.
 * Prevents replay within the Worker's authoritative database layer.
 */
export async function reserveVerifierNonce(
  env: AdminEnv,
  nonce: string,
  purpose: "hash" | "verify" | "dummy"
): Promise<void> {
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + NONCE_TTL_SECONDS * 1000).toISOString();

  await env.cricket_db
    .prepare(
      `INSERT INTO auth_verifier_nonces (nonce, purpose, created_at, expires_at)
       VALUES (?, ?, ?, ?)`
    )
    .bind(nonce, purpose, createdAt, expiresAt)
    .run();

  // Best-effort cleanup of expired nonces without failing the active request.
  await env.cricket_db
    .prepare(`DELETE FROM auth_verifier_nonces WHERE expires_at <= ?`)
    .bind(createdAt)
    .run()
    .catch(() => {});
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new VerifierUnavailableError();
  }
  const text = await response.text();
  if (encoder.encode(text).byteLength > maxBytes) {
    throw new VerifierUnavailableError();
  }
  return text;
}

async function callVerifier(
  env: AdminEnv,
  pathname: "/v1/password/hash" | "/v1/password/verify",
  purpose: "hash" | "verify" | "dummy",
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { baseUrl, secret, timeoutMs } = getValidatedVerifierConfig(env);
  const method = "POST";
  const bodyText = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = generateOpaqueToken(18); // 24-char URL-safe CSPRNG nonce

  try {
    await reserveVerifierNonce(env, nonce, purpose);
  } catch {
    throw new VerifierUnavailableError();
  }

  const bodyDigest = await sha256Hex(bodyText);
  const canonicalReq = buildCanonicalRequest(method, pathname, timestamp, nonce, bodyDigest);
  const signature = await signHmacHex(secret, canonicalReq);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const transportFetch = env.PASSWORD_VERIFIER_GCP
    ? env.PASSWORD_VERIFIER_GCP.fetch.bind(env.PASSWORD_VERIFIER_GCP)
    : fetch;

  let response: Response;
  try {
    response = await transportFetch(`${baseUrl}${pathname}`, {
      method,
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        [VERIFIER_TIMESTAMP_HEADER]: timestamp,
        [VERIFIER_NONCE_HEADER]: nonce,
        [VERIFIER_SIGNATURE_HEADER]: signature,
      },
      body: bodyText,
      signal: controller.signal,
    });
  } catch {
    throw new VerifierUnavailableError();
  } finally {
    clearTimeout(timer);
  }

  if (response.status !== 200) {
    throw new VerifierUnavailableError();
  }

  const respText = await readBoundedText(response, MAX_VERIFIER_RESPONSE_BYTES);
  const respTs = (response.headers.get(VERIFIER_TIMESTAMP_HEADER) || "").trim();
  const respSig = (response.headers.get(VERIFIER_SIGNATURE_HEADER) || "").trim().toLowerCase();

  if (!/^\d{10,12}$/.test(respTs) || !/^[a-f0-9]{64}$/.test(respSig)) {
    throw new VerifierUnavailableError();
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(respTs)) > MAX_CLOCK_SKEW_SECONDS) {
    throw new VerifierUnavailableError();
  }

  const respCanonical = buildCanonicalResponse(
    nonce,
    respTs,
    response.status,
    await sha256Hex(respText)
  );
  const expectedRespSig = await signHmacHex(secret, respCanonical);
  if (!timingSafeEqualString(expectedRespSig, respSig)) {
    throw new VerifierUnavailableError();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(respText);
  } catch {
    throw new VerifierUnavailableError();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new VerifierUnavailableError();
  }
  return parsed as Record<string, unknown>;
}

export async function remoteHashPassword(env: AdminEnv, password: string): Promise<string> {
  const data = await callVerifier(env, "/v1/password/hash", "hash", { password });
  if (typeof data.hash !== "string" || !data.hash.startsWith("pbkdf2-")) {
    throw new VerifierUnavailableError();
  }
  return data.hash;
}

export async function remoteVerifyPassword(
  env: AdminEnv,
  password: string,
  hash: string
): Promise<boolean> {
  const data = await callVerifier(env, "/v1/password/verify", "verify", { password, hash });
  if (typeof data.valid !== "boolean") {
    throw new VerifierUnavailableError();
  }
  return data.valid;
}

// Well-formed dummy PBKDF2 hash used so unknown usernames still traverse the verifier path consistently.
const DUMMY_PBKDF2_HASH =
  "pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export async function remoteDummyPasswordCheck(env: AdminEnv): Promise<void> {
  await callVerifier(env, "/v1/password/verify", "dummy", {
    password: "constant-time-dummy-password",
    hash: DUMMY_PBKDF2_HASH,
  });
}
