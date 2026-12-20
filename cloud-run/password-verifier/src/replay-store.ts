import { createHash } from "node:crypto";
import { InstanceNonceCache, NONCE_CACHE_TTL_MS } from "./security.js";

export class ReplayStoreError extends Error {
  constructor(message = "Replay protection store unavailable") {
    super(message);
    this.name = "ReplayStoreError";
  }
}

export interface ReplayStore {
  /**
   * Atomically reserves a nonce.
   * - Returns `true` if newly reserved (proceed with request).
   * - Returns `false` if duplicate/already used (reject with 409 Conflict).
   * - Throws `ReplayStoreError` if durable store is unavailable (reject with 503 fail-closed).
   */
  tryReserve(nonce: string, nowMs?: number): Promise<boolean>;
}

export function hashNonceSha256(nonce: string): string {
  return createHash("sha256").update(Buffer.from(nonce, "utf8")).digest("hex");
}

export interface FirestoreNonceStoreConfig {
  projectId: string;
  databaseId: string;
  collection?: string;
  ttlMs?: number;
  timeoutMs?: number;
  maxCleanupPerCall?: number;
  /** Override Firestore API origin for local testing only. Defaults to https://firestore.googleapis.com. */
  apiOrigin?: string;
  /** Override token retrieval for local testing only. Defaults to Cloud Run Metadata Server. */
  getAccessToken?: () => Promise<string>;
  /** Override fetch implementation for local testing only. */
  fetchImpl?: typeof fetch;
}

const DEFAULT_FIRESTORE_ORIGIN = "https://firestore.googleapis.com";
const DEFAULT_METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/datastore";
const PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,29}$/;
const DATABASE_ID_PATTERN = /^(?:\(default\)|[a-z][a-z0-9-]{3,62})$/;
const COLLECTION_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

interface CachedToken {
  value: string;
  expiresAtMs: number;
}

/**
 * Durable, atomic replay-prevention store backed by a dedicated Firestore Standard database.
 * - Stores ONLY SHA-256(nonce) as the document ID plus `createdAt` / `expiresAt` timestamps.
 * - Uses Firestore REST `createDocument` (fails with HTTP 409 ALREADY_EXISTS on duplicate).
 * - Uses bounded lazy cleanup (`runQuery` + `DELETE`) to avoid paid Firestore TTL deletes.
 * - Zero npm dependencies; authenticates via Cloud Run's built-in Metadata Server (ADC).
 */
export class FirestoreNonceStore implements ReplayStore {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly collection: string;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly maxCleanupPerCall: number;
  private readonly apiOrigin: string;
  private readonly fetchImpl: typeof fetch;
  private readonly tokenProvider?: () => Promise<string>;
  private cachedToken: CachedToken | null = null;
  private cleanupInFlight = false;

  constructor(config: FirestoreNonceStoreConfig) {
    if (!PROJECT_ID_PATTERN.test(config.projectId)) {
      throw new Error("Invalid FIRESTORE_PROJECT_ID.");
    }
    if (!DATABASE_ID_PATTERN.test(config.databaseId)) {
      throw new Error("Invalid FIRESTORE_DATABASE_ID.");
    }
    const collection = config.collection ?? "nonces";
    if (!COLLECTION_PATTERN.test(collection)) {
      throw new Error("Invalid Firestore collection name.");
    }

    this.projectId = config.projectId;
    this.databaseId = config.databaseId;
    this.collection = collection;
    this.ttlMs = Math.max(10_000, config.ttlMs ?? NONCE_CACHE_TTL_MS);
    this.timeoutMs = Math.min(4_000, Math.max(500, config.timeoutMs ?? 2_000));
    this.maxCleanupPerCall = Math.min(25, Math.max(0, config.maxCleanupPerCall ?? 10));
    this.apiOrigin = (config.apiOrigin ?? DEFAULT_FIRESTORE_ORIGIN).replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.tokenProvider = config.getAccessToken;
  }

  private get dbRoot(): string {
    return `${this.apiOrigin}/v1/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.databaseId)}/documents`;
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, redirect: "error", signal: controller.signal });
    } catch {
      throw new ReplayStoreError();
    } finally {
      clearTimeout(timer);
    }
  }

  private async getToken(): Promise<string> {
    if (this.tokenProvider) {
      try {
        const tok = await this.tokenProvider();
        if (!tok) throw new ReplayStoreError();
        return tok;
      } catch {
        throw new ReplayStoreError();
      }
    }

    const nowMs = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAtMs - 60_000 > nowMs) {
      return this.cachedToken.value;
    }

    const res = await this.fetchWithTimeout(DEFAULT_METADATA_TOKEN_URL, {
      method: "GET",
      headers: { "Metadata-Flavor": "Google" },
    });
    if (res.status !== 200) {
      throw new ReplayStoreError();
    }

    let data: { access_token?: unknown; expires_in?: unknown };
    try {
      data = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    } catch {
      throw new ReplayStoreError();
    }
    if (typeof data.access_token !== "string" || !data.access_token) {
      throw new ReplayStoreError();
    }
    const expiresInSec =
      typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 300;
    this.cachedToken = {
      value: data.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };
    return this.cachedToken.value;
  }

  async tryReserve(nonce: string, nowMs = Date.now()): Promise<boolean> {
    const docId = hashNonceSha256(nonce);
    const token = await this.getToken();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + this.ttlMs).toISOString();

    const url = `${this.dbRoot}/${encodeURIComponent(this.collection)}?documentId=${docId}`;
    const res = await this.fetchWithTimeout(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        fields: {
          createdAt: { timestampValue: createdAt },
          expiresAt: { timestampValue: expiresAt },
        },
      }),
    });

    if (res.status === 409) {
      let body: { error?: { status?: unknown } } | null = null;
      try {
        body = (await res.json()) as { error?: { status?: unknown } } | null;
      } catch {
        throw new ReplayStoreError();
      }
      if (body && typeof body === "object" && body.error?.status === "ALREADY_EXISTS") {
        return false;
      }
      throw new ReplayStoreError();
    }
    if (res.status !== 200) {
      throw new ReplayStoreError();
    }

    // Best-effort bounded cleanup of expired nonce documents (avoids paid TTL deletes).
    if (this.maxCleanupPerCall > 0 && !this.cleanupInFlight) {
      void this.cleanupExpired(token, createdAt).catch(() => {});
    }

    return true;
  }

  /**
   * Explicitly deletes up to `maxCleanupPerCall` expired nonce docs.
   * Safe to invoke directly in tests or scheduled maintenance.
   */
  async cleanupExpired(providedToken?: string, nowIso = new Date().toISOString()): Promise<number> {
    if (this.maxCleanupPerCall <= 0) return 0;
    this.cleanupInFlight = true;
    try {
      const token = providedToken ?? (await this.getToken());
      const queryRes = await this.fetchWithTimeout(`${this.dbRoot}:runQuery`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: this.collection }],
            where: {
              fieldFilter: {
                field: { fieldPath: "expiresAt" },
                op: "LESS_THAN",
                value: { timestampValue: nowIso },
              },
            },
            orderBy: [{ field: { fieldPath: "expiresAt" }, direction: "ASCENDING" }],
            limit: this.maxCleanupPerCall,
          },
        }),
      });
      if (queryRes.status !== 200) return 0;

      const rows = (await queryRes.json()) as Array<{
        document?: { name?: string; updateTime?: string };
      }>;
      const expectedPrefix = `projects/${this.projectId}/databases/${this.databaseId}/documents/${this.collection}/`;
      let deleted = 0;
      for (const row of rows) {
        const docName = row?.document?.name;
        const updateTime = row?.document?.updateTime;
        if (!docName || !docName.startsWith(expectedPrefix)) {
          continue;
        }
        const docId = docName.slice(expectedPrefix.length);
        if (!/^[a-f0-9]{64}$/.test(docId)) {
          continue;
        }
        // Refuse unguarded DELETEs: require updateTime precondition so stale cleanup
        // can never delete a concurrently modified or newly reserved document.
        if (typeof updateTime !== "string" || !updateTime) {
          continue;
        }
        const deleteUrl = `${this.apiOrigin}/v1/${docName}?currentDocument.updateTime=${encodeURIComponent(updateTime)}`;
        const delRes = await this.fetchWithTimeout(deleteUrl, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null);
        // 200 = deleted; 404 = already deleted; 400/412 = precondition failed (doc changed/re-reserved).
        if (delRes && delRes.status === 200) {
          deleted++;
        }
      }
      return deleted;
    } finally {
      this.cleanupInFlight = false;
    }
  }
}

/**
 * In-memory replay store strictly for isolated unit tests and explicit local dev opt-in.
 * NOT safe for production Cloud Run deployments (lost on restart / not shared across instances).
 */
export class InMemoryNonceStore implements ReplayStore {
  private readonly cache: InstanceNonceCache;

  constructor(ttlMs = NONCE_CACHE_TTL_MS) {
    this.cache = new InstanceNonceCache(ttlMs);
  }

  async tryReserve(nonce: string, nowMs = Date.now()): Promise<boolean> {
    return this.cache.tryReserve(nonce, nowMs);
  }
}
