/* Wicketly Admin Control Center — Flat Operations Console Controller
 * Authentication: Cloudflare Access JWT only.
 * - Zero email/password login.
 * - Zero client-side auth bypass or simulated session creation.
 * - Zero sample data presented as live data.
 */
(function () {
  "use strict";

  const { escapeHtml: esc } = window.AdminData;

  const ICONS = {
    dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>`,
    priority: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`,
    visibility: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    matches: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
    scoreboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14"/><path d="M8 21h8M12 18v3M7 10h4M15 10h2M7 13h10"/></svg>`,
    series: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
    "teams-players": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    api: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m18 16 4-4-4-4M6 8l-4 4 4 4M14.5 4l-5 16"/></svg>`,
    cloudflare: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`,
    collector: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
    alerts: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`,
    users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>`,
    audit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
    settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`
  };

  const NAV_GROUPS = [
    {
      label: "Operations",
      items: [
        { route: "dashboard", label: "Dashboard" },
        { route: "priority", label: "Match Priority" },
        { route: "visibility", label: "App Match Visibility" },
        { route: "matches", label: "All Matches" },
        { route: "scoreboard", label: "Live Scoreboard" }
      ]
    },
    {
      label: "Catalog & Feeds",
      items: [
        { route: "series", label: "Series & Tournaments" },
        { route: "teams-players", label: "Teams & Players" },
        { route: "api", label: "API Management" }
      ]
    },
    {
      label: "Infrastructure",
      items: [
        { route: "cloudflare", label: "Cloudflare Monitor" },
        { route: "collector", label: "Data Collector" },
        { route: "alerts", label: "Notifications & Alerts" }
      ]
    },
    {
      label: "Administration",
      items: [
        { route: "users", label: "Admin Users & Permissions" },
        { route: "audit", label: "Audit Logs" },
        { route: "settings", label: "App Settings" }
      ]
    }
  ];

  const ROUTE_TITLES = {};
  NAV_GROUPS.forEach((g) => g.items.forEach((i) => { ROUTE_TITLES[i.route] = i.label; }));

  let currentRoute = getRouteFromHash();
  let navOpen = false;

  const ctx = {
    auth: {
      checking: false,
      authenticated: false,
      available: false,
      status: 0,
      endpoint: window.AdminApiClient.plannedEndpoints.dashboardSummary,
      checkedAt: null,
      reason: "Cloudflare Access JWT verification has not completed."
    },
    ui: {
      priority: { search: "", statusFilter: "All" },
      visibility: { search: "", statusFilter: "All" },
      matches: { search: "", statusFilter: "All" },
      directoryTab: "teams",
      alertFilter: "All",
      auditSearch: ""
    }
  };

  function getRouteFromHash() {
    const raw = (window.location.hash || "").replace(/^#\/?/, "").trim();
    return ROUTE_TITLES[raw] ? raw : "dashboard";
  }

  function setRoute(route, opts = {}) {
    if (!ROUTE_TITLES[route]) route = "dashboard";
    currentRoute = route;
    if (!opts.skipHash) {
      try {
        window.history.replaceState(null, "", `#/${route}`);
      } catch (_err) {
        window.location.hash = `#/${route}`;
      }
    }
    navOpen = false;
    render();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function showToast(message, tone = "default") {
    const root = document.getElementById("adminToastRoot");
    if (!root) return;
    const el = document.createElement("div");
    el.className = `toast${tone !== "default" ? ` is-${tone}` : ""}`;
    el.textContent = message;
    root.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 3200);
  }

  async function verifyAccessSession(notify = false) {
    if (ctx.auth.checking) return;
    ctx.auth.checking = true;
    render();

    const result = await window.AdminApiClient.checkAccessSession();
    ctx.auth = {
      checking: false,
      authenticated: Boolean(result.authenticated),
      available: Boolean(result.available),
      status: result.status || 0,
      endpoint: result.endpoint,
      checkedAt: result.checkedAt,
      reason: result.reason
    };

    render();
    if (notify) {
      if (ctx.auth.authenticated) {
        showToast("Cloudflare Access JWT session verified.", "ok");
      } else {
        showToast(ctx.auth.reason || "Access JWT not verified.", "warn");
      }
    }
  }

  function renderBrandLogo() {
    return `
      <div class="brand-lockup">
        <span class="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V6l4 6 4-6 4 6 4-6v12"/></svg>
        </span>
        <span class="brand-wordmark">Wicketly Ops</span>
      </div>
    `;
  }

  function render() {
    const mount = document.getElementById("adminApp");
    if (!mount) return;

    const viewFn = window.AdminViews[currentRoute] || window.AdminViews.dashboard;
    const activeTitle = ROUTE_TITLES[currentRoute] || "Dashboard";
    const authTone = ctx.auth.authenticated ? "ok" : ctx.auth.checking ? "muted" : "warn";
    const authShort = ctx.auth.authenticated
      ? "Access Verified"
      : ctx.auth.checking
        ? "Checking…"
        : "Unauthenticated";

    mount.innerHTML = `
      <div class="app-shell${navOpen ? " is-nav-open" : ""}">
        <div class="sidebar-backdrop" data-action="nav-close"></div>

        <aside class="sidebar" aria-label="Operations navigation">
          <div class="sidebar-header">
            ${renderBrandLogo()}
            <button type="button" class="sidebar-close" data-action="nav-close" aria-label="Close menu">✕</button>
          </div>

          <nav class="sidebar-nav">
            ${NAV_GROUPS.map((group) => `
              <div class="nav-group">
                <div class="nav-group-label">${esc(group.label)}</div>
                ${group.items.map((item) => `
                  <button type="button" class="nav-item ${currentRoute === item.route ? "is-active" : ""}" data-action="nav" data-route="${esc(item.route)}">
                    ${ICONS[item.route] || ""}
                    <span class="nav-item-label">${esc(item.label)}</span>
                  </button>
                `).join("")}
              </div>
            `).join("")}
          </nav>

          <div class="sidebar-footer">
            <div class="session-status-line">
              <span class="status-dot is-${authTone}" aria-hidden="true"></span>
              <span>${esc(authShort)}</span>
            </div>
            <div class="session-sub">Cloudflare Access JWT required for live data and mutations.</div>
            <button type="button" class="sidebar-footer-btn" data-action="check-access" ${ctx.auth.checking ? "disabled" : ""}>
              ${ctx.auth.checking ? "Checking Access…" : "Check Access Session"}
            </button>
          </div>
        </aside>

        <div class="main-col">
          <header class="topbar">
            <div class="topbar-left">
              <button type="button" class="menu-toggle" data-action="nav-open" aria-label="Open navigation">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
              </button>
              <div class="breadcrumb">
                <span class="nowrap">Operations Console</span>
                <span aria-hidden="true">/</span>
                <span class="breadcrumb-title">${esc(activeTitle)}</span>
              </div>
            </div>
            <div class="topbar-right">
              <span class="auth-inline-indicator">
                <span class="status-dot is-${authTone}" aria-hidden="true"></span>
                <span class="auth-label-long">Cloudflare Access:</span>
                <strong>${esc(authShort)}</strong>
              </span>
            </div>
          </header>

          ${!ctx.auth.authenticated ? `
            <div class="access-strip" role="status" aria-live="polite">
              <div class="access-strip-msg">
                <span class="status-dot is-${authTone}" aria-hidden="true"></span>
                <span><strong>Cloudflare Access JWT required:</strong> ${esc(ctx.auth.reason)}</span>
              </div>
              <div class="access-strip-actions">
                <button type="button" class="btn btn-sm" data-action="nav" data-route="users">Auth Details</button>
                <button type="button" class="btn btn-sm" data-action="check-access" ${ctx.auth.checking ? "disabled" : ""}>
                  ${ctx.auth.checking ? "Checking…" : "Retry"}
                </button>
              </div>
            </div>
          ` : ""}

          <main class="content">
            ${viewFn(null, ctx)}
          </main>

          <footer class="console-footer">
            <span>Wicketly Admin Control Center · Standalone route <span class="mono">/admin/</span></span>
            <span>Auth: Cloudflare Access JWT · No email/password login · API contract preserved</span>
          </footer>
        </div>
      </div>
    `;
  }

  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "nav") {
      setRoute(btn.dataset.route || "dashboard");
      return;
    }

    if (action === "nav-open") {
      navOpen = true;
      render();
      return;
    }

    if (action === "nav-close") {
      navOpen = false;
      render();
      return;
    }

    if (action === "check-access") {
      verifyAccessSession(true);
      return;
    }

    if (action === "filter-status") {
      const view = btn.dataset.view;
      if (view && ctx.ui[view]) {
        ctx.ui[view].statusFilter = btn.dataset.value || "All";
        render();
      }
      return;
    }

    if (action === "set-dir-tab") {
      ctx.ui.directoryTab = btn.dataset.tab || "teams";
      render();
      return;
    }

    if (action === "set-alert-filter") {
      ctx.ui.alertFilter = btn.dataset.value || "All";
      render();
      return;
    }

    if (action === "blocked-mutation") {
      const endpoint = btn.dataset.endpoint || "";
      showToast(
        endpoint
          ? `Unavailable: ${endpoint} requires an authenticated Cloudflare Access JWT session.`
          : "Unavailable: Cloudflare Access JWT session required.",
        "warn"
      );
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navOpen) {
      navOpen = false;
      render();
    }
  });

  window.addEventListener("hashchange", () => {
    const next = getRouteFromHash();
    if (next !== currentRoute) setRoute(next, { skipHash: true });
  });

  render();
  verifyAccessSession(false);
})();
