/* Wicketly Admin Control Center — Real Worker API Client
 * Connects to the Cloudflare Worker /admin-api/* custom auth & RBAC backend.
 * - Uses HttpOnly, Secure, SameSite session cookies via credentials: "include".
 * - Sends X-Requested-With: WicketlyAdmin CSRF header on all requests.
 * - Never stores passwords or session tokens in localStorage or sessionStorage.
 */
(function (global) {
  "use strict";

  const CSRF_HEADER_NAME = "X-Requested-With";
  const CSRF_HEADER_VALUE = "WicketlyAdmin";

  const PLANNED_ENDPOINTS = {
    authSession: "GET /admin-api/auth/session",
    authBootstrap: "POST /admin-api/auth/bootstrap",
    authLogin: "POST /admin-api/auth/login",
    authLogout: "POST /admin-api/auth/logout",
    authChangePassword: "POST /admin-api/auth/password",
    dashboardSummary: "GET /admin-api/summary",
    matchesList: "GET /admin-api/matches",
    matchLive: "GET /matches/:id/live",
    matchPriority: "PATCH /admin-api/matches/:id/priority",
    matchPriorityBulk: "POST /admin-api/matches/priority/bulk",
    matchVisibility: "PATCH /admin-api/matches/:id/visibility",
    matchVisibilityBulk: "POST /admin-api/matches/visibility/bulk",
    matchRefresh: "POST /admin-api/matches/:id/refresh",
    seriesVisibility: "PATCH /admin-api/series/:id/visibility",
    collectorControl: "POST /admin-api/collector/:action",
    apiConfig: "PATCH /admin-api/api-config",
    cloudflareUsage: "GET /admin-api/cloudflare/metrics",
    alertsList: "GET /admin-api/alerts",
    alertsMarkRead: "PATCH /admin-api/alerts/:id/read",
    auditLogs: "GET /admin-api/audit-logs",
    settingsRead: "GET /admin-api/settings",
    appSettings: "PUT /admin-api/settings",
    usersList: "GET /admin-api/users",
    usersCreate: "POST /admin-api/users",
    usersUpdate: "PATCH /admin-api/users/:id"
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
      headers["X-Bootstrap-Token"] = String(options.bootstrapToken);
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

  global.AdminApiClient = {
    mode: "custom-session-cookie",
    authMethod: "Username & Password (HttpOnly Session Cookie)",
    plannedEndpoints: PLANNED_ENDPOINTS,
    call: callApi,
    getSession: () => callApi("authSession"),
    bootstrap: (payload, bootstrapToken) =>
      callApi("authBootstrap", { body: payload, bootstrapToken }),
    login: (username, password) =>
      callApi("authLogin", { body: { username, password } }),
    logout: () => callApi("authLogout", { body: {} }),
    changePassword: (currentPassword, newPassword) =>
      callApi("authChangePassword", { body: { currentPassword, newPassword } })
  };
})(window);
