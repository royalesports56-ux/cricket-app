/* Wicketly Admin Control Center — Worker / D1 Integration Adapter
 * Preserves existing PLANNED_ENDPOINTS paths verbatim.
 * Authentication uses Cloudflare Access JWT (Cf-Access-Jwt-Assertion / CF_Authorization).
 * No email/password login, no client-side bypass, and no simulated authentication.
 */
(function (global) {
  "use strict";

  const PLANNED_ENDPOINTS = {
    authLogin: "POST /admin-api/auth/login",
    authLogout: "POST /admin-api/auth/logout",
    authChangePassword: "POST /admin-api/auth/password",
    dashboardSummary: "GET /admin-api/summary",
    matchesList: "GET /admin-api/matches",
    matchPriority: "PATCH /admin-api/matches/:id/priority",
    matchPriorityBulk: "POST /admin-api/matches/priority/bulk",
    matchVisibility: "PATCH /admin-api/matches/:id/visibility",
    matchVisibilityBulk: "POST /admin-api/matches/visibility/bulk",
    matchRefresh: "POST /admin-api/matches/:id/refresh",
    seriesVisibility: "PATCH /admin-api/series/:id/visibility",
    collectorControl: "POST /admin-api/collector/:action",
    apiConfig: "PATCH /admin-api/api-config",
    cloudflareUsage: "GET /admin-api/cloudflare/metrics",
    alertsMarkRead: "PATCH /admin-api/alerts/:id/read",
    auditLogs: "GET /admin-api/audit-logs",
    appSettings: "PUT /admin-api/settings"
  };

  function parseEndpoint(spec) {
    const [method, ...rest] = String(spec || "").split(" ");
    return { method: method || "GET", path: rest.join(" ") || "/" };
  }

  function createAdapter() {
    const adapter = {
      mode: "access-jwt-required",
      authMethod: "Cloudflare Access JWT",
      connected: false,
      plannedEndpoints: PLANNED_ENDPOINTS,

      /* Honest Cloudflare Access JWT check against existing GET /admin-api/summary.
       * Sends credentials: "include" so CF_Authorization cookie / Access headers pass through.
       * Never fabricates a successful session when unreachable, 401/403, 404, or non-JSON.
       */
      async checkAccessSession() {
        const endpoint = PLANNED_ENDPOINTS.dashboardSummary;
        const { path } = parseEndpoint(endpoint);
        const checkedAt = new Date().toISOString();

        try {
          const res = await fetch(path, {
            method: "GET",
            credentials: "include",
            headers: { Accept: "application/json" }
          });

          const contentType = (res.headers.get("content-type") || "").toLowerCase();
          if (res.status === 401 || res.status === 403) {
            adapter.connected = false;
            return {
              authenticated: false,
              available: true,
              status: res.status,
              endpoint,
              checkedAt,
              reason: "Cloudflare Access JWT missing or rejected by the Worker."
            };
          }

          if (!res.ok || !contentType.includes("application/json")) {
            adapter.connected = false;
            return {
              authenticated: false,
              available: false,
              status: res.status,
              endpoint,
              checkedAt,
              reason: "Admin API endpoint is not connected on this origin."
            };
          }

          const data = await res.json();
          if (!data || typeof data !== "object") {
            adapter.connected = false;
            return {
              authenticated: false,
              available: false,
              status: res.status,
              endpoint,
              checkedAt,
              reason: "Unexpected response format from Admin API."
            };
          }

          adapter.connected = true;
          return {
            authenticated: true,
            available: true,
            status: res.status,
            endpoint,
            checkedAt,
            reason: "Verified via Cloudflare Access JWT.",
            data
          };
        } catch (_err) {
          adapter.connected = false;
          return {
            authenticated: false,
            available: false,
            status: 0,
            endpoint,
            checkedAt,
            reason: "Network error or Admin API unavailable on this origin."
          };
        }
      },

      async request(routeKey, payload) {
        const spec = PLANNED_ENDPOINTS[routeKey];
        if (!spec) {
          return {
            ok: false,
            unavailable: true,
            error: "Unknown endpoint key.",
            timestamp: new Date().toISOString()
          };
        }
        return {
          ok: false,
          unavailable: true,
          route: spec,
          payload: payload ?? null,
          error: "Cloudflare Access JWT session required; backend API is not connected.",
          timestamp: new Date().toISOString()
        };
      }
    };

    return adapter;
  }

  global.AdminApiClient = createAdapter();
})(window);
