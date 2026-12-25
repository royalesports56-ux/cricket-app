/* Wicketly Admin Control Center — Cloudflare Worker API Client
 * Connects to the Cloudflare Worker /admin/api/* auth & RBAC backend.
 * - Uses HttpOnly, Secure, SameSite session cookies via credentials: "include".
 * - Sends the Worker's X-Admin-Request mutation guard header.
 * - Never stores passwords or session tokens in localStorage or sessionStorage.
 */
(function (global) {
  "use strict";

  const CSRF_HEADER_NAME = "X-Admin-Request";
  const CSRF_HEADER_VALUE = "1";

  const PLANNED_ENDPOINTS = {
    authStatus: "GET /admin/api/auth/status",
    authMe: "GET /admin/api/auth/me",
    authBootstrap: "POST /admin/api/auth/setup",
    authLogin: "POST /admin/api/auth/login",
    authLogout: "POST /admin/api/auth/logout",
    dashboardSummary: "GET /admin/api/dashboard",
    matchesList: "GET /admin/api/matches",
    matchLive: "GET /admin/api/matches/:id/live",
    matchPriority: "PUT /admin/api/matches/:id/priority",
    matchPriorityBulk: "POST /admin/api/matches/priority/bulk",
    matchVisibility: "PUT /admin/api/matches/:id/visibility",
    matchVisibilityBulk: "POST /admin/api/matches/visibility/bulk",
    seriesList: "GET /admin/api/series",
    seriesSettings: "GET /admin/api/series/:id/settings",
    seriesSettingsUpdate: "PUT /admin/api/series/:id/settings",
    collectorConfig: "GET /admin/api/collector/config",
    collectorConfigUpdate: "PUT /admin/api/collector/config",
    collectorStatus: "GET /admin/api/collector/status",
    collectorControl: "POST /admin/api/collector/actions",
    apiManagement: "GET /admin/api/api-management",
    cloudflareUsage: "GET /admin/api/cloudflare/metrics",
    alertsList: "GET /admin/api/notifications",
    alertsMarkRead: "PATCH /admin/api/notifications/:id/read",
    alertsCreate: "POST /admin/api/notifications",
    auditLogs: "GET /admin/api/audit-logs",
    settingsRead: "GET /admin/api/settings",
    appSettings: "PUT /admin/api/settings",
    usersList: "GET /admin/api/users",
    usersCreate: "POST /admin/api/users",
    usersUpdate: "PATCH /admin/api/users/:id",
    teamsList: "GET /admin/api/teams",
    playersList: "GET /admin/api/players"
  };

  function getApiBase() {
    if (typeof global.ADMIN_API_BASE === "string" && global.ADMIN_API_BASE.trim()) {
      return global.ADMIN_API_BASE.trim().replace(/\/+$/, "");
    }
    if (typeof document !== "undefined") {
      const meta = document.querySelector('meta[name="admin-api-base"]');
      if (meta && meta.content && meta.content.trim()) {
        return meta.content.trim().replace(/\/+$/, "");
      }
    }
    return "";
  }

  function resolveUrl(spec, params = {}) {
    const [method, rawPath] = String(spec).split(" ");
    let path = rawPath || "/";
    for (const [key, value] of Object.entries(params)) {
      path = path.replace(`:${key}`, encodeURIComponent(String(value)));
    }
    return { method: method || "GET", url: `${getApiBase()}${path}` };
  }

  async function callApi(routeKey, options = {}) {
    const spec = PLANNED_ENDPOINTS[routeKey];
    if (!spec) {
      return { ok: false, status: 0, unavailable: true, error: "Unknown API route key." };
    }

    const { method, url } = resolveUrl(spec, options.params);
    const headers = {
      Accept: "application/json",
      [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE
    };

    if (options.bootstrapToken) {
      headers["X-Admin-Setup-Secret"] = String(options.bootstrapToken);
    }

    let body;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    try {
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers,
        body
      });

      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          status: res.status,
          unavailable: true,
          route: spec,
          error: "Admin API backend is not connected on this origin."
        };
      }

      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          unavailable: false,
          route: spec,
          data,
          error: (data && data.message) || `Request failed (HTTP ${res.status})`
        };
      }

      return { ok: true, status: res.status, unavailable: false, route: spec, data };
    } catch (_err) {
      return {
        ok: false,
        status: 0,
        unavailable: true,
        route: spec,
        error: "Unable to reach the Admin API backend."
      };
    }
  }

  function normalizeAdminUser(raw) {
    const source = raw?.user || raw?.admin || raw || {};
    return {
      ...source,
      username: source.username || source.display_name ||
        source.displayName || source.email || source.subject || "Admin",
      email: source.email || "",
      role: source.role || source.role_key || "admin",
      permissions: Array.isArray(source.permissions) ? source.permissions : []
    };
  }
  global.AdminApiClient = {
    mode: "custom-session-cookie",
    authMethod: "Username & Password (HttpOnly Session Cookie)",
    plannedEndpoints: PLANNED_ENDPOINTS,
    call: callApi,
    getSession: async () => {
      const status = await callApi("authStatus");
      if (!status.ok) return status;
      const statusData = status.data?.data || status.data || {};
      const me = await callApi("authMe");
      if (me.ok) {
        const meData = me.data?.data || me.data || {};
        return { ...me, data: { authenticated: true, user: normalizeAdminUser(meData),
          bootstrapAvailable: false, bootstrapRequiresToken: false } };
      }
      if (me.status !== 401 && me.status !== 403) return me;
      return { ...status, data: {
        authenticated: false,
        bootstrapAvailable: Boolean(statusData.setupRequired ?? statusData.setup_required ?? statusData.bootstrapAvailable ?? statusData.needsSetup),
        bootstrapRequiresToken: Boolean(statusData.setupRequiresSecret ?? statusData.setup_requires_secret ?? statusData.bootstrapRequiresToken)
      }};
    },
    bootstrap: (payload, bootstrapToken) =>
      callApi("authBootstrap", { body: payload, bootstrapToken }),
    login: async (username, password) => {
      const result = await callApi("authLogin", { body: { username, password } });
      if (!result.ok) return result;
      const payload = result.data?.data || result.data || {};
      return { ...result, data: { ...payload, user: normalizeAdminUser(payload) } };
    },
    logout: () => callApi("authLogout", { body: {} }),
    changePassword: () => ({ ok: false, error: "Password-change endpoint is not available in the current Worker API." })
  };
})(window);
