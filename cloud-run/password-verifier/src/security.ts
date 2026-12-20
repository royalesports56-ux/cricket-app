import { createHash, createHmac } from "node:crypto";
import { constantTimeEqualBytes } from "./crypto.js";

export const TIMESTAMP_HEADER = "x-verifier-timestamp";
export const NONCE_HEADER = "x-verifier-nonce";
export const SIGNATURE_HEADER = "x-verifier-signature";
export const MAX_CLOCK_SKEW_SECONDS = 30;
export const NONCE_CACHE_TTL_MS = (MAX_CLOCK_SKEW_SECONDS * 2 + 5) * 1000; // 65s
export const MAX_NONCE_CACHE_ENTRIES = 10_000;
export const MIN_SHARED_SECRET_LENGTH = 32;
export const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const HEX_SIG_PATTERN = /^[a-f0-9]{64}$/;

export function sha256Hex(bytes: Buffer | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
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

export function signHmacHex(secret: string, canonical: string): string {
  return createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(Buffer.from(canonical, "utf8"))
    .digest("hex");
}

export function verifyHexSignature(
  secret: string,
  canonical: string,
  providedSignature: string
): boolean {
  const normalized = providedSignature.trim().toLowerCase();
  if (!HEX_SIG_PATTERN.test(normalized)) return false;
  const expected = signHmacHex(secret, canonical);
  return constantTimeEqualBytes(Buffer.from(expected, "utf8"), Buffer.from(normalized, "utf8"));
}

/**
 * Rejects duplicate occurrences of security-sensitive HTTP headers in Node's rawHeaders
 * so ambiguous multi-value headers cannot bypass HMAC validation.
 */
export function hasDuplicateHeader(rawHeaders: string[], targetNames: ReadonlySet<string>): boolean {
  const seen = new Set<string>();
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i].toLowerCase();
    if (!targetNames.has(name)) continue;
    if (seen.has(name)) return true;
    seen.add(name);
  }
  return false;
}

export interface RequestAuthInput {
  method: string;
  pathname: string;
  timestampHeader: string | undefined;
  nonceHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: Buffer;
}

export function verifyRequestSignature(
  secrets: string[],
  input: RequestAuthInput,
  nowSeconds = Math.floor(Date.now() / 1000)
):
  | { ok: true; nonce: string; timestamp: string; signingSecret: string }
  | { ok: false; code: number; error: string } {
  const tsRaw = (input.timestampHeader || "").trim();
  const nonce = (input.nonceHeader || "").trim();
  const sig = (input.signatureHeader || "").trim();

  if (!/^\d{10,12}$/.test(tsRaw)) {
    return { ok: false, code: 401, error: "Invalid or missing timestamp." };
  }
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, code: 401, error: "Request timestamp outside allowed window." };
  }
  if (!NONCE_PATTERN.test(nonce)) {
    return { ok: false, code: 401, error: "Invalid or missing nonce." };
  }
  if (!sig) {
    return { ok: false, code: 401, error: "Missing signature." };
  }

  const canonical = buildCanonicalRequest(
    input.method,
    input.pathname,
    tsRaw,
    nonce,
    sha256Hex(input.rawBody)
  );

  // Evaluate every configured secret (current + optional previous) without short-circuiting.
  let matchedSecret: string | null = null;
  for (const candidate of secrets) {
    if (verifyHexSignature(candidate, canonical, sig) && matchedSecret === null) {
      matchedSecret = candidate;
    }
  }

  if (matchedSecret === null) {
    return { ok: false, code: 403, error: "Invalid request signature." };
  }

  return { ok: true, nonce, timestamp: tsRaw, signingSecret: matchedSecret };
}

/**
 * Bounded in-memory TTL cache preventing direct nonce replay on the SAME container instance
 * within the timestamp skew window. Does NOT provide cross-instance replay protection when
 * Cloud Run scales beyond max-instances=1 or across container restarts.
 */
export class InstanceNonceCache {
  private readonly entries = new Map<string, number>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs = NONCE_CACHE_TTL_MS, maxEntries = MAX_NONCE_CACHE_ENTRIES) {
    this.ttlMs = Math.max(1_000, ttlMs);
    this.maxEntries = Math.max(16, maxEntries);
  }

  tryReserve(nonce: string, nowMs = Date.now()): boolean {
    for (const [k, exp] of this.entries) {
      if (exp <= nowMs) {
        this.entries.delete(k);
      } else {
        break; // Map preserves insertion order; entries share identical TTL
      }
    }

    if (this.entries.has(nonce)) {
      return false;
    }

    if (this.entries.size >= this.maxEntries) {
      // Fail closed rather than evicting live nonces and reopening a replay window.
      return false;
    }

    this.entries.set(nonce, nowMs + this.ttlMs);
    return true;
  }
}

/**
 * Best-effort per-instance sliding window limiter.
 * Global rate limiting is enforced in the Worker via D1 (`admin_login_attempts`)
 * and Cloud Run scaling caps.
 */
export class InstanceRateLimiter {
  private readonly timestamps: number[] = [];
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests = 60, windowMs = 60_000) {
    this.maxRequests = Math.max(1, maxRequests);
    this.windowMs = Math.max(1_000, windowMs);
  }

  allow(nowMs = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxRequests) {
      return false;
    }
    this.timestamps.push(nowMs);
    return true;
  }
}
