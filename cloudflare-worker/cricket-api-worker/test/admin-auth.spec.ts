import { beforeAll, describe, expect, it } from "vitest";
import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import worker from "../src";
import { hashSessionToken, CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from "../src/admin-auth";
import type { AdminEnv } from "../src/admin-types";

const BOOTSTRAP_TOKEN = "test-bootstrap-secret-token-value";
const SUPER_PASS = "StrongSuperPass!2026";
const VIEWER_PASS = "StrongViewerPass!2026";
const NEXT_PASS = "EvenStrongerPass!2027";

const testEnv = {
  ...env,
  ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
} as AdminEnv;

async function applySqlScript(sql: string) {
  const statements = sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.split("\n").every((line) => line.trim().startsWith("--") || !line.trim()));
  for (const stmt of statements) {
    await env.cricket_db.prepare(stmt).run();
  }
}

async function callWorker(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string;
    csrf?: boolean;
    bootstrapToken?: string;
    envOverride?: Partial<AdminEnv>;
  } = {}
) {
  const headers = new Headers();
  if (options.csrf !== false && options.method && options.method !== "GET" && options.method !== "OPTIONS") {
    headers.set(CSRF_HEADER_NAME, CSRF_HEADER_VALUE);
  }
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.origin) headers.set("Origin", options.origin);
  if (options.bootstrapToken) headers.set("X-Bootstrap-Token", options.bootstrapToken);
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://worker.example.test${path}`, {
      method: options.method || "GET",
      headers,
      body,
    }),
    { ...testEnv, ...options.envOverride },
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function extractCookiePair(setCookie: string | null): string {
  expect(setCookie).toBeTruthy();
  return String(setCookie).split(";")[0];
}

beforeAll(async () => {
  await applySqlScript(`
    CREATE TABLE IF NOT EXISTS matches (
      match_id TEXT PRIMARY KEY,
      title TEXT,
      teams_json TEXT,
      team_details_json TEXT,
      status TEXT,
      state TEXT,
      start_time TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS match_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS commentary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS collector_state (
      collector_name TEXT PRIMARY KEY,
      last_run TEXT,
      last_success TEXT,
      last_error TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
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
      PRIMARY KEY (role_id, permission_key)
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
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_username TEXT,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_login_attempts (
      ip_hash TEXT PRIMARY KEY,
      failed_count INTEGER NOT NULL DEFAULT 0,
      window_start TEXT NOT NULL,
      locked_until TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS match_admin_controls (
      match_id TEXT PRIMARY KEY,
      priority TEXT NOT NULL DEFAULT 'NORMAL',
      visibility_mode TEXT NOT NULL DEFAULT 'AUTO',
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
      severity TEXT NOT NULL DEFAULT 'info',
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      read_by TEXT,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT OR IGNORE INTO admin_roles (id, name) VALUES
      ('SUPER_ADMIN', 'Super Admin'),
      ('ADMIN', 'Admin'),
      ('OPERATOR', 'Operator'),
      ('VIEWER', 'Viewer');
    INSERT OR IGNORE INTO admin_permissions (key, description) VALUES
      ('dashboard.read', 'read'), ('matches.read', 'read'),
      ('matches.priority.write', 'write'), ('matches.visibility.write', 'write'),
      ('matches.refresh', 'write'), ('series.visibility.write', 'write'),
      ('collector.control', 'write'), ('api.config.write', 'write'),
      ('metrics.read', 'read'), ('alerts.read', 'read'),
      ('alerts.write', 'write'), ('audit.read', 'read'),
      ('settings.read', 'read'), ('settings.write', 'write'),
      ('users.read', 'read'), ('users.manage', 'write');
    INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key)
      SELECT 'SUPER_ADMIN', key FROM admin_permissions;
    INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES
      ('VIEWER', 'dashboard.read'), ('VIEWER', 'matches.read'),
      ('VIEWER', 'metrics.read'), ('VIEWER', 'alerts.read'), ('VIEWER', 'settings.read');
    INSERT OR REPLACE INTO matches (match_id, title, status) VALUES ('m1', 'India vs Australia', 'Live');
  `);
});

describe("Admin Auth, Session Cookies, CSRF, and RBAC", () => {
  let superCookie = "";
  let viewerCookie = "";

  it("blocks unauthenticated access to protected routes", async () => {
    const res = await callWorker("/admin-api/summary");
    expect(res.status).toBe(401);
  });

  it("enforces bootstrap token and blocks unauthorized bootstrap", async () => {
    const bad = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: "wrong-token",
      body: { username: "owner", password: SUPER_PASS },
    });
    expect(bad.status).toBe(403);
  });

  it("blocks mutations missing CSRF header or from foreign Origin", async () => {
    const noCsrf = await callWorker("/admin-api/auth/login", {
      method: "POST",
      csrf: false,
      body: { username: "owner", password: SUPER_PASS },
    });
    expect(noCsrf.status).toBe(403);

    const badOrigin = await callWorker("/admin-api/auth/login", {
      method: "POST",
      origin: "https://evil.example",
      body: { username: "owner", password: SUPER_PASS },
    });
    expect(badOrigin.status).toBe(403);
  });

  it("bootstraps initial SUPER_ADMIN once with PBKDF2 hash and HttpOnly Secure SameSite cookie", async () => {
    const res = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "owner", displayName: "Site Owner", password: SUPER_PASS },
    });
    expect(res.status).toBe(201);

    const setCookie = res.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    superCookie = extractCookiePair(setCookie);

    const rawToken = superCookie.split("=")[1];
    const tokenHash = await hashSessionToken(rawToken);
    const storedSess = await env.cricket_db
      .prepare(`SELECT token_hash FROM admin_sessions WHERE token_hash = ?`)
      .bind(tokenHash)
      .first<{ token_hash: string }>();
    expect(storedSess?.token_hash).toBe(tokenHash);

    const storedUser = await env.cricket_db
      .prepare(`SELECT password_hash FROM admin_users WHERE username = 'owner'`)
      .first<{ password_hash: string }>();
    expect(storedUser?.password_hash.startsWith("pbkdf2-sha256$100000$")).toBe(true);
    expect(storedUser?.password_hash).not.toContain(SUPER_PASS);

    const second = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "attacker", password: SUPER_PASS },
    });
    expect(second.status).toBe(409);
  });

  it("allows SUPER_ADMIN to update priority, create VIEWER, and read audit logs", async () => {
    const prio = await callWorker("/admin-api/matches/m1/priority", {
      method: "PATCH",
      cookie: superCookie,
      body: { priority: "HIGH" },
    });
    expect(prio.status).toBe(200);

    const createViewer = await callWorker("/admin-api/users", {
      method: "POST",
      cookie: superCookie,
      body: { username: "viewer1", displayName: "Read Only", password: VIEWER_PASS, roleId: "VIEWER" },
    });
    expect(createViewer.status).toBe(201);

    const audit = await callWorker("/admin-api/audit-logs", { cookie: superCookie });
    expect(audit.status).toBe(200);
    const auditBody = (await audit.json()) as { data: { logs: Array<{ action: string }> } };
    expect(auditBody.data.logs.some((l) => l.action === "match.priority.update")).toBe(true);
  });

  it("enforces RBAC: VIEWER can read summary but cannot mutate priority or manage users", async () => {
    const login = await callWorker("/admin-api/auth/login", {
      method: "POST",
      body: { username: "viewer1", password: VIEWER_PASS },
    });
    expect(login.status).toBe(200);
    viewerCookie = extractCookiePair(login.headers.get("Set-Cookie"));

    const sum = await callWorker("/admin-api/summary", { cookie: viewerCookie });
    expect(sum.status).toBe(200);

    const deniedPrio = await callWorker("/admin-api/matches/m1/priority", {
      method: "PATCH",
      cookie: viewerCookie,
      body: { priority: "LOW" },
    });
    expect(deniedPrio.status).toBe(403);

    const deniedUsers = await callWorker("/admin-api/users", {
      method: "POST",
      cookie: viewerCookie,
      body: { username: "evil2", password: VIEWER_PASS, roleId: "SUPER_ADMIN" },
    });
    expect(deniedUsers.status).toBe(403);
  });

  it("rejects wrong passwords and expired sessions, and revokes session on logout", async () => {
    const badLogin = await callWorker("/admin-api/auth/login", {
      method: "POST",
      body: { username: "viewer1", password: "WrongPassword123!" },
    });
    expect(badLogin.status).toBe(401);

    const expiredHash = await hashSessionToken("expired-token");
    await env.cricket_db
      .prepare(`INSERT INTO admin_sessions (id, user_id, token_hash, expires_at) SELECT 'exp1', id, ?, '2000-01-01T00:00:00.000Z' FROM admin_users WHERE username = 'viewer1'`)
      .bind(expiredHash)
      .run();
    const expiredRes = await callWorker("/admin-api/summary", {
      cookie: "wicketly_admin_session=expired-token",
    });
    expect(expiredRes.status).toBe(401);

    const pwChange = await callWorker("/admin-api/auth/password", {
      method: "POST",
      cookie: viewerCookie,
      body: { currentPassword: VIEWER_PASS, newPassword: NEXT_PASS },
    });
    expect(pwChange.status).toBe(200);

    const logout = await callWorker("/admin-api/auth/logout", {
      method: "POST",
      cookie: viewerCookie,
      body: {},
    });
    expect(logout.status).toBe(200);
    expect(logout.headers.get("Set-Cookie")).toContain("Max-Age=0");

    const afterLogout = await callWorker("/admin-api/summary", { cookie: viewerCookie });
    expect(afterLogout.status).toBe(401);
  });
});
