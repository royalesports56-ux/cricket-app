/* Wicketly Admin Control Center — Application Controller (Standalone Prototype) */
(function () {
  "use strict";

  const {
    loadState,
    saveState,
    resetState,
    computeEffectiveVisibility,
    getMatchStats,
    formatClock,
    escapeHtml: esc
  } = window.AdminData;

  const ICONS = {
    dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
    priority: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`,
    visibility: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    matches: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
    scoreboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3M7 10h4M15 10h2M7 13h10"/></svg>`,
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

  let state = loadState();
  let currentRoute = getRouteFromHash();
  let navOpen = false;
  let loginRole = "Super Admin";
  let pendingModalConfirm = null;

  const ctx = {
    ui: {
      priority: { search: "", statusFilter: "All", prioFilter: "All", sortBy: "status" },
      visibility: { search: "", statusFilter: "All", visFilter: "All", sortBy: "status" },
      matches: { search: "", statusFilter: "All", sortBy: "status" },
      scoreboardMatchId: null,
      directoryTab: "teams",
      directorySearch: "",
      alertFilter: "All",
      auditSearch: ""
    },
    selections: {
      priority: new Set(),
      visibility: new Set()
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

  function persist() {
    saveState(state);
  }

  function logAudit(action, target, detail) {
    const actor = state.session?.name || "Admin User";
    const role = state.session?.role || "Admin";
    state.auditLogs.unshift({
      id: `aud-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      at: new Date().toISOString(),
      actor,
      role,
      action,
      target,
      detail
    });
    if (state.auditLogs.length > 150) state.auditLogs.length = 150;
  }

  function showToast(message, tone = "default") {
    const root = document.getElementById("adminToastRoot");
    if (!root) return;
    const el = document.createElement("div");
    el.className = `toast${tone !== "default" ? ` is-${tone}` : ""}`;
    el.innerHTML = `<span>${esc(message)}</span>`;
    root.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 3200);
  }

  function closeModal() {
    pendingModalConfirm = null;
    const root = document.getElementById("adminModalRoot");
    if (root) root.innerHTML = "";
  }

  function openConfirmModal({ title, body, confirmLabel = "Confirm", tone = "primary", onConfirm }) {
    pendingModalConfirm = onConfirm;
    const root = document.getElementById("adminModalRoot");
    if (!root) return;
    const btnClass = tone === "danger" ? "btn-danger" : "btn-primary";
    root.innerHTML = `
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
          <div class="modal-header">
            <h3 id="modalTitle">${esc(title)}</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-action="modal-close" aria-label="Close">✕</button>
          </div>
          <div class="modal-body">${body}</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-sm" data-action="modal-close">Cancel</button>
            <button type="button" class="btn ${btnClass} btn-sm" data-action="modal-confirm">${esc(confirmLabel)}</button>
          </div>
        </div>
      </div>`;
  }

  function openInfoModal({ title, body, large = false }) {
    pendingModalConfirm = null;
    const root = document.getElementById("adminModalRoot");
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" data-action="modal-backdrop">
        <div class="modal ${large ? "modal-lg" : ""}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
          <div class="modal-header">
            <h3 id="modalTitle">${esc(title)}</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-action="modal-close" aria-label="Close">✕</button>
          </div>
          <div class="modal-body">${body}</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-primary btn-sm" data-action="modal-close">Close</button>
          </div>
        </div>
      </div>`;
  }

  function renderBrandLogo() {
    return `
      <div class="brand-lockup">
        <span class="brand-mark" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V6l4 6 4-6 4 6 4-6v12"/></svg>
        </span>
        <span class="brand-wordmark">Wicketly Admin</span>
      </div>`;
  }

  function renderLogin() {
    return `
      <div class="login-shell">
        <section class="login-brand-panel">
          ${renderBrandLogo()}
          <div class="login-hero-copy">
            <div class="login-kicker">Standalone Operations Console</div>
            <h1>Cricket Admin Control Center</h1>
            <p>Dedicated frontend console for match priority, independent app visibility rules, live feed monitoring, API tuning, and Cloudflare Worker oversight. Completely separated from the Android cricket app.</p>
            <div class="login-points">
              <div class="login-point"><span class="login-point-num">01</span><div><strong>Independent Visibility &amp; Priority</strong>Hide fixtures from the app without stopping background collection, or keep live matches visible at low polling cadence.</div></div>
              <div class="login-point"><span class="login-point-num">02</span><div><strong>Cloudflare &amp; Collector Control</strong>Monitor sample Worker quotas, D1 usage, cron runs, and collector health with safeguard confirmations.</div></div>
              <div class="login-point"><span class="login-point-num">03</span><div><strong>Zero Credentials in Client Code</strong>Authentication, session cookies, and Cloudflare tokens are reserved strictly for future server-side integration.</div></div>
            </div>
          </div>
          <div class="login-panel-footer">Wicketly Admin Prototype · Separate URL: <span class="mono">/admin/</span></div>
        </section>

        <section class="login-form-panel">
          <div class="login-card">
            <h2>Admin Sign In</h2>
            <p class="login-sub">Choose a prototype role to explore all 14 control-center sections.</p>

            <div class="proto-note">
              <strong>Prototype Mode:</strong> No real backend auth is connected. Entering below creates a local browser session only and does not touch production services.
            </div>

            <div class="role-picker" role="group" aria-label="Prototype role">
              <button type="button" class="role-option ${loginRole === "Super Admin" ? "is-active" : ""}" data-action="pick-login-role" data-role="Super Admin">
                <strong>Super Admin</strong>
                <span>Full prototype access</span>
              </button>
              <button type="button" class="role-option ${loginRole === "Admin" ? "is-active" : ""}" data-action="pick-login-role" data-role="Admin">
                <strong>Admin</strong>
                <span>Operations &amp; visibility</span>
              </button>
            </div>

            <form data-submit="login" style="display:flex;flex-direction:column;gap:12px">
              <div class="field">
                <label for="loginEmail">Admin email (prototype)</label>
                <input id="loginEmail" name="email" type="email" class="input" placeholder="admin@example.com" value="${loginRole === "Super Admin" ? "owner@admin-prototype.local" : "ops@admin-prototype.local"}" required />
              </div>
              <div class="field">
                <label for="loginPass">Passcode (not validated in prototype)</label>
                <input id="loginPass" name="password" type="password" class="input" placeholder="Enter any placeholder value" autocomplete="off" />
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px">Enter Control Center as ${esc(loginRole)}</button>
            </form>

            <div class="login-divider">Security boundary</div>
            <p class="security-footnote">Production sign-in must verify hashed credentials server-side on your Cloudflare Worker using HttpOnly Secure cookies and enforce RBAC on every mutation route.</p>
          </div>
        </section>
      </div>
    `;
  }

  function renderAppShell() {
    const unreadCount = state.alerts.filter((a) => !a.read).length;
    const viewFn = window.AdminViews[currentRoute] || window.AdminViews.dashboard;
    const activeTitle = ROUTE_TITLES[currentRoute] || "Dashboard";
    const maintenanceOn = Boolean(state.settings.maintenanceMode);

    return `
      <div class="app-shell${navOpen ? " is-nav-open" : ""}">
        <div class="sidebar-backdrop" data-action="nav-close"></div>

        <aside class="sidebar" aria-label="Admin navigation">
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
                    ${item.route === "alerts" && unreadCount > 0 ? `<span class="nav-count">${unreadCount}</span>` : ""}
                  </button>`).join("")}
              </div>`).join("")}
          </nav>

          <div class="sidebar-footer">
            <div class="session-user">
              <strong>${esc(state.session.name)}</strong>
              <span>${esc(state.session.role)} · Prototype</span>
            </div>
            <button type="button" class="logout-btn" data-action="logout">Sign out</button>
          </div>
        </aside>

        <div class="main-col">
          <header class="topbar">
            <div class="topbar-left">
              <button type="button" class="menu-toggle" data-action="nav-open" aria-label="Open navigation">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
              </button>
              <div class="breadcrumb">
                <span class="nowrap">Wicketly Admin</span>
                <span aria-hidden="true">/</span>
                <span class="breadcrumb-title">${esc(activeTitle)}</span>
              </div>
            </div>
            <div class="topbar-right">
              <span class="proto-flag">Prototype · Sample Data</span>
              <button type="button" class="btn btn-sm" data-action="nav" data-route="alerts">Alerts (${unreadCount})</button>
            </div>
          </header>

          ${maintenanceOn ? `
            <div class="maintenance-strip">
              <span><strong>Maintenance mode is enabled</strong> (prototype flag — Android app feed would show maintenance banner).</span>
              ${state.session.role === "Super Admin" ? `<button type="button" class="btn btn-xs" data-action="toggle-maintenance">Turn off</button>` : ""}
            </div>` : ""}

          <main class="content">
            ${viewFn(state, ctx)}
          </main>
        </div>
      </div>
    `;
  }

  function render() {
    const mount = document.getElementById("adminApp");
    if (!mount) return;
    mount.innerHTML = state.session ? renderAppShell() : renderLogin();
  }

  function renderPreservingInputFocus(selector) {
    const prev = document.activeElement;
    const caret = prev && typeof prev.selectionStart === "number" ? prev.selectionStart : null;
    render();
    if (selector) {
      const next = document.querySelector(selector);
      if (next) {
        next.focus();
        if (caret !== null && typeof next.setSelectionRange === "function") {
          try { next.setSelectionRange(caret, caret); } catch (_err) { /* ignore */ }
        }
      }
    }
  }

  function applySinglePriority(matchId, newPrio) {
    const match = state.matches.find((m) => m.id === matchId);
    if (!match) return;
    const oldPrio = match.priority;
    match.priority = newPrio;
    if (newPrio === "PAUSED") match.collectorState = "paused";
    else if (match.status === "Live") match.collectorState = match.stale ? "error" : "active";
    else match.collectorState = "idle";
    match.lastUpdateAt = new Date().toISOString();
    logAudit("priority.update", `Match ${match.id} (${match.teamA.short} vs ${match.teamB.short})`, `Changed priority ${oldPrio} → ${newPrio} (visibility unchanged).`);
    persist();
    window.AdminApiClient.request("matchPriority", { id: matchId, priority: newPrio });
    const stats = getMatchStats(state);
    if (newPrio === "HIGH" && stats.highPriority > state.settings.maxHighPrioritySlots) {
      showToast(`Priority set to HIGH — warning: ${stats.highPriority}/${state.settings.maxHighPrioritySlots} slots used.`, "warn");
    } else {
      showToast(`Match ${match.id} priority set to ${newPrio}.`, "ok");
    }
    render();
  }

  function getFilteredIdsForView(view) {
    const ui = ctx.ui[view];
    const q = String(ui.search || "").trim().toLowerCase();
    return state.matches
      .filter((m) => {
        if (ui.statusFilter !== "All" && m.status !== ui.statusFilter) return false;
        if (ui.prioFilter && ui.prioFilter !== "All" && m.priority !== ui.prioFilter) return false;
        if (ui.visFilter && ui.visFilter !== "All") {
          const eff = computeEffectiveVisibility(m, state);
          if (ui.visFilter === "Visible" && !eff.visible) return false;
          if (ui.visFilter === "Hidden" && eff.visible) return false;
          if (ui.visFilter === "Manual" && eff.source !== "manual") return false;
        }
        if (q) {
          const hay = `${m.id} ${m.title} ${m.teamA.name} ${m.teamB.name} ${m.seriesName} ${m.tournament} ${m.venue}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((m) => m.id);
  }

  // Event delegation — clicks
  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "modal-close" || (action === "modal-backdrop" && event.target === btn)) {
      closeModal();
      return;
    }
    if (action === "modal-confirm") {
      const fn = pendingModalConfirm;
      closeModal();
      if (typeof fn === "function") fn();
      return;
    }
    if (action === "pick-login-role") {
      loginRole = btn.dataset.role || "Super Admin";
      render();
      return;
    }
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
    if (action === "logout") {
      openConfirmModal({
        title: "Sign out of Admin Control Center?",
        body: "This clears your current local prototype session. Prototype data changes remain saved in browser storage.",
        confirmLabel: "Sign out",
        onConfirm: () => {
          logAudit("auth.logout", state.session?.name || "Admin", "Signed out of prototype session.");
          state.session = null;
          persist();
          render();
        }
      });
      return;
    }
    if (action === "set-filter") {
      const { view, field, value } = btn.dataset;
      if (ctx.ui[view]) {
        ctx.ui[view][field] = value;
        render();
      }
      return;
    }
    if (action === "reset-filters") {
      const view = btn.dataset.view;
      if (view && ctx.ui[view]) {
        ctx.ui[view] = { search: "", statusFilter: "All", prioFilter: "All", visFilter: "All", sortBy: "status" };
        render();
      }
      return;
    }
    if (action === "clear-selection") {
      ctx.selections[btn.dataset.view]?.clear();
      render();
      return;
    }
    if (action === "set-dir-tab") {
      ctx.ui.directoryTab = btn.dataset.tab;
      render();
      return;
    }
    if (action === "set-alert-filter") {
      ctx.ui.alertFilter = btn.dataset.value;
      render();
      return;
    }
    if (action === "select-sb-match") {
      ctx.ui.scoreboardMatchId = btn.dataset.id;
      render();
      return;
    }
    if (action === "toggle-match-visibility") {
      const match = state.matches.find((m) => m.id === btn.dataset.id);
      if (!match) return;
      const eff = computeEffectiveVisibility(match, state);
      const nextVis = !eff.visible;
      match.visibilityOverride = nextVis;
      match.visibleInApp = nextVis;
      logAudit("visibility.override", `Match ${match.id} (${match.teamA.short} vs ${match.teamB.short})`, `Set to ${nextVis ? "VISIBLE IN APP" : "HIDDEN FROM APP"}. Priority (${match.priority}) unchanged.`);
      persist();
      window.AdminApiClient.request("matchVisibility", { id: match.id, visible: nextVis });
      showToast(`${match.teamA.short} vs ${match.teamB.short} is now ${nextVis ? "VISIBLE IN APP" : "HIDDEN FROM APP"} (priority unchanged).`, nextVis ? "ok" : "warn");
      render();
      return;
    }
    if (action === "reset-match-override") {
      const match = state.matches.find((m) => m.id === btn.dataset.id);
      if (!match) return;
      match.visibilityOverride = null;
      logAudit("visibility.reset_override", `Match ${match.id}`, "Cleared manual override; match now follows automatic visibility rules.");
      persist();
      showToast(`Match ${match.id} now follows automatic visibility rules.`, "ok");
      render();
      return;
    }
    if (action === "bulk-visibility") {
      const ids = [...ctx.selections.visibility];
      if (!ids.length) return;
      const nextVis = btn.dataset.visible === "true";
      openConfirmModal({
        title: `${nextVis ? "Show" : "Hide"} ${ids.length} selected match${ids.length === 1 ? "" : "es"}?`,
        body: `<p>This applies a manual <strong>${nextVis ? "VISIBLE IN APP" : "HIDDEN FROM APP"}</strong> override to <strong>${ids.length}</strong> match${ids.length === 1 ? "" : "es"}.</p><p class="mt-sm">Background collection priority and polling status will <strong>not</strong> be changed.</p>`,
        confirmLabel: nextVis ? "Show in App" : "Hide from App",
        tone: nextVis ? "primary" : "danger",
        onConfirm: () => {
          state.matches.forEach((m) => {
            if (ids.includes(m.id)) {
              m.visibilityOverride = nextVis;
              m.visibleInApp = nextVis;
            }
          });
          logAudit("visibility.bulk", `${ids.length} matches`, `Bulk set ${nextVis ? "VISIBLE IN APP" : "HIDDEN FROM APP"} (IDs: ${ids.join(", ")}).`);
          ctx.selections.visibility.clear();
          persist();
          window.AdminApiClient.request("matchVisibilityBulk", { ids, visible: nextVis });
          showToast(`Updated visibility for ${ids.length} matches.`, "ok");
          render();
        }
      });
      return;
    }
    if (action === "bulk-visibility-reset") {
      const ids = [...ctx.selections.visibility];
      if (!ids.length) return;
      openConfirmModal({
        title: `Reset ${ids.length} match${ids.length === 1 ? "" : "es"} to automatic rules?`,
        body: `Clears manual overrides for <strong>${ids.length}</strong> selected match${ids.length === 1 ? "" : "es"} so they follow series and automatic visibility rules.`,
        confirmLabel: "Reset overrides",
        onConfirm: () => {
          state.matches.forEach((m) => {
            if (ids.includes(m.id)) m.visibilityOverride = null;
          });
          logAudit("visibility.bulk_reset", `${ids.length} matches`, `Cleared manual visibility overrides (IDs: ${ids.join(", ")}).`);
          ctx.selections.visibility.clear();
          persist();
          showToast(`Reset visibility overrides for ${ids.length} matches.`, "ok");
          render();
        }
      });
      return;
    }
    if (action === "bulk-series-visibility") {
      const series = state.series.find((s) => s.id === btn.dataset.seriesId);
      if (!series) return;
      const nextVis = btn.dataset.visible === "true";
      const affected = state.matches.filter((m) => m.seriesId === series.id);
      openConfirmModal({
        title: `${nextVis ? "Show" : "Hide"} entire series?`,
        body: `<p>Series: <strong>${esc(series.name)}</strong></p><p class="mt-sm">This updates series visibility to <strong>${nextVis ? "VISIBLE" : "HIDDEN"}</strong> and sets ${affected.length} fixture${affected.length === 1 ? "" : "s"} in this series to follow the series state. Data collection priority remains untouched.</p>`,
        confirmLabel: nextVis ? "Show Series" : "Hide Series",
        tone: nextVis ? "primary" : "danger",
        onConfirm: () => {
          series.visibleInApp = nextVis;
          affected.forEach((m) => {
            m.visibilityOverride = null;
            m.visibleInApp = nextVis;
          });
          logAudit("series.visibility", series.name, `Series set to ${nextVis ? "VISIBLE" : "HIDDEN"} (${affected.length} matches affected; collection priority untouched).`);
          persist();
          window.AdminApiClient.request("seriesVisibility", { seriesId: series.id, visible: nextVis });
          showToast(`${series.name} is now ${nextVis ? "VISIBLE" : "HIDDEN"} in the app.`, "ok");
          render();
        }
      });
      return;
    }
    if (action === "bulk-priority") {
      const ids = [...ctx.selections.priority];
      const nextPrio = btn.dataset.prio;
      if (!ids.length || !nextPrio) return;
      const maxHigh = Number(state.settings.maxHighPrioritySlots || 4);
      const projectedHigh = state.matches.filter((m) => (ids.includes(m.id) ? nextPrio === "HIGH" : m.priority === "HIGH")).length;
      const warnText = nextPrio === "HIGH" && projectedHigh > maxHigh
        ? `<p class="mt-sm" style="color:var(--danger);font-weight:600">Warning: this will use ${projectedHigh} of ${maxHigh} configured High Priority slots.</p>`
        : "";
      openConfirmModal({
        title: `Set ${ids.length} match${ids.length === 1 ? "" : "es"} to ${nextPrio}?`,
        body: `<p>Applies collection priority <strong>${esc(nextPrio)}</strong> to ${ids.length} selected match${ids.length === 1 ? "" : "es"}. App visibility will not be changed.</p>${warnText}`,
        confirmLabel: `Apply ${nextPrio}`,
        onConfirm: () => {
          state.matches.forEach((m) => {
            if (ids.includes(m.id)) {
              m.priority = nextPrio;
              if (nextPrio === "PAUSED") m.collectorState = "paused";
              else if (m.status === "Live") m.collectorState = m.stale ? "error" : "active";
              else m.collectorState = "idle";
            }
          });
          logAudit("priority.bulk", `${ids.length} matches`, `Bulk priority set to ${nextPrio} (IDs: ${ids.join(", ")}).`);
          ctx.selections.priority.clear();
          persist();
          showToast(`Updated priority to ${nextPrio} for ${ids.length} matches.`, nextPrio === "HIGH" && projectedHigh > maxHigh ? "warn" : "ok");
          render();
        }
      });
      return;
    }
    if (action === "match-pause-toggle") {
      const match = state.matches.find((m) => m.id === btn.dataset.id);
      if (!match) return;
      if (match.collectorState === "paused") {
        match.collectorState = match.status === "Live" ? "active" : "idle";
        if (match.priority === "PAUSED") match.priority = state.settings.defaultPriority || "NORMAL";
        logAudit("collector.resume_match", `Match ${match.id}`, `Resumed collection (priority ${match.priority}).`);
        showToast(`Resumed collection for match ${match.id}.`, "ok");
      } else {
        match.collectorState = "paused";
        match.priority = "PAUSED";
        logAudit("collector.pause_match", `Match ${match.id}`, "Paused collection (app visibility unchanged).");
        showToast(`Paused collection for match ${match.id}.`, "warn");
      }
      persist();
      render();
      return;
    }
    if (action === "match-refresh") {
      const match = state.matches.find((m) => m.id === btn.dataset.id);
      if (!match) return;
      match.lastUpdateAt = new Date().toISOString();
      match.stale = false;
      if (match.collectorState === "error") match.collectorState = "active";
      state.collector.lastRunAt = match.lastUpdateAt;
      state.collector.lastSuccessAt = match.lastUpdateAt;
      logAudit("match.manual_refresh", `Match ${match.id}`, "Triggered prototype manual refresh.");
      persist();
      showToast(`Sample refresh completed for ${match.teamA.short} vs ${match.teamB.short}.`, "ok");
      render();
      return;
    }
    if (action === "match-detail") {
      const m = state.matches.find((x) => x.id === btn.dataset.id);
      if (!m) return;
      const eff = computeEffectiveVisibility(m, state);
      openInfoModal({
        title: `${m.title} (${m.id})`,
        large: true,
        body: `
          <div class="kv-grid">
            <div class="kv-item"><div class="kv-label">Series</div><div class="kv-value">${esc(m.seriesName)}</div></div>
            <div class="kv-item"><div class="kv-label">Tournament / Format</div><div class="kv-value">${esc(m.tournament)} · ${esc(m.format)}</div></div>
            <div class="kv-item"><div class="kv-label">Status</div><div class="kv-value">${esc(m.status)} — ${esc(m.statusText)}</div></div>
            <div class="kv-item"><div class="kv-label">Current Score</div><div class="kv-value mono">${esc(m.currentScore)}</div></div>
            <div class="kv-item"><div class="kv-label">App Visibility</div><div class="kv-value">${eff.visible ? "VISIBLE IN APP" : "HIDDEN FROM APP"} (${esc(eff.reason)})</div></div>
            <div class="kv-item"><div class="kv-label">Priority / Collector</div><div class="kv-value mono">${esc(m.priority)} · ${esc(m.collectorState)}</div></div>
            <div class="kv-item"><div class="kv-label">Venue</div><div class="kv-value">${esc(m.venue)}</div></div>
            <div class="kv-item"><div class="kv-label">Toss</div><div class="kv-value">${esc(m.toss)}</div></div>
          </div>
          <p class="mt-md field-hint">Sample record only. In production, this view pulls directly from D1 and Cloudflare Worker endpoints.</p>`
      });
      return;
    }
    if (action === "series-points") {
      const s = state.series.find((x) => x.id === btn.dataset.id);
      if (!s) return;
      openInfoModal({
        title: `${s.name} — Points Table (Sample)`,
        large: true,
        body: s.pointsTable.length ? `
          <table class="data-table">
            <thead><tr><th>Pos</th><th>Team</th><th class="num">P</th><th class="num">W</th><th class="num">L</th><th class="num">D</th><th class="num">Pts</th><th class="num">NRR</th></tr></thead>
            <tbody>
              ${s.pointsTable.map((r) => `<tr><td class="mono">${r.pos}</td><td class="cell-primary">${esc(r.team)}</td><td class="num mono">${r.played}</td><td class="num mono">${r.won}</td><td class="num mono">${r.lost}</td><td class="num mono">${r.draw}</td><td class="num mono" style="font-weight:700">${r.pts}</td><td class="num mono">${esc(r.nrr)}</td></tr>`).join("")}
            </tbody>
          </table>` : `<div class="empty-state"><p>No points table rows are available in the sample dataset for this series.</p></div>`
      });
      return;
    }
    if (action === "filter-series-matches") {
      const s = state.series.find((x) => x.id === btn.dataset.id);
      if (!s) return;
      ctx.ui.matches.search = s.name;
      ctx.ui.matches.statusFilter = "All";
      setRoute("matches");
      return;
    }
    if (action === "toggle-auto-remove-prio") {
      state.settings.autoRemovePriorityOnFinish = !state.settings.autoRemovePriorityOnFinish;
      logAudit("settings.auto_remove_prio", "Match Priority", `Set auto-remove on completion to ${state.settings.autoRemovePriorityOnFinish}.`);
      persist();
      render();
      return;
    }
    if (action === "toggle-vis-rule") {
      const rule = btn.dataset.rule;
      if (rule && rule in state.settings.visibilityRules) {
        state.settings.visibilityRules[rule] = !state.settings.visibilityRules[rule];
        logAudit("visibility.rule", rule, `Set automatic rule to ${state.settings.visibilityRules[rule]}.`);
        persist();
        render();
      }
      return;
    }
    if (action === "toggle-allowed-tournament") {
      const val = btn.dataset.value;
      const arr = state.settings.visibilityRules.allowedTournaments;
      const idx = arr.indexOf(val);
      if (idx >= 0) arr.splice(idx, 1);
      else arr.push(val);
      logAudit("visibility.tournament_allowlist", val, idx >= 0 ? "Removed from allowlist." : "Added to allowlist.");
      persist();
      render();
      return;
    }
    if (action === "toggle-allowed-series") {
      const val = btn.dataset.value;
      const arr = state.settings.visibilityRules.allowedSeriesIds;
      const idx = arr.indexOf(val);
      if (idx >= 0) arr.splice(idx, 1);
      else arr.push(val);
      logAudit("visibility.series_allowlist", val, idx >= 0 ? "Removed from allowlist." : "Added to allowlist.");
      persist();
      render();
      return;
    }
    if (action === "collector-manual-refresh") {
      const now = new Date().toISOString();
      state.collector.lastRunAt = now;
      state.collector.lastSuccessAt = now;
      state.collector.totalRunsToday += 1;
      state.matches.forEach((m) => {
        if (m.status === "Live" && m.collectorState !== "paused") {
          m.lastUpdateAt = now;
        }
      });
      logAudit("collector.manual_refresh", "Data Collector", "Triggered manual sample sync across active live matches.");
      persist();
      showToast("Prototype sync completed across active live matches.", "ok");
      render();
      return;
    }
    if (action === "collector-control") {
      const next = btn.dataset.next;
      const labels = { running: "Resume", paused: "Pause", stopped: "Stop" };
      openConfirmModal({
        title: `${labels[next] || "Change"} Data Collector?`,
        body: `This changes the prototype collector state from <strong>${esc(state.collector.status.toUpperCase())}</strong> to <strong>${esc(next.toUpperCase())}</strong>. No production Worker cron job is modified.`,
        confirmLabel: `${labels[next]} Collector`,
        tone: next === "stopped" ? "danger" : "primary",
        onConfirm: () => {
          state.collector.status = next;
          logAudit("collector.state", "Data Collector", `Changed collector status to ${next.toUpperCase()}.`);
          persist();
          window.AdminApiClient.request("collectorControl", { action: next });
          showToast(`Collector is now ${next.toUpperCase()} (prototype).`, next === "running" ? "ok" : "warn");
          render();
        }
      });
      return;
    }
    if (action === "api-health-check") {
      const now = new Date().toISOString();
      state.apiEndpoints.forEach((ep) => { ep.lastCheckedAt = now; });
      logAudit("api.health_check", "All endpoints", "Ran simulated prototype health check.");
      persist();
      showToast("Prototype health check finished (sample data only).", "ok");
      render();
      return;
    }
    if (action === "alert-read") {
      const a = state.alerts.find((x) => x.id === btn.dataset.id);
      if (!a) return;
      a.read = true;
      logAudit("alert.read", a.id, `Marked alert "${a.title}" as read.`);
      persist();
      render();
      return;
    }
    if (action === "alerts-mark-all-read") {
      state.alerts.forEach((a) => { a.read = true; });
      logAudit("alert.read_all", "Notifications", "Marked all alerts as read.");
      persist();
      showToast("All alerts marked as read.", "ok");
      render();
      return;
    }
    if (action === "toggle-permission") {
      if (state.session?.role !== "Super Admin") {
        showToast("Only Super Admin can change permissions.", "danger");
        return;
      }
      const perm = state.permissionsMatrix.find((p) => p.key === btn.dataset.key);
      if (!perm) return;
      perm.admin = !perm.admin;
      logAudit("rbac.permission_update", perm.label, `Admin role access set to ${perm.admin ? "Allowed" : "Restricted"}.`);
      persist();
      render();
      return;
    }
    if (action === "revoke-session") {
      const ses = state.sessions.find((s) => s.id === btn.dataset.id);
      if (!ses) return;
      openConfirmModal({
        title: "Revoke admin session?",
        body: `Disconnect <strong>${esc(ses.user)}</strong> (${esc(ses.device)}) from prototype sessions?`,
        confirmLabel: "Revoke session",
        tone: "danger",
        onConfirm: () => {
          state.sessions = state.sessions.filter((s) => s.id !== ses.id);
          logAudit("auth.revoke_session", ses.user, `Revoked session ${ses.id}.`);
          persist();
          showToast("Session revoked in prototype.", "ok");
          render();
        }
      });
      return;
    }
    if (action === "toggle-maintenance") {
      if (state.session?.role !== "Super Admin") {
        showToast("Only Super Admin can toggle maintenance mode.", "danger");
        return;
      }
      const next = !state.settings.maintenanceMode;
      openConfirmModal({
        title: `${next ? "Enable" : "Disable"} Maintenance Mode?`,
        body: next
          ? "In production, this instructs the Android app to display the maintenance notice. This prototype updates local UI state only."
          : "Returns the prototype configuration to normal operation.",
        confirmLabel: next ? "Enable Maintenance" : "Disable Maintenance",
        tone: next ? "danger" : "primary",
        onConfirm: () => {
          state.settings.maintenanceMode = next;
          logAudit("settings.maintenance", "App Settings", `Maintenance mode set to ${next ? "ENABLED" : "OFF"}.`);
          persist();
          showToast(`Maintenance mode ${next ? "enabled" : "disabled"} (prototype).`, next ? "warn" : "ok");
          render();
        }
      });
      return;
    }
    if (action === "toggle-feature") {
      const key = btn.dataset.feature;
      if (key && key in state.settings.features) {
        state.settings.features[key] = !state.settings.features[key];
        logAudit("settings.feature", key, `Feature flag set to ${state.settings.features[key]}.`);
        persist();
        render();
      }
      return;
    }
    if (action === "reset-prototype") {
      openConfirmModal({
        title: "Reset all prototype data?",
        body: "Restores all sample matches, visibility overrides, priorities, alerts, settings, and audit logs back to initial defaults. Keeps you signed in.",
        confirmLabel: "Reset Prototype",
        tone: "danger",
        onConfirm: () => {
          const currentSession = state.session;
          state = resetState();
          state.session = currentSession;
          persist();
          showToast("Prototype data reset to defaults.", "ok");
          render();
        }
      });
    }
  });

  // Event delegation — changes
  document.addEventListener("change", (event) => {
    const el = event.target;
    const change = el.dataset?.change;
    if (!change) return;

    if (change === "set-filter-select") {
      ctx.ui[el.dataset.view][el.dataset.field] = el.value;
      render();
      return;
    }
    if (change === "match-priority") {
      applySinglePriority(el.dataset.id, el.value);
      return;
    }
    if (change === "toggle-select") {
      const set = ctx.selections[el.dataset.view];
      if (!set) return;
      if (el.checked) set.add(el.dataset.id);
      else set.delete(el.dataset.id);
      render();
      return;
    }
    if (change === "toggle-select-all") {
      const view = el.dataset.view;
      const set = ctx.selections[view];
      if (!set) return;
      const ids = getFilteredIdsForView(view);
      if (el.checked) ids.forEach((id) => set.add(id));
      else ids.forEach((id) => set.delete(id));
      render();
      return;
    }
    if (change === "prio-max-slots") {
      const val = Math.max(1, Math.min(20, Number(el.value || 4)));
      state.settings.maxHighPrioritySlots = val;
      logAudit("settings.max_high_slots", "Match Priority", `Updated max High Priority slots to ${val}.`);
      persist();
      render();
      return;
    }
    if (change === "prio-freq") {
      const tier = el.dataset.tier;
      const val = Math.max(2, Math.min(600, Number(el.value || 20)));
      state.settings.frequencies[tier] = val;
      logAudit("settings.frequency", `${tier} priority`, `Updated polling interval to ${val}s.`);
      persist();
      showToast(`${tier} polling interval updated to ${val}s (prototype).`, "ok");
      render();
      return;
    }
    if (change === "vis-rule-days") {
      const val = Math.max(0, Math.min(60, Number(el.value || 0)));
      state.settings.visibilityRules.hideFinishedAfterDays = val;
      logAudit("visibility.rule_days", "Hide finished rule", `Updated expiration window to ${val} days.`);
      persist();
      render();
      return;
    }
    if (change === "api-ep-field") {
      const ep = state.apiEndpoints.find((x) => x.id === el.dataset.id);
      if (!ep) return;
      const field = el.dataset.field;
      ep[field] = Math.max(0, Number(el.value || 0));
      logAudit("api.endpoint_config", ep.path, `Updated ${field} to ${ep[field]}.`);
      persist();
      showToast(`Saved ${ep.path} ${field} (prototype).`, "ok");
      return;
    }
    if (change === "collector-freq") {
      const nextVal = Math.max(5, Math.min(300, Number(el.value || 15)));
      const prevVal = state.collector.baseFrequencySec;
      openConfirmModal({
        title: "Change collector polling frequency?",
        body: `Update base polling frequency from <strong>${prevVal}s</strong> to <strong>${nextVal}s</strong>?`,
        confirmLabel: "Apply frequency",
        onConfirm: () => {
          state.collector.baseFrequencySec = nextVal;
          logAudit("collector.frequency", "Data Collector", `Updated base frequency ${prevVal}s → ${nextVal}s.`);
          persist();
          showToast(`Base collector frequency set to ${nextVal}s.`, "ok");
          render();
        }
      });
      render();
    }
  });

  // Event delegation — live inputs (keep focus!)
  document.addEventListener("input", (event) => {
    const el = event.target;
    const type = el.dataset?.input;
    if (!type) return;
    if (type === "filter") {
      const { view, field } = el.dataset;
      ctx.ui[view][field] = el.value;
      renderPreservingInputFocus(`[data-input="filter"][data-view="${view}"][data-field="${field}"]`);
    } else if (type === "dir-search") {
      ctx.ui.directorySearch = el.value;
      renderPreservingInputFocus(`[data-input="dir-search"]`);
    } else if (type === "audit-search") {
      ctx.ui.auditSearch = el.value;
      renderPreservingInputFocus(`[data-input="audit-search"]`);
    }
  });

  // Event delegation — form submissions
  document.addEventListener("submit", (event) => {
    const form = event.target;
    const kind = form.dataset?.submit;
    if (!kind) return;
    event.preventDefault();
    const fd = new FormData(form);

    if (kind === "login") {
      const email = String(fd.get("email") || "").trim() || "admin@admin-prototype.local";
      state.session = {
        name: loginRole === "Super Admin" ? "Platform Owner" : "Broadcast Ops Lead",
        email,
        role: loginRole,
        startedAt: new Date().toISOString()
      };
      logAudit("auth.login", state.session.name, `Entered prototype control center as ${loginRole}.`);
      persist();
      showToast(`Signed in as ${loginRole} (prototype mode).`, "ok");
      setRoute(currentRoute || "dashboard");
      return;
    }

    if (kind === "change-password") {
      const next = String(fd.get("next") || "");
      const confirm = String(fd.get("confirm") || "");
      if (next.length < 10) {
        showToast("New password must be at least 10 characters.", "danger");
        return;
      }
      if (next !== confirm) {
        showToast("New password and confirmation do not match.", "danger");
        return;
      }
      logAudit("auth.password_change_simulated", state.session?.name || "Admin", "Validated password change UI (nothing stored client-side).");
      persist();
      form.reset();
      showToast("Password form validated. Connect server-side auth before production use.", "ok");
      return;
    }

    if (kind === "save-settings") {
      state.settings.maxHighPrioritySlots = Math.max(1, Math.min(20, Number(fd.get("maxHighPrioritySlots") || 4)));
      state.settings.defaultPriority = String(fd.get("defaultPriority") || "NORMAL");
      state.settings.visibilityRules.hideFinishedAfterDays = Math.max(0, Math.min(60, Number(fd.get("hideFinishedAfterDays") || 3)));
      state.settings.frequencies.HIGH = Math.max(2, Number(fd.get("freqHigh") || 5));
      state.settings.frequencies.NORMAL = Math.max(5, Number(fd.get("freqNormal") || 20));
      state.settings.frequencies.LOW = Math.max(15, Number(fd.get("freqLow") || 60));
      state.settings.cache.liveMatchesTtlSec = Math.max(1, Number(fd.get("liveMatchesTtlSec") || 4));
      state.settings.cache.matchScoreTtlSec = Math.max(1, Number(fd.get("matchScoreTtlSec") || 2));
      state.settings.cache.staleIfErrorSec = Math.max(10, Number(fd.get("staleIfErrorSec") || 600));
      state.settings.appVersion = String(fd.get("appVersion") || state.settings.appVersion).trim();
      state.settings.minSupportedVersion = String(fd.get("minSupportedVersion") || state.settings.minSupportedVersion).trim();
      logAudit("settings.save", "App Settings", "Saved prototype settings configuration.");
      persist();
      window.AdminApiClient.request("appSettings", state.settings);
      showToast("Prototype settings saved locally.", "ok");
      render();
    }
  });

  // Keyboard: Escape closes modal or mobile drawer
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (document.getElementById("adminModalRoot")?.innerHTML) {
        closeModal();
      } else if (navOpen) {
        navOpen = false;
        render();
      }
    }
  });

  window.addEventListener("hashchange", () => {
    const next = getRouteFromHash();
    if (next !== currentRoute) setRoute(next, { skipHash: true });
  });

  render();
})();
