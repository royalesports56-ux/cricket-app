export interface AdminEnv {
  cricket_db: D1Database;
  /** Optional secret set via `wrangler secret put ADMIN_BOOTSTRAP_TOKEN` to guard one-time Super Admin bootstrap. */
  ADMIN_BOOTSTRAP_TOKEN?: string;
  /** Explicit opt-in for tokenless bootstrap ONLY in isolated local dev/test when no token is configured. Never set in production. */
  ALLOW_FIRST_RUN_BOOTSTRAP?: string;
  /** Comma-separated allowlist of exact HTTPS origins permitted to call /admin-api/* with credentials. */
  ADMIN_ALLOWED_ORIGINS?: string;
  /** Optional cookie SameSite override: 'Lax' (default, same-origin) or 'None' (requires Secure + explicit ADMIN_ALLOWED_ORIGINS). */
  ADMIN_COOKIE_SAMESITE?: string;
  /** Optional server-side HMAC pepper secret set via `wrangler secret put ADMIN_PASSWORD_PEPPER`. */
  ADMIN_PASSWORD_PEPPER?: string;
  /** Set to 'remote' in Workers Free production to require the external Cloud Run password verifier (fail closed, no local PBKDF2 fallback). */
  AUTH_CRYPTO_MODE?: string;
  /** Base HTTPS URL of the stateless Cloud Run password verifier (no trailing path/query). */
  PASSWORD_VERIFIER_URL?: string;
  /** Shared HMAC-SHA256 secret (min 32 chars) set via `wrangler secret put PASSWORD_VERIFIER_SECRET`. */
  PASSWORD_VERIFIER_SECRET?: string;
  /** Optional verifier HTTP timeout in milliseconds (clamped 500..8000, default 5000). */
  PASSWORD_VERIFIER_TIMEOUT_MS?: string;
  /** Optional Cloudflare `federated_credentials` GCP binding (keyless ID-token fetch scoped to private Cloud Run target_url). */
  PASSWORD_VERIFIER_GCP?: { fetch: typeof fetch };
}

export type AdminRoleId = "SUPER_ADMIN" | "ADMIN" | "OPERATOR" | "VIEWER";

export type PermissionKey =
  | "dashboard.read"
  | "matches.read"
  | "matches.priority.write"
  | "matches.visibility.write"
  | "matches.refresh"
  | "series.visibility.write"
  | "collector.control"
  | "api.config.write"
  | "metrics.read"
  | "alerts.read"
  | "alerts.write"
  | "audit.read"
  | "settings.read"
  | "settings.write"
  | "users.read"
  | "users.manage";

export interface AuthenticatedAdmin {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
  roleId: AdminRoleId;
  permissions: Set<PermissionKey>;
  expiresAt: string;
}
