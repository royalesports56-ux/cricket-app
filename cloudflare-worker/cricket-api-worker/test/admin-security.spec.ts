import { beforeAll, describe, expect, it } from "vitest";
import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import worker from "../src";
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE, hashSessionToken } from "../src/admin-auth";
import type { AdminEnv } from "../src/admin-types";

const BOOTSTRAP_TOKEN = "sec-test-bootstrap-token-987654";
const PEPPER = "sec-test-server-pepper-value";
const SUPER_PASS = "SecSuperAdminPass!2026";
const SECOND_PASS = "SecRotatedAdminPass!2027";
const USER_PASS = "SecStandardUserPass!2026";

const secEnv: AdminEnv = {
  ...env,
  ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
  ADMIN_PASSWORD_PEPPER: PEPPER,
  ADMIN_ALLOWED_ORIGINS: "https://admin.example.test",
};

async function execStatements(sql: string) {
  for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) {
    await env.cricket_db.prepare(stmt).run();
  }
}

async function req(
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    cookie?: string;
    ip?: string;
    origin?: string;
    fetchSite?: string;
    bootstrapToken?: string;
    csrf?: boolean;
  } = {}
) {
  const headers = new Headers();
  if (opts.csrf !== false && opts.method && opts.method !== "GET" && opts.method !== "OPTIONS") {
    headers.set(CSRF_HEADER_NAME, CSRF_HEADER_VALUE);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  if (opts.ip) headers.set("CF-Connecting-IP", opts.ip);
  if (opts.origin) headers.set("Origin", opts.origin);
  if (opts.fetchSite) headers.set("Sec-Fetch-Site", opts.fetchSite);
  if (opts.bootstrapToken) headers.set("X-Bootstrap-Token", opts.bootstrapToken);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.body);
  }
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://worker.example.test${path}`, {
      method: opts.method || "GET",
      headers,
      body,
    }),
    secEnv,
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function cookiePair(res: Response): string {
  return String(res.headers.get("Set-Cookie") || "").split(";")[0];
}

beforeAll(async () => {
  await execStatements(`
    CREATE TABLE IF NOT EXISTS matches (match_id TEXT PRIMARY KEY, title TEXT, teams_json TEXT, team_details_json TEXT, status TEXT, state TEXT, start_time TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS match_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL, payload_json TEXT NOT NULL, fetched_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS commentary (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL, payload_json TEXT NOT NULL, fetched_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS collector_state (collector_name TEXT PRIMARY KEY, last_run TEXT, last_success TEXT, last_error TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_roles (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_permissions (key TEXT PRIMARY KEY, description TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS admin_role_permissions (role_id TEXT NOT NULL, permission_key TEXT NOT NULL, PRIMARY KEY (role_id, permission_key));
    CREATE TABLE IF NOT EXISTS admin_users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL, role_id TEXT NOT NULL, password_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, failed_login_count INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login_at TEXT, password_changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_bootstrap_state (id INTEGER PRIMARY KEY CHECK (id = 1), claimed_at TEXT NOT NULL, claimed_by_user_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS admin_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, user_agent TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_audit_logs (id TEXT PRIMARY KEY, actor_user_id TEXT, actor_username TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_login_attempts (ip_hash TEXT PRIMARY KEY, failed_count INTEGER NOT NULL DEFAULT 0, window_start TEXT NOT NULL, locked_until TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS match_admin_controls (match_id TEXT PRIMARY KEY, priority TEXT NOT NULL DEFAULT 'NORMAL', visibility_mode TEXT NOT NULL DEFAULT 'AUTO', updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS series_admin_controls (series_id TEXT PRIMARY KEY, visible_in_app INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_settings (setting_key TEXT PRIMARY KEY, setting_value_json TEXT NOT NULL, updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_alerts (id TEXT PRIMARY KEY, severity TEXT NOT NULL DEFAULT 'info', category TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, read_by TEXT, read_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    DELETE FROM admin_login_attempts;
    DELETE FROM admin_audit_logs;
    DELETE FROM admin_sessions;
    DELETE FROM admin_bootstrap_state;
    DELETE FROM admin_users;
    INSERT OR IGNORE INTO admin_roles (id, name) VALUES ('SUPER_ADMIN', 'Super Admin'), ('ADMIN', 'Admin'), ('OPERATOR', 'Operator'), ('VIEWER', 'Viewer');
    INSERT OR IGNORE INTO admin_permissions (key, description) VALUES ('dashboard.read', 'r'), ('matches.read', 'r'), ('matches.priority.write', 'w'), ('settings.write', 'w'), ('users.read', 'r'), ('users.manage', 'w');
    INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) SELECT 'SUPER_ADMIN', key FROM admin_permissions;
    INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES ('VIEWER', 'dashboard.read'), ('VIEWER', 'matches.read');
  `);
});

describe("Security Hardening Verification", () => {
  let superCookie = "";

  it("allows only one winner under concurrent bootstrap attempts and uses peppered hash", async () => {
    const [r1, r2] = await Promise.all([
      req("/admin-api/auth/bootstrap", { method: "POST", bootstrapToken: BOOTSTRAP_TOKEN, body: { username: "root1", password: SUPER_PASS } }),
      req("/admin-api/auth/bootstrap", { method: "POST", bootstrapToken: BOOTSTRAP_TOKEN, body: { username: "root2", password: SUPER_PASS } }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const winner = r1.status === 201 ? r1 : r2;
    superCookie = cookiePair(winner);

    const cnt = await env.cricket_db.prepare(`SELECT COUNT(*) AS c FROM admin_users`).first<{ c: number }>();
    expect(cnt?.c).toBe(1);

    const userRow = await env.cricket_db.prepare(`SELECT password_hash FROM admin_users LIMIT 1`).first<{ password_hash: string }>();
    expect(userRow?.password_hash.startsWith("pbkdf2-hmac-sha256$100000$")).toBe(true);
  });

  it("does not leak bootstrapAllowedWithoutToken in unauthenticated session endpoint", async () => {
    const res = await req("/admin-api/auth/session");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("bootstrapAllowedWithoutToken");
  });

  it("rotates session cookie on login and password change, revoking prior tokens", async () => {
    const created = await req("/admin-api/users", {
      method: "POST",
      cookie: superCookie,
      body: { username: "alice", password: USER_PASS, roleId: "VIEWER" },
    });
    expect(created.status).toBe(201);

    const login1 = await req("/admin-api/auth/login", { method: "POST", ip: "198.51.100.1", body: { username: "alice", password: USER_PASS } });
    expect(login1.status).toBe(200);
    const cookie1 = cookiePair(login1);

    const login2 = await req("/admin-api/auth/login", { method: "POST", ip: "198.51.100.1", cookie: cookie1, body: { username: "alice", password: USER_PASS } });
    expect(login2.status).toBe(200);
    const cookie2 = cookiePair(login2);
    expect(cookie2).not.toBe(cookie1);

    const oldCheck = await req("/admin-api/summary", { cookie: cookie1 });
    expect(oldCheck.status).toBe(401);

    const pwRes = await req("/admin-api/auth/password", { method: "POST", cookie: cookie2, body: { currentPassword: USER_PASS, newPassword: SECOND_PASS } });
    expect(pwRes.status).toBe(200);
    const cookie3 = cookiePair(pwRes);
    expect(cookie3).not.toBe(cookie2);

    expect((await req("/admin-api/summary", { cookie: cookie2 })).status).toBe(401);
    expect((await req("/admin-api/summary", { cookie: cookie3 })).status).toBe(200);
  });

  it("locks account atomically under concurrent failed logins", async () => {
    await req("/admin-api/users", {
      method: "POST",
      cookie: superCookie,
      body: { username: "locktest", password: USER_PASS, roleId: "VIEWER" },
    });

    const attempts = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        req("/admin-api/auth/login", {
          method: "POST",
          ip: `203.0.113.${i + 10}`,
          body: { username: "locktest", password: "WrongPassword999!" },
        })
      )
    );
    expect(attempts.some((r) => r.status === 429 || r.status === 401)).toBe(true);
    const locked = await req("/admin-api/auth/login", {
      method: "POST",
      ip: "203.0.113.99",
      body: { username: "locktest", password: USER_PASS },
    });
    expect(locked.status).toBe(429);
  });

  it("rate-limits multi-username password spraying from a single IP", async () => {
    const sprayIp = "192.0.2.55";
    for (let i = 0; i < 20; i++) {
      await req("/admin-api/auth/login", {
        method: "POST",
        ip: sprayIp,
        body: { username: `spray${i}`, password: "WrongPassword999!" },
      });
    }
    const blocked = await req("/admin-api/auth/login", {
      method: "POST",
      ip: sprayIp,
      body: { username: "alice", password: SECOND_PASS },
    });
    expect(blocked.status).toBe(429);
  });

  it("blocks cross-site Sec-Fetch-Site, malformed URI IDs, prototype keys, and self/last-SUPER_ADMIN demotion", async () => {
    const crossSite = await req("/admin-api/auth/logout", { method: "POST", fetchSite: "cross-site", body: {} });
    expect(crossSite.status).toBe(403);

    const malformed = await req("/admin-api/matches/%E0%A4%A/priority", { method: "PATCH", cookie: superCookie, body: { priority: "HIGH" } });
    expect(malformed.status).toBe(400);

    const protoKey = await req("/admin-api/settings", { method: "PUT", cookie: superCookie, body: JSON.parse('{"__proto__":"bad"}') });
    expect(protoKey.status).toBe(400);

    const me = (await (await req("/admin-api/auth/session", { cookie: superCookie })).json()) as { user: { id: string } };
    const selfDemote = await req(`/admin-api/users/${me.user.id}`, { method: "PATCH", cookie: superCookie, body: { roleId: "VIEWER" } });
    expect(selfDemote.status).toBe(400);

    const sessRows = await env.cricket_db.prepare(`SELECT token_hash FROM admin_sessions`).all<{ token_hash: string }>();
    const rawCookieVal = superCookie.split("=")[1];
    const expectedSuperHash = await hashSessionToken(rawCookieVal);
    expect((sessRows.results || []).every((r) => r.token_hash !== rawCookieVal)).toBe(true);
    expect((sessRows.results || []).some((r) => r.token_hash === expectedSuperHash)).toBe(true);
  });
});
