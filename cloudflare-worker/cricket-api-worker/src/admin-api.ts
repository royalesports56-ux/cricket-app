import {
  authenticateRequest,
  buildAdminCorsHeaders,
  buildClearSessionCookie,
  buildSessionCookie,
  clearIpFailedAttempts,
  createSession,
  generateId,
  hashClientIp,
  hashPassword,
  isBootstrapAvailable,
  isIpRateLimited,
  isSafeSettingKey,
  LOCKOUT_MINUTES,
  MIN_PASSWORD_LENGTH,
  performDummyPasswordCheck,
  readSessionCookie,
  recordIpFailedAttempt,
  recordUserFailedAttemptAtomic,
  revokeAllUserSessions,
  revokeSessionByToken,
  safeDecodePathId,
  timingSafeEqualString,
  validatePassword,
  validateUsername,
  verifyCsrf,
  verifyPassword,
  writeAuditLog,
} from "./admin-auth";
import {
  isRemoteVerifierRequired,
  remoteDummyPasswordCheck,
  remoteHashPassword,
  remoteVerifyPassword,
  VerifierUnavailableError,
} from "./admin-verifier-client";
import type {
  AdminEnv,
  AdminRoleId,
  AuthenticatedAdmin,
  PermissionKey,
} from "./admin-types";

async function hashPasswordForAuth(env: AdminEnv, password: string): Promise<string> {
  if (isRemoteVerifierRequired(env)) {
    return remoteHashPassword(env, password);
  }
  return hashPassword(password, env.ADMIN_PASSWORD_PEPPER);
}

async function verifyPasswordForAuth(
  env: AdminEnv,
  password: string,
  storedHash: string
): Promise<boolean> {
  if (isRemoteVerifierRequired(env)) {
    return remoteVerifyPassword(env, password, storedHash);
  }
  return verifyPassword(password, storedHash, env.ADMIN_PASSWORD_PEPPER);
}

async function dummyPasswordCheckForAuth(env: AdminEnv): Promise<void> {
  if (isRemoteVerifierRequired(env)) {
    await remoteDummyPasswordCheck(env);
    return;
  }
  await performDummyPasswordCheck(env.ADMIN_PASSWORD_PEPPER);
}

const VALID_PRIORITIES = new Set(["HIGH", "NORMAL", "LOW", "PAUSED"]);
const VALID_VISIBILITY = new Set(["AUTO", "VISIBLE", "HIDDEN"]);
const VALID_ROLES = new Set<AdminRoleId>(["SUPER_ADMIN", "ADMIN", "OPERATOR", "VIEWER"]);
const VALID_COLLECTOR_ACTIONS = new Set(["pause", "resume", "stop"]);

function adminJson(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    ...corsHeaders,
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
    if (!contentType.includes("application/json")) return null;
    const text = await request.text();
    if (!text || text.length > 64 * 1024) return null;
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function serializeAdmin(admin: AuthenticatedAdmin) {
  return {
    id: admin.userId,
    username: admin.username,
    displayName: admin.displayName,
    role: admin.roleId,
    permissions: Array.from(admin.permissions).sort(),
    expiresAt: admin.expiresAt,
  };
}

function safeParseJson(value: string | null, fallback: unknown = null): unknown {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function requireAuth(
  request: Request,
  env: AdminEnv,
  cors: Record<string, string>,
  requiredPermission?: PermissionKey
): Promise<{ admin: AuthenticatedAdmin } | { response: Response }> {
  const admin = await authenticateRequest(request, env);
  if (!admin) {
    return {
      response: adminJson(
        { success: false, code: 401, message: "Authentication required" },
        401,
        cors
      ),
    };
  }
  if (requiredPermission && !admin.permissions.has(requiredPermission)) {
    return {
      response: adminJson(
        {
          success: false,
          code: 403,
          message: "Insufficient permissions",
          requiredPermission,
        },
        403,
        cors
      ),
    };
  }
  return { admin };
}

export async function handleAdminApi(
  request: Request,
  env: AdminEnv
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const cors = buildAdminCorsHeaders(request, env);

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  const csrf = verifyCsrf(request, env);
  if (!csrf.ok) {
    return adminJson(
      { success: false, code: 403, message: csrf.reason || "CSRF validation failed" },
      403,
      cors
    );
  }

  try {
    /* ==================== AUTH ROUTES ==================== */
    if (path === "/admin-api/auth/session" && method === "GET") {
      const admin = await authenticateRequest(request, env);
      if (admin) {
        return adminJson(
          { success: true, authenticated: true, user: serializeAdmin(admin) },
          200,
          cors
        );
      }
      const bootstrapAvailable = await isBootstrapAvailable(env);
      return adminJson(
        {
          success: true,
          authenticated: false,
          bootstrapAvailable,
          bootstrapRequiresToken: Boolean(env.ADMIN_BOOTSTRAP_TOKEN),
        },
        200,
        cors
      );
    }

    if (path === "/admin-api/auth/bootstrap" && method === "POST") {
      const available = await isBootstrapAvailable(env);
      if (!available) {
        return adminJson(
          {
            success: false,
            code: 409,
            message: "Initial Super Admin bootstrap has already been completed.",
          },
          409,
          cors
        );
      }

      if (env.ADMIN_BOOTSTRAP_TOKEN) {
        const provided = request.headers.get("X-Bootstrap-Token") || "";
        if (!provided || !timingSafeEqualString(provided, env.ADMIN_BOOTSTRAP_TOKEN)) {
          return adminJson(
            { success: false, code: 403, message: "Invalid or missing bootstrap token." },
            403,
            cors
          );
        }
      } else if (env.ALLOW_FIRST_RUN_BOOTSTRAP !== "true") {
        return adminJson(
          {
            success: false,
            code: 403,
            message: "Bootstrap requires ADMIN_BOOTSTRAP_TOKEN secret to be configured on the Worker.",
          },
          403,
          cors
        );
      }

      const body = await readJsonBody(request);
      const username = validateUsername(body?.username);
      const password = validatePassword(body?.password);
      const displayName =
        typeof body?.displayName === "string" && body.displayName.trim()
          ? body.displayName.trim().slice(0, 80)
          : username || "Super Admin";

      if (!username || !password) {
        return adminJson(
          {
            success: false,
            code: 400,
            message: `Valid username (3-64 chars) and password (min ${MIN_PASSWORD_LENGTH} chars) are required.`,
          },
          400,
          cors
        );
      }

      const userId = generateId("usr");
      const passwordHash = await hashPasswordForAuth(env, password);
      const nowIso = new Date().toISOString();

      try {
        await env.cricket_db.batch([
          env.cricket_db
            .prepare(
              `INSERT INTO admin_bootstrap_state (id, claimed_at, claimed_by_user_id)
               VALUES (1, ?, ?)`
            )
            .bind(nowIso, userId),
          env.cricket_db
            .prepare(
              `INSERT INTO admin_users (id, username, display_name, role_id, password_hash, is_active, last_login_at, password_changed_at, created_at, updated_at)
               VALUES (?, ?, ?, 'SUPER_ADMIN', ?, 1, ?, ?, ?, ?)`
            )
            .bind(userId, username, displayName, passwordHash, nowIso, nowIso, nowIso, nowIso),
        ]);
      } catch {
        return adminJson(
          { success: false, code: 409, message: "Bootstrap was already claimed." },
          409,
          cors
        );
      }

      const session = await createSession(env, userId, request.headers.get("User-Agent"));
      await writeAuditLog(env, {
        actorUserId: userId,
        actorUsername: username,
        action: "auth.bootstrap",
        target: username,
        detail: "Claimed initial SUPER_ADMIN account via one-time bootstrap.",
      });

      const perms = await env.cricket_db
        .prepare(`SELECT permission_key FROM admin_role_permissions WHERE role_id = 'SUPER_ADMIN'`)
        .all<{ permission_key: PermissionKey }>();

      return adminJson(
        {
          success: true,
          authenticated: true,
          user: {
            id: userId,
            username,
            displayName,
            role: "SUPER_ADMIN",
            permissions: (perms.results || []).map((p) => p.permission_key).sort(),
            expiresAt: session.expiresAt,
          },
        },
        201,
        cors,
        { "Set-Cookie": buildSessionCookie(session.rawToken, env) }
      );
    }

    if (path === "/admin-api/auth/login" && method === "POST") {
      const ipHash = await hashClientIp(request);
      if (await isIpRateLimited(env, ipHash)) {
        return adminJson(
          {
            success: false,
            code: 429,
            message: "Too many failed login attempts from this network. Try again later.",
          },
          429,
          cors
        );
      }

      const body = await readJsonBody(request);
      const username = validateUsername(body?.username);
      const password = typeof body?.password === "string" ? body.password : "";

      if (!username || !password || password.length > 256) {
        return adminJson(
          { success: false, code: 400, message: "Username and password are required." },
          400,
          cors
        );
      }

      const user = await env.cricket_db
        .prepare(
          `SELECT id, username, display_name, role_id, password_hash, is_active, locked_until
           FROM admin_users
           WHERE username = ?
           LIMIT 1`
        )
        .bind(username)
        .first<{
          id: string;
          username: string;
          display_name: string;
          role_id: AdminRoleId;
          password_hash: string;
          is_active: number;
          locked_until: string | null;
        }>();

      const nowIso = new Date().toISOString();

      if (!user || user.is_active !== 1) {
        await dummyPasswordCheckForAuth(env);
        await recordIpFailedAttempt(env, ipHash);
        await writeAuditLog(env, {
          actorUsername: username,
          action: "auth.login_failed",
          target: username,
          detail: "Unknown or inactive username.",
        });
        return adminJson(
          { success: false, code: 401, message: "Invalid username or password." },
          401,
          cors
        );
      }

      if (user.locked_until && user.locked_until > nowIso) {
        await recordIpFailedAttempt(env, ipHash);
        return adminJson(
          {
            success: false,
            code: 429,
            message: "Account temporarily locked after too many failed attempts. Try again later.",
          },
          429,
          cors
        );
      }

      const passwordOk = await verifyPasswordForAuth(env, password, user.password_hash);
      if (!passwordOk) {
        const [{ locked, failedCount }] = await Promise.all([
          recordUserFailedAttemptAtomic(env, user.id),
          recordIpFailedAttempt(env, ipHash),
        ]);

        await writeAuditLog(env, {
          actorUserId: user.id,
          actorUsername: user.username,
          action: "auth.login_failed",
          target: user.username,
          detail: locked
            ? `Failed login (${failedCount}); account locked for ${LOCKOUT_MINUTES}m.`
            : `Failed login (${failedCount}).`,
        });

        return adminJson(
          { success: false, code: 401, message: "Invalid username or password." },
          401,
          cors
        );
      }

      // Rotate any previously presented session token before issuing a fresh session
      const previousToken = readSessionCookie(request);
      if (previousToken) {
        await revokeSessionByToken(env, previousToken);
      }

      await Promise.all([
        env.cricket_db
          .prepare(
            `UPDATE admin_users
             SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(nowIso, nowIso, user.id)
          .run(),
        clearIpFailedAttempts(env, ipHash),
      ]);

      const session = await createSession(env, user.id, request.headers.get("User-Agent"));
      await writeAuditLog(env, {
        actorUserId: user.id,
        actorUsername: user.username,
        action: "auth.login",
        target: user.username,
        detail: `Signed in with role ${user.role_id}.`,
      });

      const perms = await env.cricket_db
        .prepare(`SELECT permission_key FROM admin_role_permissions WHERE role_id = ?`)
        .bind(user.role_id)
        .all<{ permission_key: PermissionKey }>();

      return adminJson(
        {
          success: true,
          authenticated: true,
          user: {
            id: user.id,
            username: user.username,
            displayName: user.display_name,
            role: user.role_id,
            permissions: (perms.results || []).map((p) => p.permission_key).sort(),
            expiresAt: session.expiresAt,
          },
        },
        200,
        cors,
        { "Set-Cookie": buildSessionCookie(session.rawToken, env) }
      );
    }

    if (path === "/admin-api/auth/logout" && method === "POST") {
      const rawToken = readSessionCookie(request);
      const admin = await authenticateRequest(request, env);
      if (rawToken) {
        await revokeSessionByToken(env, rawToken);
      }
      if (admin) {
        await writeAuditLog(env, {
          actorUserId: admin.userId,
          actorUsername: admin.username,
          action: "auth.logout",
          target: admin.username,
          detail: "Revoked active session.",
        });
      }
      return adminJson(
        { success: true, authenticated: false },
        200,
        cors,
        { "Set-Cookie": buildClearSessionCookie(env) }
      );
    }

    if (path === "/admin-api/auth/password" && method === "POST") {
      const auth = await requireAuth(request, env, cors);
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
      const newPassword = validatePassword(body?.newPassword);
      if (!currentPassword || !newPassword) {
        return adminJson(
          {
            success: false,
            code: 400,
            message: `Current password and new password (min ${MIN_PASSWORD_LENGTH} chars) are required.`,
          },
          400,
          cors
        );
      }

      const row = await env.cricket_db
        .prepare(`SELECT password_hash FROM admin_users WHERE id = ? LIMIT 1`)
        .bind(auth.admin.userId)
        .first<{ password_hash: string }>();

      if (!row || !(await verifyPasswordForAuth(env, currentPassword, row.password_hash))) {
        return adminJson(
          { success: false, code: 401, message: "Current password is incorrect." },
          401,
          cors
        );
      }

      const newHash = await hashPasswordForAuth(env, newPassword);
      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `UPDATE admin_users SET password_hash = ?, password_changed_at = ?, updated_at = ? WHERE id = ?`
        )
        .bind(newHash, nowIso, nowIso, auth.admin.userId)
        .run();

      // Revoke ALL prior sessions (including current) and issue a freshly rotated session cookie
      await revokeAllUserSessions(env, auth.admin.userId);
      const freshSession = await createSession(
        env,
        auth.admin.userId,
        request.headers.get("User-Agent")
      );

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "auth.password_changed",
        target: auth.admin.username,
        detail: "Password updated; all prior sessions revoked and current session rotated.",
      });

      return adminJson(
        { success: true, message: "Password updated.", expiresAt: freshSession.expiresAt },
        200,
        cors,
        { "Set-Cookie": buildSessionCookie(freshSession.rawToken, env) }
      );
    }

    /* ==================== PROTECTED ADMIN ROUTES ==================== */
    if (path === "/admin-api/summary" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "dashboard.read");
      if ("response" in auth) return auth.response;

      const [totalMatches, prioCounts, visCounts, collector, unreadAlerts, recentMatches] =
        await Promise.all([
          env.cricket_db.prepare(`SELECT COUNT(*) AS cnt FROM matches`).first<{ cnt: number }>(),
          env.cricket_db
            .prepare(
              `SELECT COALESCE(c.priority, 'NORMAL') AS priority, COUNT(*) AS cnt
               FROM matches m
               LEFT JOIN match_admin_controls c ON c.match_id = m.match_id
               GROUP BY COALESCE(c.priority, 'NORMAL')`
            )
            .all<{ priority: string; cnt: number }>(),
          env.cricket_db
            .prepare(
              `SELECT COALESCE(c.visibility_mode, 'AUTO') AS visibility_mode, COUNT(*) AS cnt
               FROM matches m
               LEFT JOIN match_admin_controls c ON c.match_id = m.match_id
               GROUP BY COALESCE(c.visibility_mode, 'AUTO')`
            )
            .all<{ visibility_mode: string; cnt: number }>(),
          env.cricket_db
            .prepare(`SELECT collector_name, last_run, last_success, last_error, updated_at FROM collector_state WHERE collector_name = 'cricbuzz'`)
            .first(),
          env.cricket_db
            .prepare(`SELECT COUNT(*) AS cnt FROM admin_alerts WHERE is_read = 0`)
            .first<{ cnt: number }>(),
          env.cricket_db
            .prepare(
              `SELECT m.match_id, m.title, m.status, m.state, m.updated_at,
                      COALESCE(c.priority, 'NORMAL') AS priority,
                      COALESCE(c.visibility_mode, 'AUTO') AS visibility_mode
               FROM matches m
               LEFT JOIN match_admin_controls c ON c.match_id = m.match_id
               ORDER BY m.updated_at DESC
               LIMIT 10`
            )
            .all(),
        ]);

      return adminJson(
        {
          success: true,
          data: {
            totalMatches: Number(totalMatches?.cnt || 0),
            priorityCounts: Object.fromEntries(
              (prioCounts.results || []).map((r) => [r.priority, Number(r.cnt)])
            ),
            visibilityCounts: Object.fromEntries(
              (visCounts.results || []).map((r) => [r.visibility_mode, Number(r.cnt)])
            ),
            collector: collector || null,
            unreadAlerts: Number(unreadAlerts?.cnt || 0),
            recentMatches: recentMatches.results || [],
          },
        },
        200,
        cors
      );
    }

    if (path === "/admin-api/matches" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "matches.read");
      if ("response" in auth) return auth.response;

      const rawLimit = Number(url.searchParams.get("limit") || 100);
      const limitParam = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 100;
      const result = await env.cricket_db
        .prepare(
          `SELECT m.match_id, m.title, m.teams_json, m.status, m.state, m.start_time, m.updated_at,
                  COALESCE(c.priority, 'NORMAL') AS priority,
                  COALESCE(c.visibility_mode, 'AUTO') AS visibility_mode,
                  c.updated_by AS control_updated_by,
                  c.updated_at AS control_updated_at
           FROM matches m
           LEFT JOIN match_admin_controls c ON c.match_id = m.match_id
           ORDER BY m.updated_at DESC
           LIMIT ?`
        )
        .bind(limitParam)
        .all();

      const matches = (result.results || []).map((row: Record<string, unknown>) => ({
        matchId: row.match_id,
        title: row.title,
        teams: safeParseJson(row.teams_json as string | null, []),
        status: row.status,
        state: row.state,
        startTime: row.start_time,
        updatedAt: row.updated_at,
        priority: row.priority,
        visibilityMode: row.visibility_mode,
        controlUpdatedBy: row.control_updated_by || null,
        controlUpdatedAt: row.control_updated_at || null,
      }));

      return adminJson({ success: true, data: { matches } }, 200, cors);
    }

    const matchPriorityMatch = path.match(/^\/admin-api\/matches\/([^/]+)\/priority$/);
    if (matchPriorityMatch && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "matches.priority.write");
      if ("response" in auth) return auth.response;

      const matchId = safeDecodePathId(matchPriorityMatch[1]);
      if (!matchId) {
        return adminJson({ success: false, code: 400, message: "Invalid match ID." }, 400, cors);
      }
      const body = await readJsonBody(request);
      const priority = typeof body?.priority === "string" ? body.priority.toUpperCase() : "";
      if (!VALID_PRIORITIES.has(priority)) {
        return adminJson({ success: false, code: 400, message: "Invalid priority value." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `INSERT INTO match_admin_controls (match_id, priority, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(match_id) DO UPDATE SET
             priority = excluded.priority,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(matchId, priority, auth.admin.username, nowIso)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "match.priority.update",
        target: matchId,
        detail: `Set priority to ${priority}.`,
      });

      return adminJson({ success: true, matchId, priority }, 200, cors);
    }

    if (path === "/admin-api/matches/priority/bulk" && method === "POST") {
      const auth = await requireAuth(request, env, cors, "matches.priority.write");
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      const matchIds = Array.isArray(body?.matchIds)
        ? body.matchIds
            .filter((id): id is string => typeof id === "string" && safeDecodePathId(id) !== null)
            .slice(0, 100)
        : [];
      const priority = typeof body?.priority === "string" ? body.priority.toUpperCase() : "";
      if (!matchIds.length || !VALID_PRIORITIES.has(priority)) {
        return adminJson({ success: false, code: 400, message: "matchIds and valid priority are required." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db.batch(
        matchIds.map((matchId) =>
          env.cricket_db
            .prepare(
              `INSERT INTO match_admin_controls (match_id, priority, updated_by, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(match_id) DO UPDATE SET
                 priority = excluded.priority,
                 updated_by = excluded.updated_by,
                 updated_at = excluded.updated_at`
            )
            .bind(matchId, priority, auth.admin.username, nowIso)
        )
      );

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "match.priority.bulk",
        target: `${matchIds.length} matches`,
        detail: `Set priority to ${priority}.`,
      });

      return adminJson({ success: true, updated: matchIds.length, priority }, 200, cors);
    }

    const matchVisMatch = path.match(/^\/admin-api\/matches\/([^/]+)\/visibility$/);
    if (matchVisMatch && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "matches.visibility.write");
      if ("response" in auth) return auth.response;

      const matchId = safeDecodePathId(matchVisMatch[1]);
      if (!matchId) {
        return adminJson({ success: false, code: 400, message: "Invalid match ID." }, 400, cors);
      }
      const body = await readJsonBody(request);
      const mode = typeof body?.visibilityMode === "string" ? body.visibilityMode.toUpperCase() : "";
      if (!VALID_VISIBILITY.has(mode)) {
        return adminJson({ success: false, code: 400, message: "Invalid visibilityMode value." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `INSERT INTO match_admin_controls (match_id, visibility_mode, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(match_id) DO UPDATE SET
             visibility_mode = excluded.visibility_mode,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(matchId, mode, auth.admin.username, nowIso)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "match.visibility.update",
        target: matchId,
        detail: `Set visibility_mode to ${mode}.`,
      });

      return adminJson({ success: true, matchId, visibilityMode: mode }, 200, cors);
    }

    if (path === "/admin-api/matches/visibility/bulk" && method === "POST") {
      const auth = await requireAuth(request, env, cors, "matches.visibility.write");
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      const matchIds = Array.isArray(body?.matchIds)
        ? body.matchIds
            .filter((id): id is string => typeof id === "string" && safeDecodePathId(id) !== null)
            .slice(0, 100)
        : [];
      const mode = typeof body?.visibilityMode === "string" ? body.visibilityMode.toUpperCase() : "";
      if (!matchIds.length || !VALID_VISIBILITY.has(mode)) {
        return adminJson({ success: false, code: 400, message: "matchIds and valid visibilityMode are required." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db.batch(
        matchIds.map((matchId) =>
          env.cricket_db
            .prepare(
              `INSERT INTO match_admin_controls (match_id, visibility_mode, updated_by, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(match_id) DO UPDATE SET
                 visibility_mode = excluded.visibility_mode,
                 updated_by = excluded.updated_by,
                 updated_at = excluded.updated_at`
            )
            .bind(matchId, mode, auth.admin.username, nowIso)
        )
      );

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "match.visibility.bulk",
        target: `${matchIds.length} matches`,
        detail: `Set visibility_mode to ${mode}.`,
      });

      return adminJson({ success: true, updated: matchIds.length, visibilityMode: mode }, 200, cors);
    }

    const matchRefreshMatch = path.match(/^\/admin-api\/matches\/([^/]+)\/refresh$/);
    if (matchRefreshMatch && method === "POST") {
      const auth = await requireAuth(request, env, cors, "matches.refresh");
      if ("response" in auth) return auth.response;

      const matchId = safeDecodePathId(matchRefreshMatch[1]);
      if (!matchId) {
        return adminJson({ success: false, code: 400, message: "Invalid match ID." }, 400, cors);
      }
      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "match.refresh.requested",
        target: matchId,
        detail: "Recorded manual refresh request (collector executes on next cron cycle).",
      });

      return adminJson(
        {
          success: true,
          matchId,
          status: "queued",
          message: "Refresh request logged. Collector updates on its next scheduled run.",
        },
        202,
        cors
      );
    }

    const seriesVisMatch = path.match(/^\/admin-api\/series\/([^/]+)\/visibility$/);
    if (seriesVisMatch && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "series.visibility.write");
      if ("response" in auth) return auth.response;

      const seriesId = safeDecodePathId(seriesVisMatch[1]);
      if (!seriesId) {
        return adminJson({ success: false, code: 400, message: "Invalid series ID." }, 400, cors);
      }
      const body = await readJsonBody(request);
      if (typeof body?.visibleInApp !== "boolean") {
        return adminJson({ success: false, code: 400, message: "visibleInApp boolean is required." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `INSERT INTO series_admin_controls (series_id, visible_in_app, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(series_id) DO UPDATE SET
             visible_in_app = excluded.visible_in_app,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(seriesId, body.visibleInApp ? 1 : 0, auth.admin.username, nowIso)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "series.visibility.update",
        target: seriesId,
        detail: `Set visible_in_app to ${body.visibleInApp}.`,
      });

      return adminJson({ success: true, seriesId, visibleInApp: body.visibleInApp }, 200, cors);
    }

    const collectorMatch = path.match(/^\/admin-api\/collector\/([^/]+)$/);
    if (collectorMatch && method === "POST") {
      const auth = await requireAuth(request, env, cors, "collector.control");
      if ("response" in auth) return auth.response;

      const action = collectorMatch[1].toLowerCase();
      if (!VALID_COLLECTOR_ACTIONS.has(action)) {
        return adminJson({ success: false, code: 400, message: "Invalid collector action." }, 400, cors);
      }

      const desiredState = action === "resume" ? "running" : action === "pause" ? "paused" : "stopped";
      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `INSERT INTO admin_settings (setting_key, setting_value_json, updated_by, updated_at)
           VALUES ('collector_policy', ?, ?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET
             setting_value_json = excluded.setting_value_json,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(JSON.stringify({ state: desiredState, updatedAt: nowIso }), auth.admin.username, nowIso)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: `collector.${action}`,
        target: "cricbuzz",
        detail: `Set collector policy state to ${desiredState}.`,
      });

      return adminJson({ success: true, state: desiredState }, 200, cors);
    }

    if (path === "/admin-api/api-config" && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "api.config.write");
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      if (!body) {
        return adminJson({ success: false, code: 400, message: "JSON body is required." }, 400, cors);
      }
      const cleanEntries = Object.entries(body);
      if (cleanEntries.some(([k]) => !isSafeSettingKey(k))) {
        return adminJson({ success: false, code: 400, message: "Invalid config key." }, 400, cors);
      }

      const sanitized = Object.fromEntries(cleanEntries.slice(0, 25));
      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `INSERT INTO admin_settings (setting_key, setting_value_json, updated_by, updated_at)
           VALUES ('api_config', ?, ?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET
             setting_value_json = excluded.setting_value_json,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(JSON.stringify(sanitized), auth.admin.username, nowIso)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "api_config.update",
        target: "api_config",
        detail: `Updated API config keys: ${Object.keys(sanitized).join(", ") || "none"}.`,
      });

      return adminJson({ success: true, data: sanitized }, 200, cors);
    }

    if (path === "/admin-api/cloudflare/metrics" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "metrics.read");
      if ("response" in auth) return auth.response;

      const [matchesCount, snapshotsCount, commentaryCount, activeSessions, collector] =
        await Promise.all([
          env.cricket_db.prepare(`SELECT COUNT(*) AS cnt FROM matches`).first<{ cnt: number }>(),
          env.cricket_db.prepare(`SELECT COUNT(*) AS cnt FROM match_snapshots`).first<{ cnt: number }>(),
          env.cricket_db.prepare(`SELECT COUNT(*) AS cnt FROM commentary`).first<{ cnt: number }>(),
          env.cricket_db
            .prepare(`SELECT COUNT(*) AS cnt FROM admin_sessions WHERE revoked_at IS NULL AND expires_at > ?`)
            .bind(new Date().toISOString())
            .first<{ cnt: number }>(),
          env.cricket_db
            .prepare(`SELECT collector_name, last_run, last_success, last_error, updated_at FROM collector_state WHERE collector_name = 'cricbuzz'`)
            .first(),
        ]);

      return adminJson(
        {
          success: true,
          data: {
            d1Rows: {
              matches: Number(matchesCount?.cnt || 0),
              matchSnapshots: Number(snapshotsCount?.cnt || 0),
              commentary: Number(commentaryCount?.cnt || 0),
              activeAdminSessions: Number(activeSessions?.cnt || 0),
            },
            collector: collector || null,
            workerAnalytics: {
              available: false,
              reason: "Cloudflare GraphQL Analytics API is not bound to this Worker.",
            },
          },
        },
        200,
        cors
      );
    }

    if (path === "/admin-api/alerts" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "alerts.read");
      if ("response" in auth) return auth.response;

      const rows = await env.cricket_db
        .prepare(
          `SELECT id, severity, category, title, message, is_read, read_by, read_at, created_at
           FROM admin_alerts
           ORDER BY created_at DESC
           LIMIT 100`
        )
        .all();

      return adminJson({ success: true, data: { alerts: rows.results || [] } }, 200, cors);
    }

    const alertReadMatch = path.match(/^\/admin-api\/alerts\/([^/]+)\/read$/);
    if (alertReadMatch && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "alerts.write");
      if ("response" in auth) return auth.response;

      const alertId = safeDecodePathId(alertReadMatch[1]);
      if (!alertId) {
        return adminJson({ success: false, code: 400, message: "Invalid alert ID." }, 400, cors);
      }
      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(`UPDATE admin_alerts SET is_read = 1, read_by = ?, read_at = ? WHERE id = ?`)
        .bind(auth.admin.username, nowIso, alertId)
        .run();

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "alert.read",
        target: alertId,
        detail: "Marked alert as read.",
      });

      return adminJson({ success: true, alertId, isRead: true }, 200, cors);
    }

    if (path === "/admin-api/audit-logs" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "audit.read");
      if ("response" in auth) return auth.response;

      const rawLimit = Number(url.searchParams.get("limit") || 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 100;
      const rows = await env.cricket_db
        .prepare(
          `SELECT id, actor_user_id, actor_username, action, target, detail, created_at
           FROM admin_audit_logs
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .bind(limit)
        .all();

      return adminJson({ success: true, data: { logs: rows.results || [] } }, 200, cors);
    }

    if (path === "/admin-api/settings" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "settings.read");
      if ("response" in auth) return auth.response;

      const rows = await env.cricket_db
        .prepare(`SELECT setting_key, setting_value_json, updated_by, updated_at FROM admin_settings`)
        .all<{ setting_key: string; setting_value_json: string; updated_by: string | null; updated_at: string }>();

      const settings: Record<string, unknown> = {};
      for (const row of rows.results || []) {
        if (isSafeSettingKey(row.setting_key)) {
          settings[row.setting_key] = safeParseJson(row.setting_value_json, null);
        }
      }

      return adminJson({ success: true, data: { settings } }, 200, cors);
    }

    if (path === "/admin-api/settings" && method === "PUT") {
      const auth = await requireAuth(request, env, cors, "settings.write");
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      if (!body) {
        return adminJson({ success: false, code: 400, message: "JSON body is required." }, 400, cors);
      }

      const entries = Object.entries(body).slice(0, 25);
      if (!entries.length || entries.some(([k]) => !isSafeSettingKey(k))) {
        return adminJson({ success: false, code: 400, message: "Invalid setting key." }, 400, cors);
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db.batch(
        entries.map(([key, value]) =>
          env.cricket_db
            .prepare(
              `INSERT INTO admin_settings (setting_key, setting_value_json, updated_by, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(setting_key) DO UPDATE SET
                 setting_value_json = excluded.setting_value_json,
                 updated_by = excluded.updated_by,
                 updated_at = excluded.updated_at`
            )
            .bind(key, JSON.stringify(value), auth.admin.username, nowIso)
        )
      );

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "settings.update",
        target: "admin_settings",
        detail: `Updated keys: ${entries.map(([k]) => k).join(", ")}.`,
      });

      return adminJson({ success: true, updated: entries.length }, 200, cors);
    }

    if (path === "/admin-api/users" && method === "GET") {
      const auth = await requireAuth(request, env, cors, "users.read");
      if ("response" in auth) return auth.response;

      const [users, roles] = await Promise.all([
        env.cricket_db
          .prepare(
            `SELECT id, username, display_name, role_id, is_active, last_login_at, password_changed_at, created_at, updated_at
             FROM admin_users
             ORDER BY created_at ASC`
          )
          .all(),
        env.cricket_db
          .prepare(`SELECT id, name, description FROM admin_roles ORDER BY id ASC`)
          .all(),
      ]);

      return adminJson(
        {
          success: true,
          data: {
            users: users.results || [],
            roles: roles.results || [],
          },
        },
        200,
        cors
      );
    }

    if (path === "/admin-api/users" && method === "POST") {
      const auth = await requireAuth(request, env, cors, "users.manage");
      if ("response" in auth) return auth.response;

      const body = await readJsonBody(request);
      const username = validateUsername(body?.username);
      const password = validatePassword(body?.password);
      const roleId = typeof body?.roleId === "string" ? (body.roleId.toUpperCase() as AdminRoleId) : ("VIEWER" as AdminRoleId);
      const displayName =
        typeof body?.displayName === "string" && body.displayName.trim()
          ? body.displayName.trim().slice(0, 80)
          : username || "";

      if (!username || !password || !VALID_ROLES.has(roleId)) {
        return adminJson(
          {
            success: false,
            code: 400,
            message: `Valid username, password (min ${MIN_PASSWORD_LENGTH} chars), and roleId are required.`,
          },
          400,
          cors
        );
      }

      if (roleId === "SUPER_ADMIN" && auth.admin.roleId !== "SUPER_ADMIN") {
        return adminJson(
          { success: false, code: 403, message: "Only a SUPER_ADMIN may create another SUPER_ADMIN." },
          403,
          cors
        );
      }

      const id = generateId("usr");
      const hash = await hashPasswordForAuth(env, password);
      const nowIso = new Date().toISOString();

      try {
        await env.cricket_db
          .prepare(
            `INSERT INTO admin_users (id, username, display_name, role_id, password_hash, is_active, password_changed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .bind(id, username, displayName, roleId, hash, nowIso, nowIso, nowIso)
          .run();
      } catch {
        return adminJson({ success: false, code: 409, message: "Username already exists." }, 409, cors);
      }

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "users.create",
        target: username,
        detail: `Created user with role ${roleId}.`,
      });

      return adminJson(
        { success: true, user: { id, username, displayName, roleId, isActive: true } },
        201,
        cors
      );
    }

    const userPatchMatch = path.match(/^\/admin-api\/users\/([^/]+)$/);
    if (userPatchMatch && method === "PATCH") {
      const auth = await requireAuth(request, env, cors, "users.manage");
      if ("response" in auth) return auth.response;

      const targetId = safeDecodePathId(userPatchMatch[1]);
      if (!targetId) {
        return adminJson({ success: false, code: 400, message: "Invalid user ID." }, 400, cors);
      }
      const body = await readJsonBody(request);
      if (!body) {
        return adminJson({ success: false, code: 400, message: "JSON body is required." }, 400, cors);
      }

      const target = await env.cricket_db
        .prepare(`SELECT id, username, display_name, role_id, is_active FROM admin_users WHERE id = ? LIMIT 1`)
        .bind(targetId)
        .first<{ id: string; username: string; display_name: string; role_id: AdminRoleId; is_active: number }>();

      if (!target) {
        return adminJson({ success: false, code: 404, message: "User not found." }, 404, cors);
      }

      const nextRole =
        typeof body.roleId === "string"
          ? (body.roleId.toUpperCase() as AdminRoleId)
          : target.role_id;
      const nextActive = typeof body.isActive === "boolean" ? (body.isActive ? 1 : 0) : target.is_active;
      const nextDisplayName =
        typeof body.displayName === "string" && body.displayName.trim()
          ? body.displayName.trim().slice(0, 80)
          : target.display_name;

      if (!VALID_ROLES.has(nextRole)) {
        return adminJson({ success: false, code: 400, message: "Invalid roleId." }, 400, cors);
      }

      if (targetId === auth.admin.userId && (nextActive !== 1 || nextRole !== auth.admin.roleId)) {
        return adminJson(
          { success: false, code: 400, message: "You cannot deactivate or change the role of your own account." },
          400,
          cors
        );
      }

      if (
        (target.role_id === "SUPER_ADMIN" || nextRole === "SUPER_ADMIN") &&
        auth.admin.roleId !== "SUPER_ADMIN"
      ) {
        return adminJson(
          { success: false, code: 403, message: "Only a SUPER_ADMIN may modify SUPER_ADMIN accounts." },
          403,
          cors
        );
      }

      if (target.role_id === "SUPER_ADMIN" && (nextRole !== "SUPER_ADMIN" || nextActive !== 1)) {
        const countRow = await env.cricket_db
          .prepare(`SELECT COUNT(*) AS cnt FROM admin_users WHERE role_id = 'SUPER_ADMIN' AND is_active = 1`)
          .first<{ cnt: number }>();
        if (Number(countRow?.cnt || 0) <= 1) {
          return adminJson(
            { success: false, code: 400, message: "Cannot demote or deactivate the last active SUPER_ADMIN." },
            400,
            cors
          );
        }
      }

      const nowIso = new Date().toISOString();
      await env.cricket_db
        .prepare(
          `UPDATE admin_users SET display_name = ?, role_id = ?, is_active = ?, updated_at = ? WHERE id = ?`
        )
        .bind(nextDisplayName, nextRole, nextActive, nowIso, targetId)
        .run();

      // Revoke active sessions immediately whenever a user is deactivated OR their role changes
      if (nextActive === 0 || nextRole !== target.role_id) {
        await revokeAllUserSessions(env, targetId);
      }

      await writeAuditLog(env, {
        actorUserId: auth.admin.userId,
        actorUsername: auth.admin.username,
        action: "users.update",
        target: target.username,
        detail: `role=${nextRole}, active=${nextActive === 1}.`,
      });

      return adminJson(
        {
          success: true,
          user: { id: targetId, username: target.username, displayName: nextDisplayName, roleId: nextRole, isActive: nextActive === 1 },
        },
        200,
        cors
      );
    }

    return adminJson(
      { success: false, code: 404, message: "Admin API endpoint not found." },
      404,
      cors
    );
  } catch (error) {
    if (error instanceof VerifierUnavailableError) {
      return adminJson(
        {
          success: false,
          code: 503,
          message: "Authentication verification service is temporarily unavailable.",
        },
        503,
        cors
      );
    }
    console.error("Admin API error:", error instanceof Error ? error.message : String(error));
    return adminJson(
      { success: false, code: 500, message: "Internal server error" },
      500,
      cors
    );
  }
}
