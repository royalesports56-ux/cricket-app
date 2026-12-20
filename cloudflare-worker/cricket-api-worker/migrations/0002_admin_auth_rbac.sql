-- Migration 0002: Additive Admin Authentication, Sessions, RBAC, Audit Logs & Control Tables
-- Preserves all four existing tables from 0001_initial_schema.sql unchanged:
--   matches, match_snapshots, commentary, collector_state
-- Review only — do NOT apply to production without explicit approval.

CREATE TABLE IF NOT EXISTS admin_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_permissions (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_role_permissions (
  role_id TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  PRIMARY KEY (role_id, permission_key),
  FOREIGN KEY (role_id) REFERENCES admin_roles(id),
  FOREIGN KEY (permission_key) REFERENCES admin_permissions(key)
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  password_changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES admin_roles(id)
);

CREATE TABLE IF NOT EXISTS admin_bootstrap_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  claimed_at TEXT NOT NULL,
  claimed_by_user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES admin_users(id)
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_user
  ON admin_sessions(user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_username TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON admin_audit_logs(created_at DESC);

-- Additive control tables kept separate from collector-owned tables
CREATE TABLE IF NOT EXISTS match_admin_controls (
  match_id TEXT PRIMARY KEY,
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('HIGH', 'NORMAL', 'LOW', 'PAUSED')),
  visibility_mode TEXT NOT NULL DEFAULT 'AUTO' CHECK (visibility_mode IN ('AUTO', 'VISIBLE', 'HIDDEN')),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS series_admin_controls (
  series_id TEXT PRIMARY KEY,
  visible_in_app INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_alerts (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_by TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed RBAC Roles
INSERT OR IGNORE INTO admin_roles (id, name, description) VALUES
  ('SUPER_ADMIN', 'Super Admin', 'Full access to operations, settings, audit logs, and admin account management.'),
  ('ADMIN', 'Admin', 'Operations, match controls, API/collector settings, and audit visibility.'),
  ('OPERATOR', 'Operator', 'Match priority, app visibility, manual refresh, and collector control.'),
  ('VIEWER', 'Viewer', 'Read-only access to dashboards, matches, metrics, and alerts.');

-- Seed Explicit Permissions
INSERT OR IGNORE INTO admin_permissions (key, description) VALUES
  ('dashboard.read', 'View summary dashboard and operational status'),
  ('matches.read', 'List and inspect matches'),
  ('matches.priority.write', 'Update match polling priority'),
  ('matches.visibility.write', 'Update match app visibility'),
  ('matches.refresh', 'Queue/record manual match refresh requests'),
  ('series.visibility.write', 'Update series app visibility'),
  ('collector.control', 'Pause, resume, or stop collector policy flag'),
  ('api.config.write', 'Update API policy settings'),
  ('metrics.read', 'View infrastructure and database metrics'),
  ('alerts.read', 'View operational alerts'),
  ('alerts.write', 'Mark operational alerts as read'),
  ('audit.read', 'View audit logs'),
  ('settings.read', 'View global settings'),
  ('settings.write', 'Modify global settings'),
  ('users.read', 'View admin users and roles'),
  ('users.manage', 'Create, update, or deactivate admin users');

-- Grant permissions to SUPER_ADMIN (all)
INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key)
  SELECT 'SUPER_ADMIN', key FROM admin_permissions;

-- Grant permissions to ADMIN
INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES
  ('ADMIN', 'dashboard.read'),
  ('ADMIN', 'matches.read'),
  ('ADMIN', 'matches.priority.write'),
  ('ADMIN', 'matches.visibility.write'),
  ('ADMIN', 'matches.refresh'),
  ('ADMIN', 'series.visibility.write'),
  ('ADMIN', 'collector.control'),
  ('ADMIN', 'api.config.write'),
  ('ADMIN', 'metrics.read'),
  ('ADMIN', 'alerts.read'),
  ('ADMIN', 'alerts.write'),
  ('ADMIN', 'audit.read'),
  ('ADMIN', 'settings.read'),
  ('ADMIN', 'settings.write'),
  ('ADMIN', 'users.read');

-- Grant permissions to OPERATOR
INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES
  ('OPERATOR', 'dashboard.read'),
  ('OPERATOR', 'matches.read'),
  ('OPERATOR', 'matches.priority.write'),
  ('OPERATOR', 'matches.visibility.write'),
  ('OPERATOR', 'matches.refresh'),
  ('OPERATOR', 'series.visibility.write'),
  ('OPERATOR', 'collector.control'),
  ('OPERATOR', 'alerts.read'),
  ('OPERATOR', 'alerts.write');

-- Grant permissions to VIEWER (read-only)
INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES
  ('VIEWER', 'dashboard.read'),
  ('VIEWER', 'matches.read'),
  ('VIEWER', 'metrics.read'),
  ('VIEWER', 'alerts.read'),
  ('VIEWER', 'settings.read');
