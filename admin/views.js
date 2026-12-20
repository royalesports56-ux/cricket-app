/* Wicketly Admin Control Center — Flat Operations Console Views
 * Refined compact hierarchy, zero duplicate endpoint labels per section,
 * understated unavailable states, no sample data, no password login/change UI.
 */
(function (global) {
  "use strict";

  const esc = (v) => global.AdminData.escapeHtml(v);
  const endpoints = () => (global.AdminApiClient && global.AdminApiClient.plannedEndpoints) || {};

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
            <span class="metric-value ${item.unavailable !== false ? "is-unavailable" : ""}">${esc(item.value)}</span>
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

  function unavailableDetail(ctx, customText) {
    if (customText) return customText;
    if (ctx.auth.checking) return "Checking Cloudflare Access JWT session.";
    if (ctx.auth.available && !ctx.auth.authenticated) {
      return "Cloudflare Access JWT missing or rejected by Worker.";
    }
    return "Backend API is not connected on this origin.";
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

  /* ==================== 1. DASHBOARD ==================== */
  function renderDashboard(_state, ctx) {
    const ep = endpoints();
    const detail = unavailableDetail(ctx);
    const disabled = ctx.auth.authenticated ? "" : "disabled";

    return `
      ${pageHeader(
        "Operations Overview",
        "Match coverage, polling priority, app visibility, and infrastructure status.",
        `<button type="button" class="btn btn-sm" data-action="check-access" ${ctx.auth.checking ? "disabled" : ""}>${ctx.auth.checking ? "Checking…" : "Refresh Session"}</button>`
      )}

      ${metricStrip([
        { label: "Live Matches", value: "—", sub: "Unavailable" },
        { label: "High Priority", value: "—", sub: "Unavailable" },
        { label: "Visible in App", value: "—", sub: "Unavailable" },
        { label: "Collector", value: "—", sub: "Unavailable" },
        { label: "Unread Alerts", value: "—", sub: "Unavailable" }
      ], "cols-5")}

      <section class="section-band">
        ${sectionHead("Worker Telemetry", ep.cloudflareUsage)}
        <div class="split-2" style="border-bottom:0">
          <section class="section-band">
            ${unavailableLine("Request traffic unavailable", detail)}
          </section>
          <section class="section-band">
            ${unavailableLine("Cache hit ratio unavailable", detail)}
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
              ${unavailableRow(6, "No match summary loaded", detail)}
            </tbody>
          </table>
        </div>
      </section>

      <div class="split-2">
        <section class="section-band">
          ${sectionHead("Operational Alerts", "")}
          ${unavailableLine("Feed unavailable", "No alerts list endpoint is defined in api-client.js.")}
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
              <div class="rule-info"><strong>Access JWT session</strong><span>${ctx.auth.authenticated ? "Verified" : "Unverified · controls locked"}</span></div>
              <button type="button" class="btn btn-sm" data-action="check-access" ${disabled}>Verify</button>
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
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Match Priority",
        "Control polling cadence independently from app visibility.",
        `<button type="button" class="btn btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.matchPriorityBulk)}" ${disabled}>Apply Bulk Priority</button>`
      )}

      ${metricStrip([
        { label: "HIGH", value: "—", sub: "Unavailable" },
        { label: "NORMAL", value: "—", sub: "Unavailable" },
        { label: "LOW", value: "—", sub: "Unavailable" },
        { label: "PAUSED", value: "—", sub: "Unavailable" }
      ], "cols-4")}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Filter by ID, team, series…" value="${esc(ui.search)}" data-input="priority-search" ${disabled} />
          </div>
          <div class="tab-bar" role="tablist" aria-label="Status filter">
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
              <tr>
                <th>Match ID</th>
                <th>Fixture</th>
                <th>Series</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Collector</th>
                <th class="num">Last Update</th>
              </tr>
            </thead>
            <tbody>
              ${unavailableRow(7, "Priority data unavailable", detail)}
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
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "App Match Visibility",
        "Show or hide fixtures in the Android app without stopping collector polling.",
        `<button type="button" class="btn btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.matchVisibilityBulk)}" ${disabled}>Apply Bulk Visibility</button>`
      )}

      ${metricStrip([
        { label: "Visible", value: "—", sub: "Unavailable" },
        { label: "Hidden", value: "—", sub: "Unavailable" },
        { label: "Manual Overrides", value: "—", sub: "Unavailable" },
        { label: "Auto Rules", value: "—", sub: "Unavailable" }
      ], "cols-4")}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Filter by ID, team, series…" value="${esc(ui.search)}" data-input="visibility-search" ${disabled} />
          </div>
          <div class="tab-bar" role="tablist" aria-label="Status filter">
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
              <tr>
                <th>Match ID</th>
                <th>Fixture</th>
                <th>Status</th>
                <th>Visibility</th>
                <th>Source</th>
                <th>Priority</th>
                <th class="num">Action</th>
              </tr>
            </thead>
            <tbody>
              ${unavailableRow(7, "Visibility data unavailable", detail)}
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
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "All Matches",
        "Unified fixture index across live, upcoming, and completed matches.",
        `<button type="button" class="btn btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.matchRefresh)}" ${disabled}>Refresh Selected</button>`
      )}

      <div class="toolbar">
        <div class="toolbar-group">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input" placeholder="Search match ID, teams, venue…" value="${esc(ui.search)}" data-input="matches-search" ${disabled} />
          </div>
          <div class="tab-bar" role="tablist" aria-label="Status filter">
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
              <tr>
                <th>Match ID</th>
                <th>Fixture</th>
                <th>Series / Format</th>
                <th>Status</th>
                <th>Score</th>
                <th>Priority</th>
                <th>Visibility</th>
                <th class="num">Updated</th>
              </tr>
            </thead>
            <tbody>
              ${unavailableRow(8, "Matches list unavailable", detail)}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 5. LIVE SCOREBOARD ==================== */
  function renderScoreboard(_state, ctx) {
    const ep = endpoints();
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Live Scoreboard",
        "Operational snapshot of live match state, active batters, current bowler, and commentary."
      )}

      <section class="section-band">
        ${sectionHead("Fixture Selector", ep.matchesList)}
        ${unavailableLine("No live fixtures loaded", detail)}
      </section>

      <div class="split-2">
        <section class="section-band">
          ${sectionHead("Active Batters", "")}
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead>
              <tbody>
                ${unavailableRow(6, "Batting state unavailable", "Requires live Worker response.")}
              </tbody>
            </table>
          </div>
        </section>

        <section class="section-band">
          ${sectionHead("Current Bowler", "")}
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">M</th><th class="num">R</th><th class="num">W</th><th class="num">ECON</th></tr></thead>
              <tbody>
                ${unavailableRow(6, "Bowling state unavailable", "Requires live Worker response.")}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section class="section-band">
        ${sectionHead("Commentary Feed", "")}
        ${unavailableLine("Commentary unavailable", "Live feed is not connected in this standalone console.")}
      </section>
    `;
  }

  /* ==================== 6. SERIES & TOURNAMENTS ==================== */
  function renderSeries(_state, ctx) {
    const ep = endpoints();
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Series & Tournaments",
        "Series-level visibility controls and tournament schedule metadata."
      )}

      <section class="section-band">
        ${sectionHead("Series Directory", ep.seriesVisibility)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Series ID</th>
                <th>Series Name</th>
                <th>Format</th>
                <th>Dates</th>
                <th class="num">Matches</th>
                <th>Visibility</th>
              </tr>
            </thead>
            <tbody>
              ${unavailableRow(6, "Series directory unavailable", `${detail} Only series visibility update is declared.`)}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 7. TEAMS & PLAYERS ==================== */
  function renderTeamsPlayers(_state, ctx) {
    const tab = ctx.ui.directoryTab || "teams";

    return `
      ${pageHeader(
        "Teams & Players",
        "Directory schema for teams and player records."
      )}

      <div class="toolbar">
        <div class="tab-bar" role="tablist" aria-label="Directory tab">
          <button type="button" class="tab-btn ${tab === "teams" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="teams">Teams</button>
          <button type="button" class="tab-btn ${tab === "players" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="players">Players</button>
        </div>
        <span class="section-band-meta">No endpoint defined</span>
      </div>

      <section class="section-band">
        ${tab === "teams" ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Team ID</th><th>Name</th><th>Short</th><th>Category</th><th>Logo Status</th></tr></thead>
              <tbody>
                ${unavailableRow(5, "Teams directory unavailable", "No teams endpoint is declared in api-client.js.")}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Player ID</th><th>Name</th><th>Role</th><th>Team</th><th>Image Status</th></tr></thead>
              <tbody>
                ${unavailableRow(5, "Players directory unavailable", "No players endpoint is declared in api-client.js.")}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;
  }

  /* ==================== 8. API MANAGEMENT ==================== */
  function renderApiManagement(_state, ctx) {
    const ep = endpoints();
    const entries = Object.entries(ep);
    const legacyAuthKeys = new Set(["authLogin", "authLogout", "authChangePassword"]);

    return `
      ${pageHeader(
        "API Management",
        "Preserved AdminApiClient contract paths and runtime policy status."
      )}

      <section class="section-band">
        ${sectionHead("Endpoint Contract", `${entries.length} paths · api-client.js`)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Path</th>
                <th>Status</th>
                <th>Auth</th>
                <th class="num">Latency</th>
              </tr>
            </thead>
            <tbody>
              ${entries.map(([key, path]) => {
                const isLegacy = legacyAuthKeys.has(key);
                return `
                  <tr>
                    <td class="mono cell-primary">${esc(key)}</td>
                    <td class="mono">${esc(path)}</td>
                    <td>${isLegacy ? statusIndicator("Unused (legacy)", "muted") : statusIndicator("Not connected", "warn")}</td>
                    <td class="cell-secondary">${isLegacy ? "Disabled · Access JWT used" : "Cloudflare Access JWT"}</td>
                    <td class="num mono cell-secondary">—</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section-band">
        ${sectionHead("Policy Configuration", "")}
        ${unavailableLine("Policy editing unavailable", unavailableDetail(ctx))}
      </section>
    `;
  }

  /* ==================== 9. CLOUDFLARE MONITOR ==================== */
  function renderCloudflare(_state, ctx) {
    const ep = endpoints();
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Cloudflare Monitor",
        "Worker traffic, cache efficiency, error rate, D1 storage, and cron status."
      )}

      ${metricStrip([
        { label: "Worker Health", value: "—", sub: "Unavailable" },
        { label: "Cache Hit Rate", value: "—", sub: "Unavailable" },
        { label: "Error Rate", value: "—", sub: "Unavailable" },
        { label: "D1 Storage", value: "—", sub: "Unavailable" }
      ], "cols-4")}

      <section class="section-band">
        ${sectionHead("Infrastructure Metrics", ep.cloudflareUsage)}
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Metric</th><th>Status</th><th>Detail</th></tr></thead>
            <tbody>
              <tr><td class="cell-primary">Worker requests &amp; errors</td><td>${statusIndicator("Unavailable", "muted")}</td><td class="cell-secondary">${esc(detail)}</td></tr>
              <tr><td class="cell-primary">D1 database size &amp; rows</td><td>${statusIndicator("Unavailable", "muted")}</td><td class="cell-secondary">${esc(detail)}</td></tr>
              <tr><td class="cell-primary">Edge cache hit ratio</td><td>${statusIndicator("Unavailable", "muted")}</td><td class="cell-secondary">${esc(detail)}</td></tr>
              <tr><td class="cell-primary">Cron execution history</td><td>${statusIndicator("Unavailable", "muted")}</td><td class="cell-secondary">${esc(detail)}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 10. DATA COLLECTOR ==================== */
  function renderCollector(_state, ctx) {
    const ep = endpoints();
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Data Collector",
        "Polling controls and execution status across tracked matches.",
        `
          <button type="button" class="btn btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.collectorControl)}" ${disabled}>Pause</button>
          <button type="button" class="btn btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.collectorControl)}" ${disabled}>Resume</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.collectorControl)}" ${disabled}>Stop</button>
        `
      )}

      ${metricStrip([
        { label: "Collector State", value: "—", sub: "Unavailable" },
        { label: "Active Matches", value: "—", sub: "Unavailable" },
        { label: "Failed Matches", value: "—", sub: "Unavailable" },
        { label: "Base Interval", value: "—", sub: "Unavailable" }
      ], "cols-4")}

      <section class="section-band">
        ${sectionHead("Execution Status", ep.collectorControl)}
        ${unavailableLine("Collector telemetry unavailable", detail)}
      </section>
    `;
  }

  /* ==================== 11. NOTIFICATIONS & ALERTS ==================== */
  function renderAlerts(_state, ctx) {
    const ep = endpoints();
    const filter = ctx.ui.alertFilter || "All";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Notifications & Alerts",
        "API failures, stale scores, collector issues, and quota threshold notices."
      )}

      <div class="toolbar">
        <div class="tab-bar" role="tablist" aria-label="Alert filter">
          ${["All", "Unread", "Critical"].map((f) => `
            <button type="button" class="tab-btn ${filter === f ? "is-active" : ""}" data-action="set-alert-filter" data-value="${f}">${f}</button>
          `).join("")}
        </div>
        <span class="section-band-meta">${esc(ep.alertsMarkRead)}</span>
      </div>

      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Severity</th><th>Category</th><th>Message</th><th class="num">Action</th></tr></thead>
            <tbody>
              ${unavailableRow(5, "Alerts feed unavailable", `${detail} No alerts list endpoint is declared.`)}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 12. ADMIN USERS & PERMISSIONS ==================== */
  function renderUsers(_state, ctx) {
    const auth = ctx.auth;
    const statusTone = auth.authenticated ? "ok" : auth.checking ? "muted" : "warn";
    const statusLabel = auth.authenticated
      ? "Verified via Cloudflare Access JWT"
      : auth.checking
        ? "Checking session…"
        : "Unverified";

    return `
      ${pageHeader(
        "Admin Users & Permissions",
        "Cloudflare Access JWT boundary. Password login and password changes are excluded.",
        `<button type="button" class="btn btn-sm" data-action="check-access" ${auth.checking ? "disabled" : ""}>${auth.checking ? "Checking…" : "Check Access Session"}</button>`
      )}

      <section class="section-band">
        ${sectionHead("Authentication", "Cloudflare Access JWT")}
        <table class="kv-table">
          <tbody>
            <tr>
              <td class="kv-key">Mechanism</td>
              <td>Cloudflare Access JWT (<span class="mono">Cf-Access-Jwt-Assertion</span> / <span class="mono">CF_Authorization</span>)</td>
            </tr>
            <tr>
              <td class="kv-key">Status</td>
              <td>${statusIndicator(statusLabel, statusTone)}</td>
            </tr>
            <tr>
              <td class="kv-key">Session probe</td>
              <td class="mono">${esc(auth.endpoint || endpoints().dashboardSummary)}</td>
            </tr>
            <tr>
              <td class="kv-key">HTTP status</td>
              <td class="mono">${auth.status ? esc(String(auth.status)) : "No response"}</td>
            </tr>
            <tr>
              <td class="kv-key">Detail</td>
              <td class="cell-secondary">${esc(auth.reason || "Not checked.")}</td>
            </tr>
            <tr>
              <td class="kv-key">Password login</td>
              <td class="cell-secondary">Disabled</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="section-band">
        ${sectionHead("Admin Directory & Permissions", "No endpoint defined")}
        ${unavailableLine("Directory unavailable", "Role and permission checks must be enforced server-side by the Worker.")}
      </section>
    `;
  }

  /* ==================== 13. AUDIT LOGS ==================== */
  function renderAudit(_state, ctx) {
    const ep = endpoints();
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "Audit Logs",
        "Chronological record of admin mutations stored server-side in D1."
      )}

      <div class="toolbar">
        <div class="search-box">
          ${SEARCH_ICON}
          <input type="search" class="input" placeholder="Filter by actor, action, target…" value="${esc(ctx.ui.auditSearch)}" data-input="audit-search" ${disabled} />
        </div>
        <span class="section-band-meta">${esc(ep.auditLogs)}</span>
      </div>

      <section class="section-band">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              ${unavailableRow(5, "Audit logs unavailable", detail)}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /* ==================== 14. APP SETTINGS ==================== */
  function renderSettings(_state, ctx) {
    const ep = endpoints();
    const disabled = ctx.auth.authenticated ? "" : "disabled";
    const detail = unavailableDetail(ctx);

    return `
      ${pageHeader(
        "App Settings",
        "Global priority limits, polling defaults, cache TTLs, and visibility rules."
      )}

      <section class="section-band">
        ${sectionHead("Configuration", ep.appSettings)}
        ${unavailableLine("Live settings unavailable", detail)}
        <div class="form-grid-3" style="border-top:1px solid var(--border)">
          <div class="field">
            <label for="setMaxHigh">Max High Priority matches</label>
            <input id="setMaxHigh" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
          <div class="field">
            <label for="setDefPrio">Default priority for new matches</label>
            <input id="setDefPrio" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
          <div class="field">
            <label for="setHideDays">Hide finished after (days)</label>
            <input id="setHideDays" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
          <div class="field">
            <label for="setCacheLive">/live-matches TTL (sec)</label>
            <input id="setCacheLive" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
          <div class="field">
            <label for="setCacheScore">/score TTL (sec)</label>
            <input id="setCacheScore" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
          <div class="field">
            <label for="setCacheStale">Stale-if-error TTL (sec)</label>
            <input id="setCacheStale" type="text" class="input mono" value="—" ${disabled} readonly />
          </div>
        </div>
        <div class="form-actions">
          <span class="field-hint">Editable only after Cloudflare Access JWT verification succeeds.</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="blocked-mutation" data-endpoint="${esc(ep.appSettings)}" ${disabled}>Save Settings</button>
        </div>
      </section>
    `;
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
