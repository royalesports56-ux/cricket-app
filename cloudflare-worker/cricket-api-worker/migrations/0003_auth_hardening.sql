-- Migration 0003: Additive Auth Hardening (IP-level login rate limiting)
-- Preserves 0001_initial_schema.sql and 0002_admin_auth_rbac.sql unchanged.
-- Review only — do NOT apply to production without explicit approval.

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  ip_hash TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_login_attempts_updated
  ON admin_login_attempts(updated_at);
