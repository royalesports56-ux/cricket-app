import type {
  AdminEnv,
  AdminRoleId,
  AuthenticatedAdmin,
  PermissionKey,
} from "./admin-types";

export const SESSION_COOKIE_NAME = "wicketly_admin_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
/**
 * Cloudflare Workers production runtime enforces a hard 100,000 iteration cap on Web Crypto PBKDF2
 * (throws NotSupportedError for >100,000 in deployed Workers even though local runtimes allow 600,000).
 * Iteration count is embedded in the stored hash format so it can be raised seamlessly if platform limits change.
 * Optional ADMIN_PASSWORD_PEPPER (HMAC-SHA256 pre-hash using a Worker secret) provides defense-in-depth.
 */
export const PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const KEY_BYTES = 32;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const MAX_IP_FAILED_ATTEMPTS = 20;
export const IP_WINDOW_MINUTES = 15;
export const CSRF_HEADER_NAME = "X-Requested-With";
export const CSRF_HEADER_VALUE = "WicketlyAdmin";

const USERNAME_PATTERN = /^[a-zA-Z0-9._@-]{3,64}$/;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,100}$/;
const SAFE_SETTING_KEY_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) {
    let dummy = 1;
    for (let i = 0; i < ab.length; i++) dummy |= ab[i] ^ (bb[i % (bb.length || 1)] || 0);
    return dummy === 0 && false;
  }
  return timingSafeEqualBytes(ab, bb);
}

export function validateUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!USERNAME_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function validatePassword(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length < MIN_PASSWORD_LENGTH || value.length > MAX_PASSWORD_LENGTH) return null;
  return value;
}

export function safeDecodePathId(rawSegment: string): string | null {
  try {
    const decoded = decodeURIComponent(rawSegment);
    if (!SAFE_ID_PATTERN.test(decoded) || decoded.includes("..")) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function isSafeSettingKey(key: string): boolean {
  return SAFE_SETTING_KEY_PATTERN.test(key) && !FORBIDDEN_KEYS.has(key);
}

async function applyPepper(password: string, pepper?: string): Promise<Uint8Array> {
  const raw = encoder.encode(password);
  if (!pepper) return raw;
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", hmacKey, raw);
  return new Uint8Array(mac);
}

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
  pepper?: string
): Promise<Uint8Array> {
  const material = await applyPepper(password, pepper);
  const baseKey = await crypto.subtle.importKey(
    "raw",
    material as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    baseKey,
    KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, pepper?: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS, pepper);
  const scheme = pepper ? "pbkdf2-hmac-sha256" : "pbkdf2-sha256";
  return `${scheme}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  pepper?: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4) return false;
  const scheme = parts[0];
  if (scheme !== "pbkdf2-sha256" && scheme !== "pbkdf2-hmac-sha256") return false;
  if (scheme === "pbkdf2-hmac-sha256" && !pepper) return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  try {
    const salt = fromBase64(parts[2]);
    const expected = fromBase64(parts[3]);
    if (salt.length < 8 || expected.length !== KEY_BYTES) return false;
    const actual = await derivePbkdf2(
      password,
      salt,
      iterations,
      scheme === "pbkdf2-hmac-sha256" ? pepper : undefined
    );
    return timingSafeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}

export async function hashSessionToken(rawToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(rawToken));
  return toHex(new Uint8Array(digest));
}

export async function hashClientIp(request: Request): Promise<string> {
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown";
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`ip:${ip}`));
  return toHex(new Uint8Array(digest));
}

export function generateOpaqueToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function getAllowedAdminOrigins(env: AdminEnv): Set<string> {
  const set = new Set<string>();
  const raw = env.ADMIN_ALLOWED_ORIGINS || "";
  for (const part of raw.split(",")) {
    const origin = part.trim();
    if (!origin) continue;
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        set.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origins
    }
  }
  return set;
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function buildAdminCorsHeaders(
  request: Request,
  env: AdminEnv
): Record<string, string> {
  const origin = request.headers.get("Origin");
  const base: Record<string, string> = {
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (!origin) return base;

  const allowed = getAllowedAdminOrigins(env);
  if (isSameOriginRequest(request) || allowed.has(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
    base["Access-Control-Allow-Credentials"] = "true";
    base["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    base["Access-Control-Allow-Headers"] = "Content-Type, Accept, X-Requested-With, X-Bootstrap-Token";
  }
  return base;
}

export function verifyCsrf(request: Request, env: AdminEnv): { ok: boolean; reason?: string } {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }

  const origin = request.headers.get("Origin");
  const allowed = getAllowedAdminOrigins(env);
  if (origin) {
    if (!isSameOriginRequest(request) && !allowed.has(origin)) {
      return { ok: false, reason: "Origin not permitted for admin mutations." };
    }
  } else {
    const fetchSite = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
    if (fetchSite === "cross-site") {
      return { ok: false, reason: "Cross-site mutation rejected." };
    }
  }

  const customHeader = request.headers.get(CSRF_HEADER_NAME);
  if (customHeader !== CSRF_HEADER_VALUE) {
    return { ok: false, reason: "Missing or invalid CSRF protection header." };
  }

  return { ok: true };
}

function getCookieSameSite(env: AdminEnv): string {
  const raw = (env.ADMIN_COOKIE_SAMESITE || "Lax").trim().toLowerCase();
  // Only allow SameSite=None when an explicit origin allowlist is configured
  if (raw === "none" && getAllowedAdminOrigins(env).size > 0) {
    return "None; Partitioned";
  }
  return "Lax";
}

export function buildSessionCookie(
  rawToken: string,
  env: AdminEnv,
  maxAgeSeconds = SESSION_TTL_SECONDS
): string {
  const sameSite = getCookieSameSite(env);
  return `${SESSION_COOKIE_NAME}=${rawToken}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=${sameSite}`;
}

export function buildClearSessionCookie(env: AdminEnv): string {
  const sameSite = getCookieSameSite(env);
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=${sameSite}`;
}

export function readSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      return value ? value : null;
    }
  }
  return null;
}

export async function createSession(
  env: AdminEnv,
  userId: string,
  userAgent: string | null
): Promise<{ rawToken: string; sessionId: string; expiresAt: string }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = await hashSessionToken(rawToken);
  const sessionId = generateId("sess");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

  await env.cricket_db
    .prepare(
      `INSERT INTO admin_sessions (id, user_id, token_hash, expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(sessionId, userId, tokenHash, expiresAt, userAgent ? userAgent.slice(0, 255) : null)
    .run();

  await env.cricket_db
    .prepare(`DELETE FROM admin_sessions WHERE expires_at <= ?`)
    .bind(new Date().toISOString())
    .run()
    .catch(() => {});

  return { rawToken, sessionId, expiresAt };
}

export async function revokeSessionByToken(
  env: AdminEnv,
  rawToken: string
): Promise<string | null> {
  const tokenHash = await hashSessionToken(rawToken);
  const row = await env.cricket_db
    .prepare(`SELECT id FROM admin_sessions WHERE token_hash = ? AND revoked_at IS NULL`)
    .bind(tokenHash)
    .first<{ id: string }>();
  if (!row) return null;
  await env.cricket_db
    .prepare(`UPDATE admin_sessions SET revoked_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), row.id)
    .run();
  return row.id;
}

export async function revokeAllUserSessions(
  env: AdminEnv,
  userId: string
): Promise<void> {
  await env.cricket_db
    .prepare(
      `UPDATE admin_sessions
       SET revoked_at = ?
       WHERE user_id = ? AND revoked_at IS NULL`
    )
    .bind(new Date().toISOString(), userId)
    .run();
}

export async function authenticateRequest(
  request: Request,
  env: AdminEnv
): Promise<AuthenticatedAdmin | null> {
  const rawToken = readSessionCookie(request);
  if (!rawToken) return null;

  const tokenHash = await hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.cricket_db
    .prepare(
      `SELECT s.id AS session_id,
              s.expires_at AS expires_at,
              s.revoked_at AS revoked_at,
              u.id AS user_id,
              u.username AS username,
              u.display_name AS display_name,
              u.role_id AS role_id,
              u.is_active AS is_active
       FROM admin_sessions s
       INNER JOIN admin_users u ON u.id = s.user_id
       WHERE s.token_hash = ?
       LIMIT 1`
    )
    .bind(tokenHash)
    .first<{
      session_id: string;
      expires_at: string;
      revoked_at: string | null;
      user_id: string;
      username: string;
      display_name: string;
      role_id: AdminRoleId;
      is_active: number;
    }>();

  if (!row || row.revoked_at !== null || row.is_active !== 1 || row.expires_at <= nowIso) {
    return null;
  }

  const permsResult = await env.cricket_db
    .prepare(`SELECT permission_key FROM admin_role_permissions WHERE role_id = ?`)
    .bind(row.role_id)
    .all<{ permission_key: PermissionKey }>();

  const permissions = new Set<PermissionKey>(
    (permsResult.results || []).map((r) => r.permission_key)
  );

  await env.cricket_db
    .prepare(`UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?`)
    .bind(nowIso, row.session_id)
    .run()
    .catch(() => {});

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    roleId: row.role_id,
    permissions,
    expiresAt: row.expires_at,
  };
}

export async function isIpRateLimited(env: AdminEnv, ipHash: string): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const row = await env.cricket_db
    .prepare(`SELECT locked_until FROM admin_login_attempts WHERE ip_hash = ? LIMIT 1`)
    .bind(ipHash)
    .first<{ locked_until: string | null }>();
  return Boolean(row?.locked_until && row.locked_until > nowIso);
}

export async function recordIpFailedAttempt(env: AdminEnv, ipHash: string): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const cutoffIso = new Date(now - IP_WINDOW_MINUTES * 60 * 1000).toISOString();
  const lockIso = new Date(now + LOCKOUT_MINUTES * 60 * 1000).toISOString();

  await env.cricket_db
    .prepare(
      `INSERT INTO admin_login_attempts (ip_hash, failed_count, window_start, locked_until, updated_at)
       VALUES (?, 1, ?, NULL, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         failed_count = CASE
           WHEN window_start < ? THEN 1
           ELSE failed_count + 1
         END,
         window_start = CASE
           WHEN window_start < ? THEN ?
           ELSE window_start
         END,
         locked_until = CASE
           WHEN window_start < ? THEN NULL
           WHEN failed_count + 1 >= ? THEN ?
           ELSE locked_until
         END,
         updated_at = ?`
    )
    .bind(
      ipHash,
      nowIso,
      nowIso,
      cutoffIso,
      cutoffIso,
      nowIso,
      cutoffIso,
      MAX_IP_FAILED_ATTEMPTS,
      lockIso,
      nowIso
    )
    .run();
}

export async function clearIpFailedAttempts(env: AdminEnv, ipHash: string): Promise<void> {
  await env.cricket_db
    .prepare(`DELETE FROM admin_login_attempts WHERE ip_hash = ?`)
    .bind(ipHash)
    .run()
    .catch(() => {});
}

export async function recordUserFailedAttemptAtomic(
  env: AdminEnv,
  userId: string
): Promise<{ locked: boolean; failedCount: number }> {
  const nowIso = new Date().toISOString();
  const lockIso = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString();

  const updated = await env.cricket_db
    .prepare(
      `UPDATE admin_users
       SET failed_login_count = failed_login_count + 1,
           locked_until = CASE
             WHEN failed_login_count + 1 >= ? THEN ?
             ELSE locked_until
           END,
           updated_at = ?
       WHERE id = ?
       RETURNING failed_login_count, locked_until`
    )
    .bind(MAX_FAILED_ATTEMPTS, lockIso, nowIso, userId)
    .first<{ failed_login_count: number; locked_until: string | null }>();

  return {
    locked: Boolean(updated?.locked_until && updated.locked_until > nowIso),
    failedCount: Number(updated?.failed_login_count || 0),
  };
}

export async function writeAuditLog(
  env: AdminEnv,
  entry: {
    actorUserId?: string | null;
    actorUsername?: string | null;
    action: string;
    target?: string | null;
    detail?: string | null;
  }
): Promise<void> {
  await env.cricket_db
    .prepare(
      `INSERT INTO admin_audit_logs (id, actor_user_id, actor_username, action, target, detail)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateId("aud"),
      entry.actorUserId ?? null,
      entry.actorUsername ?? null,
      entry.action,
      entry.target ?? null,
      entry.detail ?? null
    )
    .run();
}

export async function isBootstrapAvailable(env: AdminEnv): Promise<boolean> {
  const row = await env.cricket_db
    .prepare(`SELECT COUNT(*) AS cnt FROM admin_users`)
    .first<{ cnt: number }>();
  const lockRow = await env.cricket_db
    .prepare(`SELECT id FROM admin_bootstrap_state WHERE id = 1`)
    .first<{ id: number }>();
  return Number(row?.cnt || 0) === 0 && !lockRow;
}

export async function performDummyPasswordCheck(pepper?: string): Promise<void> {
  const dummySalt = new Uint8Array(SALT_BYTES);
  await derivePbkdf2("constant-time-dummy-password", dummySalt, PBKDF2_ITERATIONS, pepper);
}
