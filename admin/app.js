/* Wicketly Admin Control Center — Real Auth & RBAC Controller
 * - Uses HttpOnly, Secure, SameSite session cookies via AdminApiClient.
 * - Never stores passwords or session tokens in localStorage or sessionStorage.
 * - Never simulates authentication or displays fake data.
 */
(function () {
  "use strict";

  const { escapeHtml: esc } = window.AdminData;
  const api = window.AdminApiClient;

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
      apiAvailable: false,
      authenticated: false,
      bootstrapAvailable: false,
      bootstrapRequiresToken: false,
      user: null,
      reason: "Checking Admin API session…"
    },
    data: {
      summary: null,
      matches: null,
      metrics: null,
      alerts: null,
      auditLogs: null,
      settings: null,
      users: null
    },
    ui: {
      authError: "",
      priority: { search: "", statusFilter: "All" },
      visibility: { search: "", statusFilter: "All" },
      matches: { search: "", statusFilter: "All" },
      directoryTab: "teams",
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
    window.setTimeout(() => el.remove(), 3400);
  }

  function clearData() {
    ctx.data = {
      summary: null,
      matches: null,
      metrics: null,
      alerts: null,
      auditLogs: null,
      settings: null,
      users: null
    };
  }

  function hasPerm(perm) {
    return Boolean(ctx.auth.user?.permissions?.includes(perm));
  }

  async function loadAuthorizedData() {
    if (!ctx.auth.authenticated) return;
    const tasks = [];

    if (hasPerm("dashboard.read")) {
      tasks.push(api.call("dashboardSummary").then((r) => { if (r.ok) ctx.data.summary = r.data.data; }));
    }
    if (hasPerm("matches.read")) {
      tasks.push(api.call("matchesList").then((r) => { if (r.ok) ctx.data.matches = r.data.data.matches; }));
    }
    if (hasPerm("metrics.read")) {
      tasks.push(api.call("cloudflareUsage").then((r) => { if (r.ok) ctx.data.metrics = r.data.data; }));
    }
    if (hasPerm("alerts.read")) {
      tasks.push(api.call("alertsList").then((r) => { if (r.ok) ctx.data.alerts = r.data.data.alerts; }));
    }
    if (hasPerm("audit.read")) {
      tasks.push(api.call("auditLogs").then((r) => { if (r.ok) ctx.data.auditLogs = r.data.data.logs; }));
    }
    if (hasPerm("settings.read")) {
      tasks.push(api.call("settingsRead").then((r) => { if (r.ok) ctx.data.settings = r.data.data.settings; }));
    }
    if (hasPerm("users.read")) {
      tasks.push(api.call("usersList").then((r) => { if (r.ok) ctx.data.users = r.data.data.users; }));
    }

    await Promise.all(tasks);
    render();
  }

  async function checkSession(notify = false) {
    ctx.auth.checking = true;
    render();

    const res = await api.getSession();
    ctx.auth.checking = false;

    if (!res.ok) {
      ctx.auth.apiAvailable = false;
      ctx.auth.authenticated = false;
      ctx.auth.user = null;
      ctx.auth.bootstrapAvailable = false;
      ctx.auth.reason = res.error || "Admin API backend is not connected on this origin.";
      clearData();
      render();
      if (notify) showToast(ctx.auth.reason, "warn");
      return;
    }

    ctx.auth.apiAvailable = true;
    if (res.data.authenticated && res.data.user) {
      ctx.auth.authenticated = true;
      ctx.auth.user = res.data.user;
      ctx.auth.bootstrapAvailable = false;
      ctx.auth.reason = "Authenticated";
      ctx.ui.authError = "";
      render();
      await loadAuthorizedData();
      if (notify) showToast(`Signed in as ${res.data.user.username}.`, "ok");
    } else {
      ctx.auth.authenticated = false;
      ctx.auth.user = null;
      ctx.auth.bootstrapAvailable = Boolean(res.data.bootstrapAvailable);
      ctx.auth.bootstrapRequiresToken = Boolean(res.data.bootstrapRequiresToken);
      ctx.auth.reason = "Sign in required.";
      clearData();
      render();
      if (notify) showToast("No active admin session.", "warn");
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
      ? ctx.auth.user.username
      : ctx.auth.checking
        ? "Checking…"
        : ctx.auth.apiAvailable
          ? "Signed Out"
          : "API Offline";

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
            <div class="session-sub">${ctx.auth.authenticated ? esc(ctx.auth.user.role) : "HttpOnly session cookie auth"}</div>
            ${ctx.auth.authenticated
              ? `<button type="button" class="sidebar-footer-btn" data-action="logout">Sign Out</button>`
              : `<button type="button" class="sidebar-footer-btn" data-action="nav" data-route="users">Sign In</button>`}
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
                <span class="auth-label-long">Session:</span>
                <strong>${esc(authShort)}</strong>
              </span>
            </div>
          </header>

          ${!ctx.auth.authenticated ? `
            <div class="access-strip" role="status" aria-live="polite">
              <div class="access-strip-msg">
                <span class="status-dot is-${authTone}" aria-hidden="true"></span>
                <span><strong>${ctx.auth.apiAvailable ? "Authentication required:" : "Backend not connected:"}</strong> ${esc(ctx.auth.reason)}</span>
              </div>
              <div class="access-strip-actions">
                <button type="button" class="btn btn-sm" data-action="nav" data-route="users">Sign In</button>
                <button type="button" class="btn btn-sm" data-action="check-session" ${ctx.auth.checking ? "disabled" : ""}>Retry</button>
              </div>
            </div>
          ` : ""}

          <main class="content">
            ${viewFn(null, ctx)}
          </main>

          <footer class="console-footer">
            <span>Wicketly Admin Control Center · <span class="mono">/admin/</span></span>
            <span>Auth: D1 PBKDF2 + HttpOnly Cookie · No tokens in localStorage</span>
          </footer>
        </div>
      </div>
    `;
  }

  document.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "nav") return setRoute(btn.dataset.route || "dashboard");
    if (action === "nav-open") { navOpen = true; return render(); }
    if (action === "nav-close") { navOpen = false; return render(); }
    if (action === "check-session") return checkSession(true);
    if (action === "refresh-data") return loadAuthorizedData();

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
      return render();
    }

    if (action === "logout") {
      await api.logout();
      ctx.auth.authenticated = false;
      ctx.auth.user = null;
      ctx.ui.authError = "";
      clearData();
      showToast("Signed out.", "ok");
      return setRoute("users");
    }

    if (action === "refresh-match") {
      const id = btn.dataset.id;
      const r = await api.call("matchRefresh", { params: { id }, body: {} });
      showToast(r.ok ? r.data.message : r.error, r.ok ? "ok" : "warn");
      return;
    }

    if (action === "collector-action") {
      const act = btn.dataset.collectorAction;
      const r = await api.call("collectorControl", { params: { action: act }, body: {} });
      showToast(r.ok ? `Collector policy set to ${r.data.state}.` : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
      return;
    }

    if (action === "alert-read") {
      const id = btn.dataset.id;
      const r = await api.call("alertsMarkRead", { params: { id }, body: {} });
      showToast(r.ok ? "Alert marked as read." : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
    }
  });

  document.addEventListener("change", async (event) => {
    const el = event.target;
    const kind = el.dataset?.change;
    if (!kind) return;

    if (kind === "match-priority") {
      const id = el.dataset.id;
      const r = await api.call("matchPriority", { params: { id }, body: { priority: el.value } });
      showToast(r.ok ? `Priority updated to ${el.value}.` : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
      return;
    }

    if (kind === "match-visibility") {
      const id = el.dataset.id;
      const r = await api.call("matchVisibility", { params: { id }, body: { visibilityMode: el.value } });
      showToast(r.ok ? `Visibility updated to ${el.value}.` : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
    }
  });

  document.addEventListener("input", (event) => {
    const el = event.target;
    const kind = el.dataset?.input;
    if (!kind) return;
    if (kind === "priority-search") ctx.ui.priority.search = el.value;
    else if (kind === "visibility-search") ctx.ui.visibility.search = el.value;
    else if (kind === "matches-search") ctx.ui.matches.search = el.value;
    else if (kind === "audit-search") ctx.ui.auditSearch = el.value;
    else return;
    render();
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-submit]");
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.submit;
    const fd = new FormData(form);

    if (kind === "login") {
      ctx.ui.authError = "";
      const r = await api.login(String(fd.get("username") || ""), String(fd.get("password") || ""));
      form.reset();
      if (!r.ok) {
        ctx.ui.authError = r.error || "Sign in failed.";
        return render();
      }
      ctx.auth.authenticated = true;
      ctx.auth.user = r.data.user;
      ctx.auth.bootstrapAvailable = false;
      showToast(`Signed in as ${r.data.user.username}.`, "ok");
      setRoute("dashboard");
      await loadAuthorizedData();
      return;
    }

    if (kind === "bootstrap") {
      ctx.ui.authError = "";
      const payload = {
        username: String(fd.get("username") || ""),
        displayName: String(fd.get("displayName") || ""),
        password: String(fd.get("password") || "")
      };
      const token = String(fd.get("bootstrapToken") || "");
      const r = await api.bootstrap(payload, token || undefined);
      form.reset();
      if (!r.ok) {
        ctx.ui.authError = r.error || "Bootstrap failed.";
        return render();
      }
      ctx.auth.authenticated = true;
      ctx.auth.user = r.data.user;
      ctx.auth.bootstrapAvailable = false;
      showToast("Initial Super Admin created and signed in.", "ok");
      setRoute("dashboard");
      await loadAuthorizedData();
      return;
    }

    if (kind === "change-password") {
      const r = await api.changePassword(String(fd.get("currentPassword") || ""), String(fd.get("newPassword") || ""));
      form.reset();
      showToast(r.ok ? "Password updated." : r.error, r.ok ? "ok" : "danger");
      return;
    }

    if (kind === "create-user") {
      const r = await api.call("usersCreate", {
        body: {
          username: String(fd.get("username") || ""),
          password: String(fd.get("password") || ""),
          roleId: String(fd.get("roleId") || "VIEWER"),
          displayName: String(fd.get("displayName") || "")
        }
      });
      form.reset();
      showToast(r.ok ? `Created user ${r.data.user.username}.` : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
      return;
    }

    if (kind === "save-settings") {
      const r = await api.call("appSettings", {
        body: {
          maxHighPrioritySlots: Number(fd.get("maxHighPrioritySlots") || 4),
          defaultPriority: String(fd.get("defaultPriority") || "NORMAL"),
          hideFinishedAfterDays: Number(fd.get("hideFinishedAfterDays") || 3)
        }
      });
      showToast(r.ok ? "Settings saved to D1." : r.error, r.ok ? "ok" : "danger");
      if (r.ok) loadAuthorizedData();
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
  checkSession(false);
})();
