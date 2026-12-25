/* Wicketly Admin Control Center — Flat Operations Console Views
 * Connected to real Worker /admin/api/* endpoints with session-cookie auth & RBAC.
 * Zero sample data, zero fake auth, zero localStorage secrets.
 */
(function (global) {
  "use strict";

  const esc = (v) => global.AdminData.escapeHtml(v);
  const endpoints = () => (global.AdminApiClient && global.AdminApiClient.plannedEndpoints) || {};
  const hasPerm = (ctx, key) =>
    Boolean(ctx.auth.authenticated && Array.isArray(ctx.auth.user?.permissions) && ctx.auth.user.permissions.includes(key));

  const SEARCH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;

  function pageHeader(title, subtitle, actionsHtml = "") {
    return `
      <header class="page-header">
        <div class="page-header-copy">
          <h1>${esc(title)}</h1>
          <p>${esc(subtitle)}</p>
        </div>
        ${actionsHtml ? `<div class="page-actions">${actionsHtml}</div>` : ""}
      </header>
    `;
  }

  function metricStrip(items, colsClass = "") {
    return `
      <section class="metric-strip${colsClass ? ` ${colsClass}` : ""}" aria-label="Summary metrics">
        ${items.map((item) => `
          <div class="metric-cell">
            <span class="metric-label">${esc(item.label)}</span>
            <span class="metric-value ${item.unavailable ? "is-unavailable" : ""}">${esc(item.value)}</span>
            <span class="metric-sub">${esc(item.sub)}</span>
          </div>
        `).join("")}
      </section>
    `;
  }

  function sectionHead(title, meta = "") {
    return `
      <div class="section-band-head">
        <span class="section-band-title">${esc(title)}</span>
        ${meta ? `<span class="section-band-meta">${esc(meta)}</span>` : ""}
      </div>
    `;
  }

  function unavailableLine(lead, detail, inTable = false) {
    return `
      <div class="unavailable-inline${inTable ? " in-table" : ""}">
        <span class="status-dot is-muted" aria-hidden="true"></span>
        <span class="unavailable-lead">${esc(lead)}</span>
        <span class="unavailable-sep" aria-hidden="true">·</span>
        <span class="unavailable-detail">${esc(detail)}</span>
      </div>
    `;
  }

  function unavailableRow(colspan, lead, detail) {
    return `
      <tr class="unavailable-row">
        <td colspan="${colspan}">${unavailableLine(lead, detail, true)}</td>
      </tr>
    `;
  }

  function statusIndicator(label, tone = "muted") {
    return `<span class="status-txt is-${esc(tone)}"><span class="status-dot is-${esc(tone)}" aria-hidden="true"></span>${esc(label)}</span>`;
  }

  function authReason(ctx) {
    if (ctx.auth.checking) return "Checking backend session.";
    if (!ctx.auth.apiAvailable) return "Admin API backend is not connected on this origin.";
    if (!ctx.auth.authenticated) return "Sign in with your admin username and password.";
    return "Insufficient permissions for this resource.";
  }

  function formatTs(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toISOString().replace("T", " ").slice(0, 19);
  }

  /* ==================== 1. DASHBOARD ==================== */
  function renderDashboard(_state, ctx) {
    const ep = endpoints();
    const sum = ctx.data.summary;
    const canRead = hasPerm(ctx, "dashboard.read");

    const metrics = sum
      ? [
          { label: "Total Matches", value: String(sum.totalMatches ?? 0), sub: "From D1", unavailable: false },
          { label: "High Priority", value: String(sum.priorityCounts?.HIGH ?? 0), sub: "Polling HIGH", unavailable: false },
          { label: "Hidden Matches", value: String(sum.visibilityCounts?.HIDDEN ?? 0), sub: "Override HIDDEN", unavailable: false },
          { label: "Collector", value: sum.collector?.last_error ? "Error" : (sum.collector?.last_success ? "OK" : "—"), sub: sum.collector?.last_run ? formatTs(sum.collector.last_run) : "No runs yet", unavailable: !sum.collector },
          { label: "Unread Alerts", value: String(sum.unreadAlerts ?? 0), sub: "From D1", unavailable: false }
        ]
      : [
          { label: "Total Matches", value: "—", sub: "Unavailable", unavailable: true },
          { label: "High Priority", value: "—", sub: "Unavailable", unavailable: true },
          { label: "Hidden Matches", value: "—", sub: "Unavailable", unavailable: true },
          { label: "Collector", value: "—", sub: "Unavailable", unavailable: true },
          { label: "Unread Alerts", value: "—", sub: "Unavailable", unavailable: true }
        ];

    const recent = sum && Array.isArray(sum.recentMatches) ? sum.recentMatches : [];

    return `
      ${pageHeader(
        "Operations Overview",
        "Match coverage, polling priority, app visibility, and collector status.",
        `<button type="button" class="btn btn-sm" data-action="refresh-data" ${ctx.auth.authenticated ? "" : "disabled"}>Refresh Data</button>`
      )}

      ${metricStrip(metrics, "cols-5")}

      <section class="section-band">
        ${sectionHead("Worker Telemetry", ep.cloudflareUsage)}
        <div class="split-2" style="border-bottom:0">
          <section class="section-band">
            ${unavailableLine("Worker Analytics unavailable", "GraphQL Analytics API is not bound to this Worker.")}
          </section>
          <section class="section-band">
            ${ctx.data.metrics?.d1Rows
              ? unavailableLine("D1 rows loaded", `matches=${ctx.data.metrics.d1Rows.matches}, snapshots=${ctx.data.metrics.d1Rows.matchSnapshots}, commentary=${ctx.data.metrics.d1Rows.commentary}`)
              : unavailableLine("D1 metrics unavailable", authReason(ctx))}
          </section>
        </div>
      </section>

      <section class="section-band">
        ${sectionHead("Priority & Visibility Snapshot", ep.dashboardSummary)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Match ID</th>
                <th>Fixture</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Visibility</th>
                <th class="num">Last Sync</th>
              </tr>
            </thead>
            <tbody>
              ${canRead && recent.length
                ? recent.map((m) => `
                  <tr>
                    <td class="mono">${esc(m.match_id)}</td>
                    <td class="cell-primary">${esc(m.title || "Untitled")}</td>
                    <td>${esc(m.status || "—")}</td>
                    <td class="mono">${esc(m.priority)}</td>
                    <td class="mono">${esc(m.visibility_mode)}</td>
                    <td class="num mono cell-secondary">${esc(formatTs(m.updated_at))}</td>
                  </tr>
                `).join("")
                : unavailableRow(6, canRead && sum ? "No matches stored yet" : "No match summary loaded", canRead && sum ? "D1 matches table is currently empty." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>

      <div class="split-2">
        <section class="section-band">
          ${sectionHead("Operational Alerts", "")}
          ${sum
            ? unavailableLine("Alerts count", `${sum.unreadAlerts ?? 0} unread alerts in D1.`)
            : unavailableLine("Feed unavailable", authReason(ctx))}
        </section>

        <section class="section-band">
          ${sectionHead("Quick Controls", "")}
          <div class="rule-list">
            <div class="rule-row">
              <div class="rule-info"><strong>Match priority</strong><span>Polling cadence per match</span></div>
              <button type="button" class="btn btn-sm" data-action="nav" data-route="priority">Open</button>
            </div>
            <div class="rule-row">
              <div class="rule-info"><strong>App match visibility</strong><span>Independent from collector polling</span></div>
              <button type="button" class="btn btn-sm" data-action="nav" data-route="visibility">Open</button>
            </div>
            <div class="rule-row">
              <div class="rule-info"><strong>Account &amp; session</strong><span>${ctx.auth.authenticated ? `Signed in as ${esc(ctx.auth.user.username)} (${esc(ctx.auth.user.role)})` : "Not signed in"}</span></div>
              <button type="button" class="btn btn-sm" data-action="nav" data-route="users">${ctx.auth.authenticated ? "Manage" : "Sign In"}</button>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  /* ==================== 2. MATCH PRIORITY ==================== */
  function renderPriority(_state, ctx) {
    const ep = endpoints();
    const ui = ctx.ui.priority;
    const canWrite = hasPerm(ctx, "priority.write");
    const matches = filterMatches(ctx.data.matches, ui.search, ui.statusFilter);
    const counts = countBy(ctx.data.matches, "priority");

    return `
      ${pageHeader(
        "Match Priority",
        "Control polling cadence independently from app visibility."
      )}

      ${metricStrip([
        { label: "HIGH", value: ctx.data.matches ? String(counts.HIGH || 0) : "—", sub: ctx.data.matches ? "Matches" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "NORMAL", value: ctx.data.matches ? String(counts.NORMAL || 0) : "—", sub: ctx.data.matches ? "Matches" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "LOW", value: ctx.data.matches ? String(counts.LOW || 0) : "—", sub: ctx.data.matches ? "Matches" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "PAUSED", value: ctx.data.matches ? String(counts.PAUSED || 0) : "—", sub: ctx.data.matches ? "Matches" : "Unavailable", unavailable: !ctx.data.matches }
      ], "cols-4")}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Filter by ID or title…" value="${esc(ui.search)}" data-input="priority-search" ${ctx.data.matches ? "" : "disabled"} />
          </div>
          <div class="tab-bar" role="tablist">
            ${["All", "Live", "Upcoming", "Finished"].map((s) => `
              <button type="button" class="tab-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="filter-status" data-view="priority" data-value="${s}">${s}</button>
            `).join("")}
          </div>
        </div>
        <span class="section-band-meta">${esc(ep.matchPriority)}</span>
      </div>

      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Match ID</th><th>Fixture</th><th>Status</th><th>Priority</th><th>Updated By</th><th class="num">Last Update</th></tr>
            </thead>
            <tbody>
              ${matches.length
                ? matches.map((m) => `
                  <tr>
                    <td class="mono">${esc(m.matchId)}</td>
                    <td class="cell-primary">${esc(m.title || "Untitled")}</td>
                    <td>${esc(m.status || "—")}</td>
                    <td>
                      <select class="select" data-change="match-priority" data-id="${esc(m.matchId)}" ${canWrite ? "" : "disabled"}>
                        ${["HIGH", "NORMAL", "LOW", "PAUSED"].map((p) => `<option value="${p}" ${m.priority === p ? "selected" : ""}>${p}</option>`).join("")}
                      </select>
                    </td>
                    <td class="cell-secondary">${esc(m.controlUpdatedBy || "Default")}</td>
                    <td class="num mono cell-secondary">${esc(formatTs(m.updatedAt))}</td>
                  </tr>
                `).join("")
                : unavailableRow(6, ctx.data.matches ? "No matching rows" : "Priority data unavailable", ctx.data.matches ? "Try clearing the filter." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 3. APP MATCH VISIBILITY ==================== */
  function renderVisibility(_state, ctx) {
    const ep = endpoints();
    const ui = ctx.ui.visibility;
    const canWrite = hasPerm(ctx, "visibility.write");
    const matches = filterMatches(ctx.data.matches, ui.search, ui.statusFilter);
    const counts = countBy(ctx.data.matches, "visibilityMode");

    return `
      ${pageHeader(
        "App Match Visibility",
        "Show or hide fixtures in the Android app without stopping collector polling."
      )}

      ${metricStrip([
        { label: "AUTO", value: ctx.data.matches ? String(counts.AUTO || 0) : "—", sub: ctx.data.matches ? "Default rule" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "VISIBLE", value: ctx.data.matches ? String(counts.VISIBLE || 0) : "—", sub: ctx.data.matches ? "Forced visible" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "HIDDEN", value: ctx.data.matches ? String(counts.HIDDEN || 0) : "—", sub: ctx.data.matches ? "Forced hidden" : "Unavailable", unavailable: !ctx.data.matches },
        { label: "Total", value: ctx.data.matches ? String(ctx.data.matches.length) : "—", sub: ctx.data.matches ? "In D1" : "Unavailable", unavailable: !ctx.data.matches }
      ], "cols-4")}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Filter by ID or title…" value="${esc(ui.search)}" data-input="visibility-search" ${ctx.data.matches ? "" : "disabled"} />
          </div>
          <div class="tab-bar" role="tablist">
            ${["All", "Live", "Upcoming", "Finished"].map((s) => `
              <button type="button" class="tab-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="filter-status" data-view="visibility" data-value="${s}">${s}</button>
            `).join("")}
          </div>
        </div>
        <span class="section-band-meta">${esc(ep.matchVisibility)}</span>
      </div>

      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Match ID</th><th>Fixture</th><th>Status</th><th>Visibility Mode</th><th>Priority</th><th class="num">Updated By</th></tr>
            </thead>
            <tbody>
              ${matches.length
                ? matches.map((m) => `
                  <tr>
                    <td class="mono">${esc(m.matchId)}</td>
                    <td class="cell-primary">${esc(m.title || "Untitled")}</td>
                    <td>${esc(m.status || "—")}</td>
                    <td>
                      <select class="select" data-change="match-visibility" data-id="${esc(m.matchId)}" ${canWrite ? "" : "disabled"}>
                        ${["AUTO", "VISIBLE", "HIDDEN"].map((v) => `<option value="${v}" ${(m.visibilityMode || m.visibility || "AUTO") === v ? "selected" : ""}>${v}</option>`).join("")}
                      </select>
                    </td>
                    <td class="mono">${esc(m.priority)}</td>
                    <td class="num cell-secondary">${esc(m.controlUpdatedBy || "Default")}</td>
                  </tr>
                `).join("")
                : unavailableRow(6, ctx.data.matches ? "No matching rows" : "Visibility data unavailable", ctx.data.matches ? "Try clearing the filter." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 4. ALL MATCHES ==================== */
  function renderMatches(_state, ctx) {
    const ep = endpoints();
    const ui = ctx.ui.matches;
    const canRefresh = hasPerm(ctx, "matches.refresh");
    const matches = filterMatches(ctx.data.matches, ui.search, ui.statusFilter);

    return `
      ${pageHeader(
        "All Matches",
        "Unified fixture index across live, upcoming, and completed matches."
      )}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Search match ID or title…" value="${esc(ui.search)}" data-input="matches-search" ${ctx.data.matches ? "" : "disabled"} />
          </div>
          <div class="tab-bar" role="tablist">
            ${["All", "Live", "Upcoming", "Finished"].map((s) => `
              <button type="button" class="tab-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="filter-status" data-view="matches" data-value="${s}">${s}</button>
            `).join("")}
          </div>
        </div>
        <span class="section-band-meta">${esc(ep.matchesList)}</span>
      </div>

      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Match ID</th><th>Fixture</th><th>Status</th><th>Priority</th><th>Visibility</th><th class="num">Updated</th><th class="num">Action</th></tr>
            </thead>
            <tbody>
              ${matches.length
                ? matches.map((m) => `
                  <tr>
                    <td class="mono">${esc(m.matchId)}</td>
                    <td class="cell-primary">${esc(m.title || "Untitled")}</td>
                    <td>${esc(m.status || "—")}</td>
                    <td class="mono">${esc(m.priority)}</td>
                    <td class="mono">${esc(m.visibilityMode)}</td>
                    <td class="num mono cell-secondary">${esc(formatTs(m.updatedAt))}</td>
                    <td class="num">
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm" data-action="match-detail" data-id="${esc(m.matchId)}">Details</button>
                        <button type="button" class="btn btn-sm" data-action="refresh-match" data-id="${esc(m.matchId)}" ${canRefresh ? "" : "disabled"}>Queue Refresh</button>
                      </div>
                    </td>
                  </tr>
                `).join("")
                : unavailableRow(7, ctx.data.matches ? "No matching rows" : "Matches list unavailable", ctx.data.matches ? "Try clearing the filter." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 5. LIVE SCOREBOARD ==================== */
  function renderScoreboard(_state, ctx) {
    return `
      ${pageHeader(
        "Live Scoreboard",
        "Operational snapshot of live match state, active batters, current bowler, and commentary."
      )}
      <section class="section-band">
        ${sectionHead("Live Snapshot", "")}
        ${unavailableLine("Scoreboard viewer not bound", "Use public GET /matches/:id/live and /commentary endpoints directly on the Worker.")}
      </section>
    `;
  }

  /* ==================== 6. SERIES & TOURNAMENTS ==================== */
  function renderSeries(_state, ctx) {
    const ep = endpoints();
    return `
      ${pageHeader(
        "Series & Tournaments",
        "Series-level visibility controls."
      )}
      <section class="section-band">
        ${sectionHead("Series from Worker", ep.seriesList)}
        ${Array.isArray(ctx.data.series)
          ? (ctx.data.series.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Series</th><th>Series ID</th><th>Status</th></tr></thead><tbody>${ctx.data.series.map((item) => `<tr><td class="cell-primary">${esc(item.name || item.title || "—")}</td><td class="mono">${esc(item.id || item.series_id || "—")}</td><td>${esc(item.status || item.visibility || "—")}</td></tr>`).join("")}</tbody></table></div>` : unavailableLine("No series returned", "The Worker returned an empty series list."))
          : unavailableLine("Series unavailable", authReason(ctx))}
      </section>
    `;
  }

  /* ==================== 7. TEAMS & PLAYERS ==================== */
  function renderTeamsPlayers(_state, ctx) {
    const tab = ctx.ui.directoryTab || "teams";
    return `
      ${pageHeader("Teams & Players", "Directory schema for teams and player metadata.")}
      <div class="toolbar">
        <div class="tab-bar" role="tablist">
          <button type="button" class="tab-btn ${tab === "teams" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="teams">Teams</button>
          <button type="button" class="tab-btn ${tab === "players" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="players">Players</button>
        </div>
        <span class="section-band-meta">No endpoint defined</span>
      </div>
      <section class="section-band">
        ${tab === "teams"
          ? (Array.isArray(ctx.data.teams) ? (ctx.data.teams.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Team</th><th>Short name</th><th>Team ID</th></tr></thead><tbody>${ctx.data.teams.map((t) => `<tr><td class="cell-primary">${esc(t.name || "—")}</td><td class="mono">${esc(t.short_name || t.shortName || "—")}</td><td class="mono">${esc(t.id || "—")}</td></tr>`).join("")}</tbody></table></div>` : unavailableLine("No teams returned", "The Worker returned an empty teams list.")) : unavailableLine("Teams unavailable", authReason(ctx)))
          : (Array.isArray(ctx.data.players) ? (ctx.data.players.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Player</th><th>Team</th><th>Role</th><th>Player ID</th></tr></thead><tbody>${ctx.data.players.map((p) => `<tr><td class="cell-primary">${esc(p.name || "—")}</td><td>${esc(p.team_name || p.team || "—")}</td><td>${esc(p.role || "—")}</td><td class="mono">${esc(p.id || "—")}</td></tr>`).join("")}</tbody></table></div>` : unavailableLine("No players returned", "The Worker returned an empty players list.")) : unavailableLine("Players unavailable", authReason(ctx)))}
      </section>
    `;
  }

  /* ==================== 8. API MANAGEMENT ==================== */
  function renderApiManagement(_state, ctx) {
    const ep = endpoints();
    const entries = Object.entries(ep);
    return `
      ${pageHeader("API Management", "Worker /admin/api/* routes and session-cookie authentication contract.")}
      <section class="section-band">
        ${sectionHead("Endpoint Contract", `${entries.length} routes`)}
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Key</th><th>Path</th><th>Auth</th></tr></thead>
            <tbody>
              ${entries.map(([key, path]) => {
                const isPublicAuth = key === "authStatus" || key === "authMe" || key === "authBootstrap" || key === "authLogin" || key === "authLogout";
                const isPublicRead = key === "matchLive";
                const authLabel = isPublicRead
                  ? "Public read-only snapshot"
                  : isPublicAuth
                    ? "Public auth (CSRF-checked on mutations)"
                    : "Session cookie + RBAC";
                return `
                  <tr>
                    <td class="mono cell-primary">${esc(key)}</td>
                    <td class="mono">${esc(path)}</td>
                    <td class="cell-secondary">${authLabel}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 9. CLOUDFLARE MONITOR ==================== */
  function renderCloudflare(_state, ctx) {
    const ep = endpoints();
    const m = ctx.data.metrics;
    return `
      ${pageHeader("Cloudflare Monitor", "D1 row counts and collector status (Analytics API not bound).")}
      ${metricStrip([
        { label: "Matches", value: (m?.d1Rows || m?.d1_rows) ? String((m.d1Rows || m.d1_rows).matches ?? "—") : "—", sub: m ? "D1 rows" : "Unavailable", unavailable: !m },
        { label: "Snapshots", value: (m?.d1Rows || m?.d1_rows) ? String((m.d1Rows || m.d1_rows).matchSnapshots ?? (m.d1Rows || m.d1_rows).match_snapshots ?? "—") : "—", sub: m ? "D1 rows" : "Unavailable", unavailable: !m },
        { label: "Commentary", value: (m?.d1Rows || m?.d1_rows) ? String((m.d1Rows || m.d1_rows).commentary ?? "—") : "—", sub: m ? "D1 rows" : "Unavailable", unavailable: !m },
        { label: "Active Sessions", value: (m?.d1Rows || m?.d1_rows) ? String((m.d1Rows || m.d1_rows).activeAdminSessions ?? (m.d1Rows || m.d1_rows).active_admin_sessions ?? "—") : "—", sub: m ? "Hashed in D1" : "Unavailable", unavailable: !m }
      ], "cols-4")}
      <section class="section-band">
        ${sectionHead("Infrastructure Metrics", ep.cloudflareUsage)}
        ${m
          ? unavailableLine("Worker Analytics API unavailable", m.workerAnalytics?.reason || "Not configured.")
          : unavailableLine("Metrics unavailable", authReason(ctx))}
      </section>
    `;
  }

  /* ==================== 10. DATA COLLECTOR ==================== */
  function renderCollector(_state, ctx) {
    const ep = endpoints();
    const col = ctx.data.collectorStatus || ctx.data.summary?.collector;
    return `
      ${pageHeader(
        "Data Collector",
        "Inspect the Worker collector status and configured collection policy.",
        `
          <button type="button" class="btn btn-sm" disabled title="Unavailable until connected to runCollector()">Pause</button>
          <button type="button" class="btn btn-sm" disabled title="Unavailable until connected to runCollector()">Resume</button>
          <button type="button" class="btn btn-danger btn-sm" disabled title="Unavailable until connected to runCollector()">Stop</button>
        `
      )}
      <section class="section-band">
        ${sectionHead("Runtime Control", ep.collectorControl)}
        ${unavailableLine("Controls unavailable", "Scheduled runCollector() does not read collector_policy yet; Pause, Resume, and Stop are disabled to prevent misleading state.")}
      </section>
      <section class="section-band">
        ${sectionHead("Execution Status", "")}
        ${col
          ? `<table class="kv-table"><tbody>
              <tr><td class="kv-key">Collector</td><td class="mono">${esc(col.collector_name || col.name || col.status || "—")}</td></tr>
              <tr><td class="kv-key">Last run</td><td class="mono">${esc(formatTs(col.last_run || col.lastRunAt))}</td></tr>
              <tr><td class="kv-key">Last success</td><td class="mono">${esc(formatTs(col.last_success || col.last_successful_collection))}</td></tr>
              <tr><td class="kv-key">Last error</td><td>${esc(col.last_error || col.last_collection_error || "None")}</td></tr>
              <tr><td class="kv-key">Policy</td><td class="mono">${esc(ctx.data.collectorConfig?.policy || ctx.data.collectorConfig?.mode || "—")}</td></tr>
            </tbody></table>`
          : unavailableLine("Collector state unavailable", authReason(ctx))}
      </section>
    `;
  }

  /* ==================== 11. NOTIFICATIONS & ALERTS ==================== */
  function renderAlerts(_state, ctx) {
    const ep = endpoints();
    const alerts = Array.isArray(ctx.data.alerts) ? ctx.data.alerts : null;
    const canWrite = hasPerm(ctx, "alerts.write");

    return `
      ${pageHeader("Notifications & Alerts", "Operational notices stored in D1 admin_alerts.")}
      <section class="section-band">
        ${sectionHead("Alerts Feed", ep.alertsList)}
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Severity</th><th>Category</th><th>Message</th><th class="num">Action</th></tr></thead>
            <tbody>
              ${alerts && alerts.length
                ? alerts.map((a) => `
                  <tr>
                    <td class="mono cell-secondary">${esc(formatTs(a.created_at))}</td>
                    <td>${statusIndicator(a.severity, a.severity === "critical" ? "danger" : a.severity === "warning" ? "warn" : "muted")}</td>
                    <td>${esc(a.category)}</td>
                    <td><div class="cell-primary">${esc(a.title)}</div><div class="cell-secondary">${esc(a.message)}</div></td>
                    <td class="num">${a.is_read ? `<span class="cell-secondary">Read</span>` : `<button type="button" class="btn btn-sm" data-action="alert-read" data-id="${esc(a.id)}" ${canWrite ? "" : "disabled"}>Mark Read</button>`}</td>
                  </tr>
                `).join("")
                : unavailableRow(5, alerts ? "No alerts" : "Alerts unavailable", alerts ? "D1 admin_alerts table is empty." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 12. ADMIN USERS & AUTHENTICATION ==================== */
  function renderUsers(_state, ctx) {
    const auth = ctx.auth;
    const users = Array.isArray(ctx.data.users) ? ctx.data.users : null;
    const canManage = hasPerm(ctx, "users.manage");
    const canRead = hasPerm(ctx, "users.read");

    if (!auth.authenticated) {
      return `
        ${pageHeader(
          "Admin Sign In",
          "Authenticate with your D1-backed admin username and password. Sessions use HttpOnly, Secure, SameSite cookies."
        )}

        <section class="section-band">
          ${sectionHead("Sign In", auth.apiAvailable ? "POST /admin/api/auth/login" : "Backend not connected")}
          ${!auth.apiAvailable ? unavailableLine("Backend unreachable", "Deploy or connect the Worker backend so /admin/api/auth/login can verify credentials server-side.") : ""}
          <form class="auth-form-stack" data-submit="login">
            ${ctx.ui.authError ? `<div class="auth-error">${esc(ctx.ui.authError)}</div>` : ""}
            <div class="field">
              <label for="loginUsername">Username</label>
              <input id="loginUsername" name="username" type="text" class="input" autocomplete="username" required ${auth.apiAvailable ? "" : "disabled"} />
            </div>
            <div class="field">
              <label for="loginPassword">Password</label>
              <input id="loginPassword" name="password" type="password" class="input" autocomplete="current-password" required ${auth.apiAvailable ? "" : "disabled"} />
            </div>
            <div class="auth-inline-row">
              <button type="submit" class="btn btn-primary btn-sm" ${auth.apiAvailable ? "" : "disabled"}>Sign In</button>
              <button type="button" class="btn btn-sm" data-action="check-session">Retry Backend Check</button>
            </div>
          </form>
        </section>

        ${auth.bootstrapAvailable ? `
          <section class="section-band">
            ${sectionHead("One-Time Super Admin Bootstrap", "POST /admin/api/auth/setup")}
            <form class="auth-form-stack" data-submit="bootstrap">
              <div class="field-hint">No admin accounts exist yet. This setup locks permanently once the first SUPER_ADMIN is created.</div>
              <div class="field">
                <label for="bsUsername">Username</label>
                <input id="bsUsername" name="username" type="text" class="input" minlength="3" maxlength="64" required />
              </div>
              <div class="field">
                <label for="bsDisplay">Display Name</label>
                <input id="bsDisplay" name="displayName" type="text" class="input" maxlength="80" />
              </div>
              <div class="field">
                <label for="bsPassword">Password (min 12 chars)</label>
                <input id="bsPassword" name="password" type="password" class="input" minlength="12" maxlength="256" autocomplete="new-password" required />
              </div>
              ${auth.bootstrapRequiresToken ? `
                <div class="field">
                  <label for="bsToken">Bootstrap Token</label>
                  <input id="bsToken" name="bootstrapToken" type="password" class="input mono" autocomplete="off" required />
                </div>
              ` : ""}
              <div><button type="submit" class="btn btn-primary btn-sm">Create Initial Super Admin</button></div>
            </form>
          </section>
        ` : ""}
      `;
    }

    return `
      ${pageHeader(
        "Admin Users & Permissions",
        "Active session, password management, and D1 role-based access control.",
        `<button type="button" class="btn btn-sm" data-action="logout">Sign Out</button>`
      )}

      <section class="section-band">
        ${sectionHead("Current Session", "HttpOnly Cookie")}
        <table class="kv-table">
          <tbody>
            <tr><td class="kv-key">Username</td><td class="mono">${esc(auth.user.username)}</td></tr>
            <tr><td class="kv-key">Display name</td><td>${esc(auth.user.displayName)}</td></tr>
            <tr><td class="kv-key">Role</td><td class="mono">${esc(auth.user.role)}</td></tr>
            <tr><td class="kv-key">Session expires</td><td class="mono">${esc(formatTs(auth.user.expiresAt))}</td></tr>
            <tr><td class="kv-key">Permissions</td><td class="mono cell-secondary">${esc((auth.user.permissions || []).join(", "))}</td></tr>
          </tbody>
        </table>
      </section>

      <section class="section-band">
        ${sectionHead("Change Password", "Not exposed by Worker API")}
        <form class="auth-form-grid" data-submit="change-password">
          <div class="field">
            <label for="cpCurrent">Current Password</label>
            <input id="cpCurrent" name="currentPassword" type="password" class="input" autocomplete="current-password" required />
          </div>
          <div class="field">
            <label for="cpNext">New Password (min 12 chars)</label>
            <input id="cpNext" name="newPassword" type="password" class="input" minlength="12" maxlength="256" autocomplete="new-password" required />
          </div>
          <div><button type="submit" class="btn btn-primary btn-sm">Update Password</button></div>
        </form>
      </section>

      ${canRead ? `
        <section class="section-band">
          ${sectionHead("Admin Accounts", "GET /admin/api/users")}
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Username</th><th>Display Name</th><th>Role</th><th>Status</th><th class="num">Last Login</th></tr></thead>
              <tbody>
                ${users && users.length
                  ? users.map((u) => `
                    <tr>
                      <td class="mono cell-primary">${esc(u.username)}</td>
                      <td>${esc(u.display_name)}</td>
                      <td class="mono">${esc(u.role_id)}</td>
                      <td>${statusIndicator(u.is_active === 1 ? "Active" : "Disabled", u.is_active === 1 ? "ok" : "muted")}</td>
                      <td class="num mono cell-secondary">${esc(formatTs(u.last_login_at))}</td>
                    </tr>
                  `).join("")
                  : unavailableRow(5, "No users returned", authReason(ctx))}
              </tbody>
            </table>
          </div>
        </section>
      ` : ""}

      ${canManage ? `
        <section class="section-band">
          ${sectionHead("Create Admin User", "POST /admin/api/users")}
          <form class="auth-form-grid" data-submit="create-user">
            <div class="field">
              <label for="nuUsername">Username</label>
              <input id="nuUsername" name="username" type="text" class="input" minlength="3" maxlength="64" required />
            </div>
            <div class="field">
              <label for="nuPassword">Temporary Password (min 12 chars)</label>
              <input id="nuPassword" name="password" type="password" class="input" minlength="12" maxlength="256" autocomplete="new-password" required />
            </div>
            <div class="field">
              <label for="nuRole">Role</label>
              <select id="nuRole" name="roleId" class="select">
                <option value="VIEWER">VIEWER</option>
                <option value="OPERATOR">OPERATOR</option>
                <option value="ADMIN">ADMIN</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>
            <div class="field">
              <label for="nuDisplay">Display Name</label>
              <input id="nuDisplay" name="displayName" type="text" class="input" maxlength="80" />
            </div>
            <div><button type="submit" class="btn btn-primary btn-sm">Create User</button></div>
          </form>
        </section>
      ` : ""}
    `;
  }

  /* ==================== 13. AUDIT LOGS ==================== */
  function renderAudit(_state, ctx) {
    const ep = endpoints();
    const logs = Array.isArray(ctx.data.auditLogs) ? ctx.data.auditLogs : null;
    const q = String(ctx.ui.auditSearch || "").trim().toLowerCase();
    const filtered = (logs || []).filter(
      (l) => !q || `${l.actor_username || ""} ${l.action || ""} ${l.target || ""} ${l.detail || ""}`.toLowerCase().includes(q)
    );

    return `
      ${pageHeader("Audit Logs", "Chronological server-side record of auth events and admin mutations.")}
      <div class="toolbar">
        <div class="search-box">
          ${SEARCH_ICON}
          <input type="search" class="input" placeholder="Filter by actor, action, target…" value="${esc(ctx.ui.auditSearch)}" data-input="audit-search" ${logs ? "" : "disabled"} />
        </div>
        <span class="section-band-meta">${esc(ep.auditLogs)}</span>
      </div>
      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              ${filtered.length
                ? filtered.map((l) => `
                  <tr>
                    <td class="mono cell-secondary nowrap">${esc(formatTs(l.created_at))}</td>
                    <td class="mono">${esc(l.actor_username || "system")}</td>
                    <td class="mono cell-primary">${esc(l.action)}</td>
                    <td class="cell-secondary">${esc(l.target || "—")}</td>
                    <td class="cell-secondary">${esc(l.detail || "")}</td>
                  </tr>
                `).join("")
                : unavailableRow(5, logs ? "No audit entries" : "Audit logs unavailable", logs ? "No matching records in D1." : authReason(ctx))}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 14. APP SETTINGS ==================== */
  function renderSettings(_state, ctx) {
    const ep = endpoints();
    const settings = ctx.data.settings;
    const canWrite = hasPerm(ctx, "settings.write");

    return `
      ${pageHeader("App Settings", "Global settings stored in D1 admin_settings.")}
      <section class="section-band">
        ${sectionHead("Configuration", ep.appSettings)}
        ${!settings
          ? unavailableLine("Settings unavailable", authReason(ctx))
          : `<form data-submit="save-settings">
              <div class="form-grid-3">
                <div class="field">
                  <label for="setMaxHigh">maxHighPrioritySlots</label>
                  <input id="setMaxHigh" name="maxHighPrioritySlots" type="number" min="1" max="50" class="input mono" value="${esc(settings.maxHighPrioritySlots ?? "")}" ${canWrite ? "" : "disabled"} />
                </div>
                <div class="field">
                  <label for="setDefPrio">defaultPriority</label>
                  <select id="setDefPrio" name="defaultPriority" class="select" ${canWrite ? "" : "disabled"}>
                    ${["HIGH", "NORMAL", "LOW", "PAUSED"].map((p) => `<option value="${p}" ${settings.defaultPriority === p ? "selected" : ""}>${p}</option>`).join("")}
                  </select>
                </div>
                <div class="field">
                  <label for="setHideDays">hideFinishedAfterDays</label>
                  <input id="setHideDays" name="hideFinishedAfterDays" type="number" min="0" max="60" class="input mono" value="${esc(settings.hideFinishedAfterDays ?? "")}" ${canWrite ? "" : "disabled"} />
                </div>
              </div>
              <div class="form-actions">
                <span class="field-hint">${canWrite ? "Changes persist directly to D1 via PUT /admin/api/settings." : "Read-only role (settings.write required)."}</span>
                <button type="submit" class="btn btn-primary btn-sm" ${canWrite ? "" : "disabled"}>Save Settings</button>
              </div>
            </form>`}
      </section>
    `;
  }

  function filterMatches(list, search, statusFilter) {
    if (!Array.isArray(list)) return [];
    const q = String(search || "").trim().toLowerCase();
    return list.filter((m) => {
      if (statusFilter && statusFilter !== "All") {
        const s = String(m.status || "").toLowerCase();
        if (statusFilter === "Live" && !/live|in progress|stumps|lunch|tea|rain|innings/.test(s)) return false;
        if (statusFilter === "Upcoming" && !/upcoming|preview|start/.test(s)) return false;
        if (statusFilter === "Finished" && !/won|lost|draw|tie|complete|finish|abandon|no result/.test(s)) return false;
      }
      if (!q) return true;
      return `${m.matchId || ""} ${m.title || ""}`.toLowerCase().includes(q);
    });
  }

  function countBy(list, field) {
    const out = {};
    if (!Array.isArray(list)) return out;
    for (const item of list) {
      const k = item[field];
      out[k] = (out[k] || 0) + 1;
    }
    return out;
  }

  global.AdminViews = {
    dashboard: renderDashboard,
    priority: renderPriority,
    visibility: renderVisibility,
    matches: renderMatches,
    scoreboard: renderScoreboard,
    series: renderSeries,
    "teams-players": renderTeamsPlayers,
    api: renderApiManagement,
    cloudflare: renderCloudflare,
    collector: renderCollector,
    alerts: renderAlerts,
    users: renderUsers,
    audit: renderAudit,
    settings: renderSettings
  };
})(window);
