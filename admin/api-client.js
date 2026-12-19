/* Wicketly Admin Control Center — Future Cloudflare Worker / D1 Integration Adapter
 * Currently operates strictly in PROTOTYPE MODE.
 * No production credentials, tokens, or live backend endpoints are called here.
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

  function createAdapter() {
    return {
      mode: "prototype",
      connected: false,
      plannedEndpoints: PLANNED_ENDPOINTS,
      /* Placeholder contract for future server-side integration.
       * When approved, implement fetch() calls to your authenticated Worker routes
       * using HttpOnly session cookies — never store Cloudflare API tokens in the browser.
       */
      async request(routeKey, payload) {
        return {
          ok: true,
          prototype: true,
          route: PLANNED_ENDPOINTS[routeKey] || routeKey,
          payload: payload ?? null,
          timestamp: new Date().toISOString()
        };
      }
    };
  }

  global.AdminApiClient = createAdapter();
})(window);
