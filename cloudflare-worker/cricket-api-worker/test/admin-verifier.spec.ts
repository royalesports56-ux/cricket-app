import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import worker from "../src";
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE, hashPassword, verifyPassword } from "../src/admin-auth";
import {
  buildCanonicalRequest,
  buildCanonicalResponse,
  reserveVerifierNonce,
  sha256Hex,
  signHmacHex,
} from "../src/admin-verifier-client";
import type { AdminEnv } from "../src/admin-types";

const VERIFIER_URL = "https://verifier.example.test";
const VERIFIER_SECRET = "remote-verifier-shared-secret-key-with-entropy-123456";
const BOOTSTRAP_TOKEN = "verifier-test-bootstrap-token-9999";
const SUPER_PASS = "RemoteSuperAdminPass!2026";
const NEXT_PASS = "RemoteRotatedPass!2027";

const baseEnv: AdminEnv = {
  ...env,
  AUTH_CRYPTO_MODE: "remote",
  PASSWORD_VERIFIER_URL: VERIFIER_URL,
  PASSWORD_VERIFIER_SECRET: VERIFIER_SECRET,
  ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
};

async function execStatements(sql: string) {
  for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) {
    await env.cricket_db.prepare(stmt).run();
  }
}

async function callWorker(
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    cookie?: string;
    bootstrapToken?: string;
    envOverride?: Partial<AdminEnv>;
  } = {}
) {
  const headers = new Headers();
  if (opts.method && opts.method !== "GET" && opts.method !== "OPTIONS") {
    headers.set(CSRF_HEADER_NAME, CSRF_HEADER_VALUE);
  }
  if (opts.cookie) headers.set("Cookie", opts.cookie);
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
    { ...baseEnv, ...opts.envOverride },
    ctx
  );
  await waitOnExecutionContext(ctx);
  return res;
}

function cookiePair(res: Response): string {
  return String(res.headers.get("Set-Cookie") || "").split(";")[0];
}

function installSignedVerifierMock(options: {
  tamperSignature?: boolean;
  staleTimestamp?: boolean;
  oversizedBody?: boolean;
  status?: number;
  throwNetwork?: boolean;
} = {}) {
  const seenRequests: Array<{ url: string; nonce: string; ts: string; sig: string }> = [];

  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith(VERIFIER_URL)) {
      throw new Error(`Unexpected external fetch: ${url}`);
    }
    if (options.throwNetwork) {
      throw new Error("Simulated verifier outage");
    }

    const reqHeaders = new Headers(init?.headers);
    const ts = reqHeaders.get("X-Verifier-Timestamp") || "";
    const nonce = reqHeaders.get("X-Verifier-Nonce") || "";
    const sig = reqHeaders.get("X-Verifier-Signature") || "";
    const bodyText = typeof init?.body === "string" ? init.body : "";
    const pathname = new URL(url).pathname;

    const expectedReqSig = await signHmacHex(
      VERIFIER_SECRET,
      buildCanonicalRequest(init?.method || "POST", pathname, ts, nonce, await sha256Hex(bodyText))
    );
    expect(sig).toBe(expectedReqSig);
    seenRequests.push({ url, nonce, ts, sig });

    if (options.status && options.status !== 200) {
      return new Response(JSON.stringify({ error: "boom" }), { status: options.status });
    }
    if (options.oversizedBody) {
      return new Response("x".repeat(5000), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const parsed = JSON.parse(bodyText) as { password?: string; hash?: string };
    const payload =
      pathname === "/v1/password/hash"
        ? { hash: await hashPassword(parsed.password || "") }
        : { valid: await verifyPassword(parsed.password || "", parsed.hash || "") };

    const respText = JSON.stringify(payload);
    const respTs = String(Math.floor(Date.now() / 1000) + (options.staleTimestamp ? -120 : 0));
    const respCanonical = buildCanonicalResponse(nonce, respTs, 200, await sha256Hex(respText));
    const respSig = options.tamperSignature
      ? "0".repeat(64)
      : await signHmacHex(VERIFIER_SECRET, respCanonical);

    return new Response(respText, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-Verifier-Timestamp": respTs,
        "X-Verifier-Signature": respSig,
      },
    });
  });

  return { spy, seenRequests };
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
    CREATE TABLE IF NOT EXISTS auth_verifier_nonces (nonce TEXT PRIMARY KEY, purpose TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS match_admin_controls (match_id TEXT PRIMARY KEY, priority TEXT NOT NULL DEFAULT 'NORMAL', visibility_mode TEXT NOT NULL DEFAULT 'AUTO', updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS series_admin_controls (series_id TEXT PRIMARY KEY, visible_in_app INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_settings (setting_key TEXT PRIMARY KEY, setting_value_json TEXT NOT NULL, updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS admin_alerts (id TEXT PRIMARY KEY, severity TEXT NOT NULL DEFAULT 'info', category TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, read_by TEXT, read_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    DELETE FROM auth_verifier_nonces;
    DELETE FROM admin_login_attempts;
    DELETE FROM admin_audit_logs;
    DELETE FROM admin_sessions;
    DELETE FROM admin_bootstrap_state;
    DELETE FROM admin_users;
    INSERT OR IGNORE INTO admin_roles (id, name) VALUES ('SUPER_ADMIN', 'Super Admin'), ('VIEWER', 'Viewer');
    INSERT OR IGNORE INTO admin_permissions (key, description) VALUES ('dashboard.read', 'r'), ('matches.read', 'r');
    INSERT OR IGNORE INTO admin_role_permissions (role_id, permission_key) VALUES ('SUPER_ADMIN', 'dashboard.read'), ('SUPER_ADMIN', 'matches.read');
  `);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Remote Password Verifier Integration (Option A)", () => {
  let superCookie = "";

  it("fails closed with 503 before burning bootstrap lock when verifier is down or misconfigured", async () => {
    const { spy } = installSignedVerifierMock({ throwNetwork: true });
    const downRes = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "root", password: SUPER_PASS },
    });
    expect(downRes.status).toBe(503);
    expect(spy).toHaveBeenCalledTimes(1);

    // Bootstrap lock must NOT have been claimed
    const lockRow = await env.cricket_db.prepare(`SELECT id FROM admin_bootstrap_state WHERE id = 1`).first();
    expect(lockRow).toBeNull();

    // Non-HTTPS URL rejected fail-closed
    const httpRes = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "root", password: SUPER_PASS },
      envOverride: { PASSWORD_VERIFIER_URL: "http://insecure.example.test" },
    });
    expect(httpRes.status).toBe(503);

    // Missing URL in remote mode rejected fail-closed (no local PBKDF2 fallback)
    const missingUrl = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "root", password: SUPER_PASS },
      envOverride: { PASSWORD_VERIFIER_URL: "" },
    });
    expect(missingUrl.status).toBe(503);
  });

  it("rejects duplicate verifier nonce reservations in D1", async () => {
    const fixedNonce = "unique_test_nonce_12345678";
    await reserveVerifierNonce(baseEnv, fixedNonce, "verify");
    await expect(reserveVerifierNonce(baseEnv, fixedNonce, "verify")).rejects.toThrow();
  });

  it("authenticates bootstrap, login, and password change via HMAC-signed verifier and records D1 nonces", async () => {
    const { seenRequests } = installSignedVerifierMock();

    const bs = await callWorker("/admin-api/auth/bootstrap", {
      method: "POST",
      bootstrapToken: BOOTSTRAP_TOKEN,
      body: { username: "root", password: SUPER_PASS },
    });
    expect(bs.status).toBe(201);
    superCookie = cookiePair(bs);

    const login = await callWorker("/admin-api/auth/login", {
      method: "POST",
      cookie: superCookie,
      body: { username: "root", password: SUPER_PASS },
    });
    expect(login.status).toBe(200);
    superCookie = cookiePair(login);

    const pwChange = await callWorker("/admin-api/auth/password", {
      method: "POST",
      cookie: superCookie,
      body: { currentPassword: SUPER_PASS, newPassword: NEXT_PASS },
    });
    expect(pwChange.status).toBe(200);
    superCookie = cookiePair(pwChange);

    expect(seenRequests.length).toBe(4);
    for (const r of seenRequests) {
      const row = await env.cricket_db
        .prepare(`SELECT nonce FROM auth_verifier_nonces WHERE nonce = ?`)
        .bind(r.nonce)
        .first<{ nonce: string }>();
      expect(row?.nonce).toBe(r.nonce);
    }
  });

  it("keeps existing sessions working while verifier is unavailable, and rejects tampered/stale/oversized responses", async () => {
    installSignedVerifierMock({ throwNetwork: true });

    // Existing session endpoints do NOT touch the verifier
    expect((await callWorker("/admin-api/auth/session", { cookie: superCookie })).status).toBe(200);
    expect((await callWorker("/admin-api/summary", { cookie: superCookie })).status).toBe(200);

    // Login fails closed with 503 and does NOT increment failed_login_count
    const loginDown = await callWorker("/admin-api/auth/login", {
      method: "POST",
      body: { username: "root", password: NEXT_PASS },
    });
    expect(loginDown.status).toBe(503);
    const u = await env.cricket_db
      .prepare(`SELECT failed_login_count FROM admin_users WHERE username = 'root'`)
      .first<{ failed_login_count: number }>();
    expect(u?.failed_login_count).toBe(0);

    // Tampered response signature -> 503
    vi.restoreAllMocks();
    installSignedVerifierMock({ tamperSignature: true });
    expect(
      (await callWorker("/admin-api/auth/login", { method: "POST", body: { username: "root", password: NEXT_PASS } })).status
    ).toBe(503);

    // Stale response timestamp -> 503
    vi.restoreAllMocks();
    installSignedVerifierMock({ staleTimestamp: true });
    expect(
      (await callWorker("/admin-api/auth/login", { method: "POST", body: { username: "root", password: NEXT_PASS } })).status
    ).toBe(503);

    // Oversized response -> 503
    vi.restoreAllMocks();
    installSignedVerifierMock({ oversizedBody: true });
    expect(
      (await callWorker("/admin-api/auth/login", { method: "POST", body: { username: "root", password: NEXT_PASS } })).status
    ).toBe(503);

    // Logout still works while verifier is down
    vi.restoreAllMocks();
    installSignedVerifierMock({ throwNetwork: true });
    expect((await callWorker("/admin-api/auth/logout", { method: "POST", cookie: superCookie, body: {} })).status).toBe(200);
    expect((await callWorker("/admin-api/summary", { cookie: superCookie })).status).toBe(401);
  });

  it("prunes expired verifier nonces from D1 during new reservations", async () => {
    await env.cricket_db
      .prepare(
        `INSERT INTO auth_verifier_nonces (nonce, purpose, created_at, expires_at)
         VALUES ('expired_nonce_cleanup_test_1', 'verify', '2020-01-01T00:00:00.000Z', '2020-01-01T00:02:00.000Z')`
      )
      .run();

    await reserveVerifierNonce(baseEnv, "fresh_nonce_cleanup_test_2", "verify");

    const gone = await env.cricket_db
      .prepare(`SELECT nonce FROM auth_verifier_nonces WHERE nonce = 'expired_nonce_cleanup_test_1'`)
      .first();
    const kept = await env.cricket_db
      .prepare(`SELECT nonce FROM auth_verifier_nonces WHERE nonce = 'fresh_nonce_cleanup_test_2'`)
      .first<{ nonce: string }>();

    expect(gone).toBeNull();
    expect(kept?.nonce).toBe("fresh_nonce_cleanup_test_2");
  });

  it("prefers PASSWORD_VERIFIER_GCP federated_credentials binding when configured", async () => {
    let bindingCalled = false;
    const federatedFetch: typeof fetch = async (input, init) => {
      bindingCalled = true;
      const reqHeaders = new Headers(init?.headers);
      const nonce = reqHeaders.get("X-Verifier-Nonce") || "";
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      expect(url).toBe(`${VERIFIER_URL}/v1/password/verify`);
      const bodyText = JSON.stringify({ valid: false });
      const respTs = String(Math.floor(Date.now() / 1000));
      const respSig = await signHmacHex(
        VERIFIER_SECRET,
        buildCanonicalResponse(nonce, respTs, 200, await sha256Hex(bodyText))
      );
      return new Response(bodyText, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-Verifier-Timestamp": respTs,
          "X-Verifier-Signature": respSig,
        },
      });
    };

    const loginRes = await callWorker("/admin-api/auth/login", {
      method: "POST",
      body: { username: "root", password: "wrong-password-check" },
      envOverride: { PASSWORD_VERIFIER_GCP: { fetch: federatedFetch } },
    });
    expect(bindingCalled).toBe(true);
    expect(loginRes.status).toBe(401);
  });

  it("rejects PASSWORD_VERIFIER_URL with non-root paths, query strings, fragments, or credentials", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      throw new Error("fetch must not be called for invalid PASSWORD_VERIFIER_URL");
    });

    const invalidUrls = [
      "https://verifier.example.test/api",
      "https://verifier.example.test/anything/",
      "https://verifier.example.test?foo=bar",
      "https://verifier.example.test/?",
      "https://verifier.example.test#frag",
      "https://verifier.example.test/#",
      "https://user:pass@verifier.example.test",
      "http://verifier.example.test",
    ];

    for (const badUrl of invalidUrls) {
      const res = await callWorker("/admin-api/auth/login", {
        method: "POST",
        body: { username: "root", password: "any-password" },
        envOverride: { PASSWORD_VERIFIER_URL: badUrl },
      });
      expect(res.status, `Expected 503 for ${badUrl}`).toBe(503);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
