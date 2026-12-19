/* Wicketly Admin Control Center — All 14 Section View Renderers */
(function (global) {
  "use strict";

  const {
    escapeHtml: esc,
    computeEffectiveVisibility,
    getMatchStats,
    formatRelativeTime,
    formatClock
  } = global.AdminData;
  const { renderAreaLineChart, renderGroupedBarChart, renderMeter, formatCompact } = global.AdminCharts;

  const SEARCH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;

  function statusClass(status) {
    if (status === "Live") return "status-ok";
    if (status === "Upcoming") return "status-accent";
    return "status-muted";
  }

  function collectorClass(colState) {
    if (colState === "active") return "status-ok";
    if (colState === "paused") return "status-warn";
    if (colState === "error") return "status-danger";
    return "status-muted";
  }

  function collectorLabel(colState) {
    if (colState === "active") return "Collecting";
    if (colState === "paused") return "Paused";
    if (colState === "error") return "Error";
    return "Idle";
  }

  function teamCrest(team, large = false) {
    return `<span class="team-crest${large ? " team-crest-lg" : ""}" style="background:${esc(team.color || "#334155")}" aria-hidden="true">${esc((team.short || team.shortName || "TM").slice(0, 3))}</span>`;
  }

  function filterAndSortMatches(matches, ui, state) {
    const q = String(ui.search || "").trim().toLowerCase();
    const statusFilter = ui.statusFilter || "All";
    const visFilter = ui.visFilter || "All";
    const prioFilter = ui.prioFilter || "All";
    const seriesFilter = ui.seriesFilter || "All";
    const sortBy = ui.sortBy || "status";

    const list = matches.filter((m) => {
      if (statusFilter !== "All" && m.status !== statusFilter) return false;
      if (prioFilter !== "All" && m.priority !== prioFilter) return false;
      if (seriesFilter !== "All" && m.seriesId !== seriesFilter) return false;
      if (visFilter !== "All") {
        const eff = computeEffectiveVisibility(m, state);
        if (visFilter === "Visible" && !eff.visible) return false;
        if (visFilter === "Hidden" && eff.visible) return false;
        if (visFilter === "Manual" && eff.source !== "manual") return false;
      }
      if (q) {
        const hay = `${m.id} ${m.title} ${m.teamA.name} ${m.teamB.name} ${m.seriesName} ${m.tournament} ${m.venue}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const statusOrder = { Live: 0, Upcoming: 1, Finished: 2 };
    const prioOrder = { HIGH: 0, NORMAL: 1, LOW: 2, PAUSED: 3 };
    list.sort((a, b) => {
      if (sortBy === "priority") return (prioOrder[a.priority] ?? 9) - (prioOrder[b.priority] ?? 9);
      if (sortBy === "updated") return new Date(b.lastUpdateAt).getTime() - new Date(a.lastUpdateAt).getTime();
      if (sortBy === "id") return Number(a.id) - Number(b.id);
      return (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || (prioOrder[a.priority] ?? 9) - (prioOrder[b.priority] ?? 9);
    });
    return list;
  }

  /* ==================== 1. DASHBOARD ==================== */
  function renderDashboard(state, ctx) {
    const stats = getMatchStats(state);
    const maxHigh = Number(state.settings.maxHighPrioritySlots || 4);
    const overHighLimit = stats.highPriority > maxHigh;
    const cf = state.cloudflare;
    const col = state.collector;
    const unreadAlerts = state.alerts.filter((a) => !a.read);
    const totalErrors = state.apiErrorLogs.length;

    return `
      <div class="page-intro">
        <div>
          <h1>Operations Dashboard</h1>
          <p>Central overview of matches, app visibility, API usage, Cloudflare quotas, and collector status. All figures below are clearly labelled prototype/sample data.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="nav" data-route="visibility">Manage App Visibility</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="collector-manual-refresh">Refresh Sample Sync</button>
        </div>
      </div>

      <div class="banner banner-warn">
        <span><strong>Prototype data active:</strong> Not connected to production Cloudflare Worker or D1 database. Metrics shown are sample data for layout and workflow review.</span>
        <button type="button" class="btn-link" data-action="nav" data-route="cloudflare">View metric sources</button>
      </div>

      ${overHighLimit ? `
        <div class="banner banner-danger">
          <span><strong>High Priority limit exceeded:</strong> ${stats.highPriority} matches are set to HIGH (configured limit: ${maxHigh}).</span>
          <button type="button" class="btn-link" data-action="nav" data-route="priority">Adjust priorities</button>
        </div>` : ""}

      <div class="kpi-grid kpi-grid-5">
        <div class="kpi">
          <span class="kpi-label">Total matches</span>
          <span class="kpi-value">${stats.total}</span>
          <span class="kpi-meta">Sample catalog</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Live matches</span>
          <span class="kpi-value is-ok">${stats.live}</span>
          <span class="kpi-meta">${stats.activeCollecting} collecting</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Upcoming matches</span>
          <span class="kpi-value is-accent">${stats.upcoming}</span>
          <span class="kpi-meta">Scheduled fixtures</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Finished matches</span>
          <span class="kpi-value">${stats.finished}</span>
          <span class="kpi-meta">Completed results</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">High-priority matches</span>
          <span class="kpi-value ${overHighLimit ? "is-danger" : ""}">${stats.highPriority}<span style="font-size:14px;color:var(--text-muted);font-weight:500"> / ${maxHigh}</span></span>
          <span class="kpi-meta">${overHighLimit ? "Exceeds slot cap" : "Within configured cap"}</span>
        </div>
      </div>

      <div class="kpi-grid kpi-grid-5">
        <div class="kpi">
          <span class="kpi-label">Visible in app</span>
          <span class="kpi-value is-ok">${stats.visibleCount}</span>
          <span class="kpi-meta">Effective visibility</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Hidden from app</span>
          <span class="kpi-value is-warn">${stats.hiddenCount}</span>
          <span class="kpi-meta">Independent of priority</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">API requests (24h)</span>
          <span class="kpi-value is-sm">${formatCompact(cf.workerRequestsToday)}</span>
          <span class="kpi-meta">Sample · ${totalErrors} logged errors</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Worker &amp; D1 health</span>
          <span class="kpi-value is-sm is-ok">Healthy</span>
          <span class="kpi-meta">Sample · D1 ${cf.d1SizeMb} MB</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Collector status</span>
          <span class="kpi-value is-sm ${col.status === "running" ? "is-ok" : col.status === "paused" ? "is-warn" : "is-danger"}">${esc(col.status.charAt(0).toUpperCase() + col.status.slice(1))}</span>
          <span class="kpi-meta">Last sync ${esc(formatRelativeTime(col.lastSuccessAt))}</span>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Daily API Usage</div>
              <div class="panel-sub">Sample request volume over the last 7 days</div>
            </div>
            <span class="cell-meta-line">Sample data</span>
          </div>
          <div class="chart-body">
            ${renderAreaLineChart(state.charts.dailyApiUsage, { stroke: "#1d4ed8", fill: "rgba(29,78,216,0.09)", unit: "requests", ariaLabel: "Daily API Usage chart" })}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Cloud Resource Usage</div>
              <div class="panel-sub">Sample weekly Worker vs D1 quota utilization (%)</div>
            </div>
            <span class="cell-meta-line">Sample data</span>
          </div>
          <div class="chart-body">
            ${renderGroupedBarChart(
              state.charts.cloudResourceUsage,
              { key: "workerPct", label: "Worker requests", color: "#1d4ed8" },
              { key: "d1Pct", label: "D1 storage/rows", color: "#0f172a" },
              { suffix: "%", maxVal: 100, ariaLabel: "Cloud Resource Usage chart" }
            )}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Match Collection Activity</div>
              <div class="panel-sub">Sample successful vs failed collector polls</div>
            </div>
            <span class="cell-meta-line">Sample data</span>
          </div>
          <div class="chart-body">
            ${renderGroupedBarChart(
              state.charts.collectorActivity,
              { key: "ok", label: "Successful runs", color: "#15803d" },
              { key: "fail", label: "Failed runs", color: "#b91c1c" },
              { ariaLabel: "Match Collection Activity chart" }
            )}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Live Match Activity</div>
              <div class="panel-sub">Sample concurrent live matches tracked today</div>
            </div>
            <span class="cell-meta-line">Sample data</span>
          </div>
          <div class="chart-body">
            ${renderAreaLineChart(state.charts.liveMatchActivity, { stroke: "#15803d", fill: "rgba(21,128,61,0.10)", unit: "matches", ariaLabel: "Live Match Activity chart" })}
          </div>
        </div>
      </div>

      <div class="grid-sidebar-split">
        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Visibility vs. Priority Snapshot</div>
              <div class="panel-sub">Demonstrates independent control of app visibility and background polling</div>
            </div>
            <button type="button" class="btn-link" data-action="nav" data-route="priority">Open Match Priority</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Match</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>App Visibility</th>
                  <th>Collector</th>
                </tr>
              </thead>
              <tbody>
                ${state.matches.slice(0, 6).map((m) => {
                  const eff = computeEffectiveVisibility(m, state);
                  return `
                    <tr>
                      <td>
                        <div class="cell-primary">${esc(m.title)}</div>
                        <div class="cell-secondary mono">${esc(m.id)} · ${esc(m.seriesName)}</div>
                      </td>
                      <td><span class="status-txt ${statusClass(m.status)}">${esc(m.status)}</span></td>
                      <td><span class="mono" style="font-size:12px;font-weight:600">${esc(m.priority)}</span></td>
                      <td>
                        <span class="status-txt ${eff.visible ? "status-ok" : "status-danger"}">${eff.visible ? "Visible in App" : "Hidden from App"}</span>
                        <div class="cell-secondary">${esc(eff.reason)}</div>
                      </td>
                      <td><span class="status-txt ${collectorClass(m.collectorState)}">${esc(collectorLabel(m.collectorState))}</span></td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Recent Unread Alerts (${unreadAlerts.length})</div>
              <div class="panel-sub">Sample operational notifications</div>
            </div>
            <button type="button" class="btn-link" data-action="nav" data-route="alerts">All alerts</button>
          </div>
          ${unreadAlerts.length ? unreadAlerts.slice(0, 4).map((a) => `
            <div class="alert-item is-unread">
              <div class="alert-body">
                <div class="alert-title">${esc(a.title)}</div>
                <div class="alert-desc">${esc(a.desc)}</div>
                <div class="alert-meta">
                  <span class="status-txt ${a.severity === "Critical" ? "status-danger" : "status-warn"}">${esc(a.severity)}</span>
                  <span>·</span>
                  <span>${esc(a.category)}</span>
                  <span>·</span>
                  <span>${esc(formatRelativeTime(a.at))}</span>
                </div>
              </div>
              <button type="button" class="btn btn-xs" data-action="alert-read" data-id="${esc(a.id)}">Mark read</button>
            </div>`).join("") : `<div class="empty-state"><strong>All alerts read</strong><p>No unread sample alerts remain.</p></div>`}
        </div>
      </div>
    `;
  }

  /* ==================== 2. MATCH PRIORITY ==================== */
  function renderPriority(state, ctx) {
    const ui = ctx.ui.priority;
    const filtered = filterAndSortMatches(state.matches, ui, state);
    const stats = getMatchStats(state);
    const maxHigh = Number(state.settings.maxHighPrioritySlots || 4);
    const overLimit = stats.highPriority > maxHigh;
    const selectedIds = ctx.selections.priority;
    const allChecked = filtered.length > 0 && filtered.every((m) => selectedIds.has(m.id));
    const freqs = state.settings.frequencies;

    return `
      <div class="page-intro">
        <div>
          <h1>Match Priority Management</h1>
          <p>Control background data collection priority independently of App Match Visibility. Higher priority matches poll more frequently.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="collector-manual-refresh">Manual Refresh All</button>
        </div>
      </div>

      ${overLimit ? `
        <div class="banner banner-danger">
          <span><strong>High Priority slot warning:</strong> ${stats.highPriority} matches are assigned HIGH, exceeding the configured limit of ${maxHigh} slots. Increase the slot cap or downgrade completed/lower-interest fixtures.</span>
          <button type="button" class="btn btn-sm" data-action="nav" data-route="settings">Configure slot cap</button>
        </div>` : `
        <div class="banner banner-info">
          <span><strong>High Priority usage:</strong> ${stats.highPriority} of ${maxHigh} slots used. Auto-remove after match completion is <strong>${state.settings.autoRemovePriorityOnFinish ? "enabled" : "disabled"}</strong>.</span>
          <span class="mono" style="font-size:12px">HIGH ${freqs.HIGH}s · NORMAL ${freqs.NORMAL}s · LOW ${freqs.LOW}s</span>
        </div>`}

      <div class="grid-3">
        <div class="panel panel-pad">
          <div class="field">
            <label for="prioMaxSlots">Max High Priority slots</label>
            <input id="prioMaxSlots" type="number" min="1" max="20" class="input input-sm mono" value="${esc(maxHigh)}" data-change="prio-max-slots" />
            <span class="field-hint">Shows warning when exceeded.</span>
          </div>
        </div>
        <div class="panel panel-pad">
          <div class="field">
            <label>Polling frequency (seconds)</label>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">
              <input type="number" min="2" max="120" class="input input-sm mono" value="${esc(freqs.HIGH)}" aria-label="HIGH frequency" data-change="prio-freq" data-tier="HIGH" title="HIGH (sec)" />
              <input type="number" min="5" max="300" class="input input-sm mono" value="${esc(freqs.NORMAL)}" aria-label="NORMAL frequency" data-change="prio-freq" data-tier="NORMAL" title="NORMAL (sec)" />
              <input type="number" min="15" max="600" class="input input-sm mono" value="${esc(freqs.LOW)}" aria-label="LOW frequency" data-change="prio-freq" data-tier="LOW" title="LOW (sec)" />
            </div>
            <span class="field-hint">HIGH · NORMAL · LOW (seconds)</span>
          </div>
        </div>
        <div class="panel panel-pad" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
          <div>
            <strong style="font-size:13px">Auto-remove on completion</strong>
            <div class="field-hint">Drop priority to LOW when a match finishes.</div>
          </div>
          <button type="button" class="switch is-blue" role="switch" aria-checked="${state.settings.autoRemovePriorityOnFinish ? "true" : "false"}" data-action="toggle-auto-remove-prio">
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="switch-label">${state.settings.autoRemovePriorityOnFinish ? "On" : "Off"}</span>
          </button>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-box">
              ${SEARCH_ICON}
              <input type="search" class="input input-sm" placeholder="Search match ID, team, series..." value="${esc(ui.search)}" data-input="filter" data-view="priority" data-field="search" />
            </div>
            <div class="segmented" role="group" aria-label="Status filter">
              ${["All", "Live", "Upcoming", "Finished"].map((s) => `<button type="button" class="seg-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="set-filter" data-view="priority" data-field="statusFilter" data-value="${s}">${s}</button>`).join("")}
            </div>
          </div>
          <div class="toolbar-group">
            <select class="select select-inline" data-change="set-filter-select" data-view="priority" data-field="prioFilter" aria-label="Priority filter">
              ${["All", "HIGH", "NORMAL", "LOW", "PAUSED"].map((p) => `<option value="${p}" ${ui.prioFilter === p ? "selected" : ""}>${p === "All" ? "All priorities" : p}</option>`).join("")}
            </select>
            <select class="select select-inline" data-change="set-filter-select" data-view="priority" data-field="sortBy" aria-label="Sort matches">
              <option value="status" ${ui.sortBy === "status" ? "selected" : ""}>Sort: Status</option>
              <option value="priority" ${ui.sortBy === "priority" ? "selected" : ""}>Sort: Priority</option>
              <option value="updated" ${ui.sortBy === "updated" ? "selected" : ""}>Sort: Last update</option>
              <option value="id" ${ui.sortBy === "id" ? "selected" : ""}>Sort: Match ID</option>
            </select>
          </div>
        </div>

        ${selectedIds.size > 0 ? `
          <div class="bulk-bar">
            <span><strong>${selectedIds.size}</strong> match${selectedIds.size === 1 ? "" : "es"} selected</span>
            <div class="bulk-actions">
              <button type="button" class="btn btn-sm" data-action="bulk-priority" data-prio="HIGH">Set HIGH</button>
              <button type="button" class="btn btn-sm" data-action="bulk-priority" data-prio="NORMAL">Set NORMAL</button>
              <button type="button" class="btn btn-sm" data-action="bulk-priority" data-prio="LOW">Set LOW</button>
              <button type="button" class="btn btn-sm" data-action="bulk-priority" data-prio="PAUSED">Pause Collection</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="clear-selection" data-view="priority">Clear</button>
            </div>
          </div>` : ""}

        ${filtered.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:36px"><input type="checkbox" aria-label="Select all" ${allChecked ? "checked" : ""} data-change="toggle-select-all" data-view="priority" /></th>
                  <th>Match ID</th>
                  <th>Teams &amp; Series</th>
                  <th>Status</th>
                  <th>Current Score</th>
                  <th>Priority</th>
                  <th>Last Update</th>
                  <th>Collector</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((m) => `
                  <tr class="${selectedIds.has(m.id) ? "is-selected" : ""}">
                    <td><input type="checkbox" aria-label="Select match ${esc(m.id)}" ${selectedIds.has(m.id) ? "checked" : ""} data-change="toggle-select" data-view="priority" data-id="${esc(m.id)}" /></td>
                    <td class="mono">${esc(m.id)}</td>
                    <td>
                      <div class="cell-primary">${esc(m.teamA.short)} vs ${esc(m.teamB.short)} · ${esc(m.format)}</div>
                      <div class="cell-secondary">${esc(m.seriesName)}</div>
                    </td>
                    <td><span class="status-txt ${statusClass(m.status)}">${esc(m.status)}</span></td>
                    <td class="mono" style="font-size:12px">${esc(m.currentScore)}</td>
                    <td>
                      <select class="prio-select" data-prio="${esc(m.priority)}" data-change="match-priority" data-id="${esc(m.id)}" aria-label="Priority for ${esc(m.title)}">
                        ${["HIGH", "NORMAL", "LOW", "PAUSED"].map((p) => `<option value="${p}" ${m.priority === p ? "selected" : ""}>${p}</option>`).join("")}
                      </select>
                    </td>
                    <td class="mono" style="font-size:12px;color:var(--text-secondary)">${esc(formatRelativeTime(m.lastUpdateAt))}</td>
                    <td><span class="status-txt ${collectorClass(m.collectorState)}">${esc(collectorLabel(m.collectorState))}</span></td>
                    <td class="num nowrap">
                      <button type="button" class="btn btn-xs" data-action="match-refresh" data-id="${esc(m.id)}">Refresh</button>
                      <button type="button" class="btn btn-xs" data-action="match-pause-toggle" data-id="${esc(m.id)}">${m.collectorState === "paused" ? "Resume" : "Pause"}</button>
                    </td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty-state"><strong>No matches match these filters</strong><p>Clear your search or status filter to view the sample catalog.</p><button type="button" class="btn btn-sm" data-action="reset-filters" data-view="priority">Reset filters</button></div>`}
      </div>
    `;
  }

  /* ==================== 3. APP MATCH VISIBILITY ==================== */
  function renderVisibility(state, ctx) {
    const ui = ctx.ui.visibility;
    const filtered = filterAndSortMatches(state.matches, ui, state);
    const stats = getMatchStats(state);
    const rules = state.settings.visibilityRules;
    const selectedIds = ctx.selections.visibility;
    const allChecked = filtered.length > 0 && filtered.every((m) => selectedIds.has(m.id));
    const tournaments = [...new Set(state.matches.map((m) => m.tournament))];

    return `
      <div class="page-intro">
        <div>
          <h1>App Match Visibility</h1>
          <p>Decide exactly which matches appear inside the Android cricket app. Visibility is strictly independent from background collection priority.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="nav" data-route="priority">Go to Match Priority</button>
        </div>
      </div>

      <div class="banner banner-info">
        <span><strong>Independent control:</strong> Hiding a match from the app does <strong>not</strong> stop data collection or change its priority. A match can remain HIGH priority while hidden, or LOW priority while visible.</span>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi">
          <span class="kpi-label">Visible in app</span>
          <span class="kpi-value is-ok">${stats.visibleCount}</span>
          <span class="kpi-meta">Shown to Android users</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Hidden from app</span>
          <span class="kpi-value is-danger">${stats.hiddenCount}</span>
          <span class="kpi-meta">Excluded from app feed</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Manual overrides</span>
          <span class="kpi-value is-accent">${state.matches.filter((m) => typeof m.visibilityOverride === "boolean").length}</span>
          <span class="kpi-meta">Bypass automatic rules</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Hidden but collecting</span>
          <span class="kpi-value is-warn">${state.matches.filter((m) => !computeEffectiveVisibility(m, state).visible && m.collectorState === "active").length}</span>
          <span class="kpi-meta">Background polling active</span>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <div class="panel-title">Bulk Series Visibility</div>
            <div class="panel-sub">Show or hide all matches belonging to a series at once (confirmation required)</div>
          </div>
        </div>
        <div class="rule-list">
          ${state.series.map((s) => {
            const count = state.matches.filter((m) => m.seriesId === s.id).length;
            return `
              <div class="rule-row">
                <div class="rule-info">
                  <strong>${esc(s.name)}</strong>
                  <span>${esc(s.tournament)} · ${esc(s.format)} · ${count} sample fixture${count === 1 ? "" : "s"} · Currently <b class="${s.visibleInApp ? "status-ok" : "status-danger"}">${s.visibleInApp ? "Visible" : "Hidden"}</b></span>
                </div>
                <div class="inline-actions">
                  <button type="button" class="btn btn-sm" data-action="bulk-series-visibility" data-series-id="${esc(s.id)}" data-visible="true">Show all in series</button>
                  <button type="button" class="btn btn-sm" data-action="bulk-series-visibility" data-series-id="${esc(s.id)}" data-visible="false">Hide entire series</button>
                </div>
              </div>`;
          }).join("")}
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-box">
              ${SEARCH_ICON}
              <input type="search" class="input input-sm" placeholder="Search team, series, or match ID..." value="${esc(ui.search)}" data-input="filter" data-view="visibility" data-field="search" />
            </div>
            <div class="segmented" role="group" aria-label="Match status filter">
              ${["All", "Live", "Upcoming", "Finished"].map((s) => `<button type="button" class="seg-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="set-filter" data-view="visibility" data-field="statusFilter" data-value="${s}">${s}</button>`).join("")}
            </div>
          </div>
          <div class="toolbar-group">
            <select class="select select-inline" data-change="set-filter-select" data-view="visibility" data-field="visFilter" aria-label="Visibility filter">
              <option value="All" ${ui.visFilter === "All" ? "selected" : ""}>All visibility</option>
              <option value="Visible" ${ui.visFilter === "Visible" ? "selected" : ""}>Visible in app</option>
              <option value="Hidden" ${ui.visFilter === "Hidden" ? "selected" : ""}>Hidden from app</option>
              <option value="Manual" ${ui.visFilter === "Manual" ? "selected" : ""}>Manual overrides</option>
            </select>
          </div>
        </div>

        ${selectedIds.size > 0 ? `
          <div class="bulk-bar">
            <span><strong>${selectedIds.size}</strong> match${selectedIds.size === 1 ? "" : "es"} selected</span>
            <div class="bulk-actions">
              <button type="button" class="btn btn-primary btn-sm" data-action="bulk-visibility" data-visible="true">Show in App</button>
              <button type="button" class="btn btn-danger btn-sm" data-action="bulk-visibility" data-visible="false">Hide from App</button>
              <button type="button" class="btn btn-sm" data-action="bulk-visibility-reset">Reset to Auto Rule</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="clear-selection" data-view="visibility">Clear</button>
            </div>
          </div>` : ""}

        ${filtered.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:36px"><input type="checkbox" aria-label="Select all" ${allChecked ? "checked" : ""} data-change="toggle-select-all" data-view="visibility" /></th>
                  <th>Match</th>
                  <th>Status</th>
                  <th>App Visibility</th>
                  <th>Rule / Override Source</th>
                  <th>Priority (Independent)</th>
                  <th class="num">Override</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((m) => {
                  const eff = computeEffectiveVisibility(m, state);
                  return `
                    <tr class="${selectedIds.has(m.id) ? "is-selected" : ""}">
                      <td><input type="checkbox" aria-label="Select match ${esc(m.id)}" ${selectedIds.has(m.id) ? "checked" : ""} data-change="toggle-select" data-view="visibility" data-id="${esc(m.id)}" /></td>
                      <td>
                        <div class="team-pair">
                          ${teamCrest(m.teamA)}
                          <div>
                            <div class="cell-primary">${esc(m.title)}</div>
                            <div class="cell-secondary mono">${esc(m.id)} · ${esc(m.seriesName)}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="status-txt ${statusClass(m.status)}">${esc(m.status)}</span></td>
                      <td>
                        <button type="button" class="switch" role="switch" aria-checked="${eff.visible ? "true" : "false"}" data-action="toggle-match-visibility" data-id="${esc(m.id)}" aria-label="Toggle visibility for ${esc(m.title)}">
                          <span class="switch-track"><span class="switch-thumb"></span></span>
                          <span class="switch-label">${eff.visible ? "VISIBLE IN APP" : "HIDDEN FROM APP"}</span>
                        </button>
                      </td>
                      <td>
                        <span class="cell-primary" style="font-size:12px;font-weight:500">${esc(eff.reason)}</span>
                      </td>
                      <td>
                        <span class="mono" style="font-size:12px;font-weight:600">${esc(m.priority)}</span>
                        <span class="cell-secondary" style="display:inline"> · ${esc(collectorLabel(m.collectorState))}</span>
                      </td>
                      <td class="num nowrap">
                        ${eff.source === "manual"
                          ? `<button type="button" class="btn btn-xs" data-action="reset-match-override" data-id="${esc(m.id)}">Use auto rule</button>`
                          : `<span class="cell-secondary">Following rules</span>`}
                      </td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty-state"><strong>No matching fixtures</strong><p>Adjust search or visibility filters.</p><button type="button" class="btn btn-sm" data-action="reset-filters" data-view="visibility">Reset filters</button></div>`}
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <div class="panel-title">Automatic Visibility Rules</div>
            <div class="panel-sub">Applied to matches without a manual per-match override. Manual toggles always win.</div>
          </div>
        </div>
        <div class="rule-list">
          <div class="rule-row">
            <div class="rule-info">
              <strong>Show all live matches</strong>
              <span>Automatically surface any Live match in the app unless manually hidden or in a hidden series.</span>
            </div>
            <button type="button" class="switch is-blue" role="switch" aria-checked="${rules.showAllLiveMatches ? "true" : "false"}" data-action="toggle-vis-rule" data-rule="showAllLiveMatches">
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="switch-label">${rules.showAllLiveMatches ? "On" : "Off"}</span>
            </button>
          </div>
          <div class="rule-row">
            <div class="rule-info">
              <strong>Show selected tournaments only</strong>
              <span>Restrict visible matches to the selected tournament categories below.</span>
            </div>
            <button type="button" class="switch is-blue" role="switch" aria-checked="${rules.selectedTournamentsOnly ? "true" : "false"}" data-action="toggle-vis-rule" data-rule="selectedTournamentsOnly">
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="switch-label">${rules.selectedTournamentsOnly ? "On" : "Off"}</span>
            </button>
          </div>
          ${rules.selectedTournamentsOnly ? `
            <div class="rule-row" style="background:var(--surface-subtle)">
              <div class="toolbar-group">
                ${tournaments.map((t) => {
                  const active = rules.allowedTournaments.includes(t);
                  return `<button type="button" class="btn btn-sm ${active ? "btn-primary" : ""}" data-action="toggle-allowed-tournament" data-value="${esc(t)}">${esc(t)}</button>`;
                }).join("")}
              </div>
            </div>` : ""}
          <div class="rule-row">
            <div class="rule-info">
              <strong>Show only selected series</strong>
              <span>Display matches only from allowlisted series.</span>
            </div>
            <button type="button" class="switch is-blue" role="switch" aria-checked="${rules.selectedSeriesOnly ? "true" : "false"}" data-action="toggle-vis-rule" data-rule="selectedSeriesOnly">
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="switch-label">${rules.selectedSeriesOnly ? "On" : "Off"}</span>
            </button>
          </div>
          ${rules.selectedSeriesOnly ? `
            <div class="rule-row" style="background:var(--surface-subtle)">
              <div class="toolbar-group">
                ${state.series.map((s) => {
                  const active = rules.allowedSeriesIds.includes(s.id);
                  return `<button type="button" class="btn btn-sm ${active ? "btn-primary" : ""}" data-action="toggle-allowed-series" data-value="${esc(s.id)}">${esc(s.name)}</button>`;
                }).join("")}
              </div>
            </div>` : ""}
          <div class="rule-row">
            <div class="rule-info">
              <strong>Hide finished matches after N days</strong>
              <span>Automatically expire older completed results from the app list without deleting database records.</span>
            </div>
            <div class="inline-actions">
              <input type="number" min="0" max="60" class="input input-sm mono" style="width:76px" value="${esc(rules.hideFinishedAfterDays)}" data-change="vis-rule-days" aria-label="Days before hiding finished matches" />
              <span class="cell-secondary">days</span>
              <button type="button" class="switch is-blue" role="switch" aria-checked="${rules.hideFinishedEnabled ? "true" : "false"}" data-action="toggle-vis-rule" data-rule="hideFinishedEnabled">
                <span class="switch-track"><span class="switch-thumb"></span></span>
                <span class="switch-label">${rules.hideFinishedEnabled ? "On" : "Off"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /* ==================== 4. ALL MATCHES ==================== */
  function renderMatches(state, ctx) {
    const ui = ctx.ui.matches;
    const filtered = filterAndSortMatches(state.matches, ui, state);
    return `
      <div class="page-intro">
        <div>
          <h1>All Matches</h1>
          <p>Complete sample fixture directory with visibility, priority, collection health, and quick inspection.</p>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-box">
              ${SEARCH_ICON}
              <input type="search" class="input input-sm" placeholder="Search match ID, teams, series, venue..." value="${esc(ui.search)}" data-input="filter" data-view="matches" data-field="search" />
            </div>
            <div class="segmented">
              ${["All", "Live", "Upcoming", "Finished"].map((s) => `<button type="button" class="seg-btn ${ui.statusFilter === s ? "is-active" : ""}" data-action="set-filter" data-view="matches" data-field="statusFilter" data-value="${s}">${s}</button>`).join("")}
            </div>
          </div>
          <span class="cell-secondary mono">${filtered.length} of ${state.matches.length} matches</span>
        </div>
        ${filtered.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Match ID</th>
                  <th>Teams &amp; Venue</th>
                  <th>Series</th>
                  <th>Status</th>
                  <th>Visibility</th>
                  <th>Priority</th>
                  <th>Collection</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((m) => {
                  const eff = computeEffectiveVisibility(m, state);
                  return `
                    <tr>
                      <td class="mono">${esc(m.id)}</td>
                      <td>
                        <div class="team-pair">
                          ${teamCrest(m.teamA)}
                          ${teamCrest(m.teamB)}
                          <div>
                            <div class="cell-primary">${esc(m.title)}</div>
                            <div class="cell-secondary">${esc(m.venue)}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style="font-size:12.5px;font-weight:500">${esc(m.seriesName)}</div>
                        <div class="cell-secondary">${esc(m.tournament)} · ${esc(m.format)}</div>
                      </td>
                      <td>
                        <span class="status-txt ${statusClass(m.status)}">${esc(m.status)}</span>
                        <div class="cell-secondary mono" style="font-size:11.5px">${esc(m.currentScore)}</div>
                      </td>
                      <td><span class="status-txt ${eff.visible ? "status-ok" : "status-danger"}">${eff.visible ? "Visible" : "Hidden"}</span></td>
                      <td class="mono" style="font-size:12px;font-weight:600">${esc(m.priority)}</td>
                      <td><span class="status-txt ${collectorClass(m.collectorState)}">${esc(collectorLabel(m.collectorState))}</span></td>
                      <td class="num nowrap">
                        <button type="button" class="btn btn-xs" data-action="match-detail" data-id="${esc(m.id)}">Details</button>
                        <button type="button" class="btn btn-xs" data-action="match-refresh" data-id="${esc(m.id)}">Refresh</button>
                      </td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty-state"><strong>No matches found</strong><p>Try another search term or status filter.</p></div>`}
      </div>
    `;
  }

  /* ==================== 5. LIVE SCOREBOARD ==================== */
  function renderScoreboard(state, ctx) {
    const liveMatches = state.matches.filter((m) => m.status === "Live");
    const activeId = ctx.ui.scoreboardMatchId && liveMatches.some((m) => m.id === ctx.ui.scoreboardMatchId)
      ? ctx.ui.scoreboardMatchId
      : liveMatches[0]?.id;
    const match = liveMatches.find((m) => m.id === activeId);

    if (!match) {
      return `<div class="page-intro"><div><h1>Live Scoreboard Monitor</h1></div></div><div class="panel empty-state"><strong>No live matches</strong><p>Sample catalog currently has no active live fixtures.</p></div>`;
    }

    const sb = match.scoreboard || { innings: "—", runs: 0, wickets: 0, overs: "0.0", crr: "—", rrr: "—", target: "—", recentOvers: [], batters: [], bowler: null, commentary: [] };
    const eff = computeEffectiveVisibility(match, state);

    return `
      <div class="page-intro">
        <div>
          <h1>Live Scoreboard Monitor</h1>
          <p>Inspect live innings telemetry, commentary health, toss status, and feed anomalies before they reach the Android app.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="match-refresh" data-id="${esc(match.id)}">Refresh Match</button>
        </div>
      </div>

      <div class="sb-selector" role="tablist" aria-label="Live matches">
        ${liveMatches.map((m) => `
          <button type="button" class="sb-tab ${m.id === match.id ? "is-active" : ""}" data-action="select-sb-match" data-id="${esc(m.id)}">
            <strong>${esc(m.teamA.short)} vs ${esc(m.teamB.short)}</strong>
            <span class="mono">${esc(m.currentScore)}</span>
            <span>${m.stale ? "Stale feed" : m.statusAnomaly ? "Status anomaly" : "Nominal"} · ${esc(formatRelativeTime(m.lastUpdateAt))}</span>
          </button>`).join("")}
      </div>

      ${match.stale ? `<div class="banner banner-danger"><span><strong>Stale score alert:</strong> Last successful update for match ${esc(match.id)} was ${esc(formatRelativeTime(match.lastUpdateAt))}.</span><button type="button" class="btn btn-sm" data-action="match-refresh" data-id="${esc(match.id)}">Force refresh</button></div>` : ""}
      ${match.commentaryMissing ? `<div class="banner banner-warn"><span><strong>Missing commentary:</strong> Commentary payload returned empty for match ${esc(match.id)}.</span></div>` : ""}
      ${match.statusAnomaly ? `<div class="banner banner-warn"><span><strong>Status anomaly:</strong> Match is labelled Live with 0.0 overs recorded (pre-first-ball state).</span></div>` : ""}

      <div class="sb-hero">
        <div>
          <div style="font-size:12px;color:#93c5fd;margin-bottom:4px">${esc(match.seriesName)} · Match ${esc(match.id)} · ${eff.visible ? "Visible in App" : "Hidden from App"}</div>
          <div class="sb-score-main">${esc(sb.innings)}: ${esc(sb.runs)}/${esc(sb.wickets)} <span style="font-size:18px;color:#cbd5e1">(${esc(sb.overs)} ov)</span></div>
          <div class="sb-meta">${esc(match.statusText)} · Toss: ${esc(match.toss)}</div>
          ${match.result ? `<div class="sb-meta" style="color:#86efac;font-weight:600">Result: ${esc(match.result)}</div>` : ""}
        </div>
        <div class="sb-rates">
          <div class="sb-rate-item"><span>CRR</span><strong>${esc(sb.crr)}</strong></div>
          <div class="sb-rate-item"><span>RRR</span><strong>${esc(sb.rrr)}</strong></div>
          <div class="sb-rate-item"><span>Target</span><strong>${esc(sb.target)}</strong></div>
          <div class="sb-rate-item"><span>Updated</span><strong>${esc(formatRelativeTime(match.lastUpdateAt))}</strong></div>
        </div>
      </div>

      <div class="grid-sidebar-split">
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="panel">
            <div class="panel-header"><div class="panel-title">Current Batters</div><span class="cell-secondary">Sample feed</span></div>
            ${sb.batters.length ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead>
                  <tbody>
                    ${sb.batters.map((b) => `<tr><td class="cell-primary">${esc(b.name)}${b.striker ? " *" : ""}</td><td class="num mono">${esc(b.runs)}</td><td class="num mono">${esc(b.balls)}</td><td class="num mono">${esc(b.fours)}</td><td class="num mono">${esc(b.sixes)}</td><td class="num mono">${esc(b.sr)}</td></tr>`).join("")}
                  </tbody>
                </table>
              </div>` : `<div class="empty-state"><p>No active batters reported yet.</p></div>`}
          </div>

          <div class="panel">
            <div class="panel-header"><div class="panel-title">Current Bowler</div><span class="cell-secondary">Single active bowler</span></div>
            ${sb.bowler ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">M</th><th class="num">R</th><th class="num">W</th><th class="num">ECON</th></tr></thead>
                  <tbody>
                    <tr><td class="cell-primary">${esc(sb.bowler.name)}</td><td class="num mono">${esc(sb.bowler.overs)}</td><td class="num mono">${esc(sb.bowler.maidens)}</td><td class="num mono">${esc(sb.bowler.runs)}</td><td class="num mono">${esc(sb.bowler.wickets)}</td><td class="num mono">${esc(sb.bowler.econ)}</td></tr>
                  </tbody>
                </table>
              </div>` : `<div class="empty-state"><p>No active bowler assigned yet.</p></div>`}
          </div>

          <div class="panel panel-pad">
            <div class="panel-title" style="margin-bottom:10px">Recent Overs</div>
            ${sb.recentOvers.length ? `
              <div class="over-balls">
                ${sb.recentOvers.map((ball) => {
                  const b = String(ball).toUpperCase();
                  const cls = b === "4" ? "is-four" : b === "6" ? "is-six" : b === "W" ? "is-wicket" : (b === "WD" || b === "NB" || b === "B" || b === "LB") ? "is-extra" : "";
                  return `<span class="ball-chip ${cls}">${esc(b)}</span>`;
                }).join("")}
              </div>` : `<span class="cell-secondary">No deliveries recorded yet.</span>`}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><div class="panel-title">Recent Commentary</div><span class="cell-secondary">Sample feed</span></div>
          ${sb.commentary.length ? `
            <div class="comm-list">
              ${sb.commentary.map((c) => `<div class="comm-item"><span class="comm-ov">${esc(c.ov)}</span><span>${esc(c.text)}</span></div>`).join("")}
            </div>` : `<div class="empty-state"><strong>Commentary unavailable</strong><p>Upstream commentary feed is empty for this fixture.</p></div>`}
        </div>
      </div>
    `;
  }

  /* ==================== 6. SERIES & TOURNAMENTS ==================== */
  function renderSeries(state) {
    return `
      <div class="page-intro">
        <div>
          <h1>Series &amp; Tournaments</h1>
          <p>Manage tournament schedules, points tables, and series-level visibility across the app.</p>
        </div>
      </div>

      <div class="series-grid">
        ${state.series.map((s) => `
          <div class="panel">
            <div class="panel-header">
              <div>
                <div class="panel-title">${esc(s.name)}</div>
                <div class="panel-sub">${esc(s.tournament)} · ${esc(s.format)} · ${esc(s.season)}</div>
              </div>
              <button type="button" class="switch" role="switch" aria-checked="${s.visibleInApp ? "true" : "false"}" data-action="bulk-series-visibility" data-series-id="${esc(s.id)}" data-visible="${s.visibleInApp ? "false" : "true"}">
                <span class="switch-track"><span class="switch-thumb"></span></span>
                <span class="switch-label">${s.visibleInApp ? "Visible" : "Hidden"}</span>
              </button>
            </div>
            <div class="panel-pad">
              <div class="cell-secondary" style="margin-bottom:10px">${esc(s.scheduleNote)}</div>
              <div class="cell-meta-line" style="margin-bottom:12px">
                <span class="mono">${esc(s.startDate)} → ${esc(s.endDate)}</span>
                <span>·</span>
                <span>${s.matchesCount} matches (${s.liveCount} live)</span>
              </div>
              <div class="inline-actions">
                <button type="button" class="btn btn-sm" data-action="series-points" data-id="${esc(s.id)}">View Points Table</button>
                <button type="button" class="btn btn-sm" data-action="filter-series-matches" data-id="${esc(s.id)}">Manage Matches</button>
              </div>
            </div>
          </div>`).join("")}
      </div>
    `;
  }

  /* ==================== 7. TEAMS & PLAYERS ==================== */
  function renderTeamsPlayers(state, ctx) {
    const tab = ctx.ui.directoryTab || "teams";
    const q = String(ctx.ui.directorySearch || "").trim().toLowerCase();
    const teams = state.teams.filter((t) => !q || `${t.name} ${t.shortName} ${t.id} ${t.category}`.toLowerCase().includes(q));
    const players = state.players.filter((p) => !q || `${p.name} ${p.team} ${p.role} ${p.id}`.toLowerCase().includes(q));

    return `
      <div class="page-intro">
        <div>
          <h1>Teams &amp; Players</h1>
          <p>Sample reference records. Missing logos and player photos are never fabricated — placeholders indicate images awaiting API sync.</p>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="segmented">
              <button type="button" class="seg-btn ${tab === "teams" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="teams">Teams (${state.teams.length})</button>
              <button type="button" class="seg-btn ${tab === "players" ? "is-active" : ""}" data-action="set-dir-tab" data-tab="players">Players (${state.players.length})</button>
            </div>
            <div class="search-box">
              ${SEARCH_ICON}
              <input type="search" class="input input-sm" placeholder="Search name, team, ID, role..." value="${esc(ctx.ui.directorySearch || "")}" data-input="dir-search" />
            </div>
          </div>
          <span class="cell-secondary">Missing media explicitly marked</span>
        </div>

        ${tab === "teams" ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Team</th><th>Short Name</th><th>Category</th><th>Team ID</th><th>Logo Status</th></tr></thead>
              <tbody>
                ${teams.map((t) => `
                  <tr>
                    <td><div class="team-pair">${teamCrest({ short: t.shortName, color: t.color })}<div><div class="cell-primary">${esc(t.name)}</div><div class="cell-secondary">${esc(t.country)}</div></div></div></td>
                    <td class="mono" style="font-weight:600">${esc(t.shortName)}</td>
                    <td>${esc(t.category)}</td>
                    <td class="mono">${esc(t.id)}</td>
                    <td class="cell-secondary">${t.logoUrl ? "Provided" : "Monogram fallback · API logo unavailable"}</td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>` : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Player</th><th>Role</th><th>Team</th><th>Player ID</th><th>Image Status</th></tr></thead>
              <tbody>
                ${players.map((p) => {
                  const initials = p.name.split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase();
                  return `
                    <tr>
                      <td><div class="team-pair"><span class="player-avatar" aria-hidden="true">${esc(initials)}</span><div class="cell-primary">${esc(p.name)}</div></div></td>
                      <td>${esc(p.role)}</td>
                      <td>${esc(p.team)}</td>
                      <td class="mono">${esc(p.id)}</td>
                      <td class="cell-secondary">${esc(p.status)}</td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>`}
      </div>
    `;
  }

  /* ==================== 8. API MANAGEMENT ==================== */
  function renderApiManagement(state) {
    return `
      <div class="page-intro">
        <div>
          <h1>API Management</h1>
          <p>Inspect existing API endpoints, sample latency/error metrics, and configure retry, timeout, and cache TTL settings for future Worker sync.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="api-health-check">Run Prototype Health Check</button>
        </div>
      </div>

      <div class="banner banner-warn">
        <span><strong>Prototype config:</strong> Endpoint health, response times, and request logs are sample data. Changes update the prototype state only.</span>
      </div>

      <div class="panel">
        <div class="panel-header"><div class="panel-title">Existing Endpoints</div><span class="cell-secondary">Read-only paths · Editable policy thresholds</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Endpoint</th><th>Health</th><th class="num">Avg Time</th><th class="num">Success</th><th class="num">24h Req</th><th>Timeout (ms)</th><th>Retries</th><th>Cache TTL (s)</th></tr></thead>
            <tbody>
              ${state.apiEndpoints.map((ep) => `
                <tr>
                  <td>
                    <div class="mono" style="font-weight:600">${esc(ep.method)} ${esc(ep.path)}</div>
                    <div class="cell-secondary">Checked ${esc(formatRelativeTime(ep.lastCheckedAt))}</div>
                  </td>
                  <td><span class="status-txt ${ep.health === "Healthy" ? "status-ok" : "status-warn"}">${esc(ep.health)}</span></td>
                  <td class="num mono">${esc(ep.avgMs)}ms</td>
                  <td class="num mono">${esc(ep.successRate.toFixed(2))}%</td>
                  <td class="num mono">${esc(ep.requests24h.toLocaleString())}</td>
                  <td><input type="number" min="1000" max="60000" step="500" class="input input-sm mono" style="width:92px" value="${esc(ep.timeoutMs)}" data-change="api-ep-field" data-id="${esc(ep.id)}" data-field="timeoutMs" /></td>
                  <td><input type="number" min="0" max="5" class="input input-sm mono" style="width:62px" value="${esc(ep.retries)}" data-change="api-ep-field" data-id="${esc(ep.id)}" data-field="retries" /></td>
                  <td><input type="number" min="0" max="3600" class="input input-sm mono" style="width:72px" value="${esc(ep.cacheTtlSec)}" data-change="api-ep-field" data-id="${esc(ep.id)}" data-field="cacheTtlSec" /></td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><div class="panel-title">Recent Error Logs (Sample)</div><span class="cell-secondary">${state.apiErrorLogs.length} entries</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Status</th><th>Endpoint</th><th>Match ID</th><th>Message</th></tr></thead>
            <tbody>
              ${state.apiErrorLogs.map((e) => `
                <tr>
                  <td class="mono" style="font-size:12px">${esc(formatClock(e.at))}</td>
                  <td><span class="status-txt mono ${e.status >= 500 ? "status-danger" : "status-warn"}">HTTP ${esc(e.status)}</span></td>
                  <td class="mono" style="font-size:12px">${esc(e.endpoint)}</td>
                  <td class="mono">${esc(e.matchId)}</td>
                  <td style="font-size:12.5px;color:var(--text-secondary)">${esc(e.message)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ==================== 9. CLOUDFLARE MONITOR ==================== */
  function renderCloudflare(state) {
    const cf = state.cloudflare;
    const dailyPct = (cf.workerRequestsToday / cf.workerDailyLimit) * 100;
    const monthlyPct = (cf.workerRequestsMonth / cf.workerMonthlyLimit) * 100;
    const d1Pct = (cf.d1SizeMb / cf.d1LimitMb) * 100;

    return `
      <div class="page-intro">
        <div>
          <h1>Cloudflare Infrastructure Monitor</h1>
          <p>Worker traffic, D1 database usage, cache hit ratio, and cron execution history. Prototype mode clearly separates sample vs. unavailable production telemetry.</p>
        </div>
      </div>

      <div class="banner banner-warn">
        <span><strong>Data source disclosure:</strong> Real Cloudflare Analytics API and D1 binding metrics are <strong>unavailable in frontend prototype mode</strong>. Zero Cloudflare credentials are stored or exposed in browser code.</span>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi"><span class="kpi-label">Worker health (Sample)</span><span class="kpi-value is-sm is-ok">Healthy</span><span class="kpi-meta">Real status: Unavailable</span></div>
        <div class="kpi"><span class="kpi-label">Cache hit rate (Sample)</span><span class="kpi-value is-accent">${cf.cacheHitRate}%</span><span class="kpi-meta">Miss rate: ${cf.cacheMissRate}%</span></div>
        <div class="kpi"><span class="kpi-label">Error rate (Sample)</span><span class="kpi-value is-ok">${cf.errorRate}%</span><span class="kpi-meta">Target &lt; 1.0%</span></div>
        <div class="kpi"><span class="kpi-label">D1 size (Sample)</span><span class="kpi-value">${cf.d1SizeMb} MB</span><span class="kpi-meta">Limit: ${cf.d1LimitMb} MB</span></div>
      </div>

      <div class="grid-2">
        <div class="panel panel-pad">
          <div class="panel-title" style="margin-bottom:8px">Quota &amp; Warning Thresholds (Sample)</div>
          ${renderMeter("Worker requests (Daily)", `${formatCompact(cf.workerRequestsToday)} / ${formatCompact(cf.workerDailyLimit)} (${dailyPct.toFixed(1)}%)`, dailyPct, dailyPct >= cf.criticalThresholdPct ? "danger" : dailyPct >= cf.warningThresholdPct ? "warn" : "accent")}
          ${renderMeter("Worker requests (Monthly)", `${formatCompact(cf.workerRequestsMonth)} / ${formatCompact(cf.workerMonthlyLimit)} (${monthlyPct.toFixed(1)}%)`, monthlyPct, monthlyPct >= cf.criticalThresholdPct ? "danger" : monthlyPct >= cf.warningThresholdPct ? "warn" : "accent")}
          ${renderMeter("D1 database storage", `${cf.d1SizeMb} / ${cf.d1LimitMb} MB (${d1Pct.toFixed(1)}%)`, d1Pct, d1Pct >= cf.warningThresholdPct ? "warn" : "ok")}
          ${renderMeter("Edge cache hit ratio", `${cf.cacheHitRate}% hit · ${cf.cacheMissRate}% miss`, cf.cacheHitRate, "ok")}
        </div>

        <div class="panel">
          <div class="panel-header"><div class="panel-title">Metric Availability Matrix</div><span class="cell-secondary">Transparent source tracking</span></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Metric</th><th>Current Mode</th><th>Future Backend Source</th></tr></thead>
              <tbody>
                <tr><td>Worker requests &amp; errors</td><td class="status-txt status-warn">Sample data</td><td class="mono" style="font-size:11.5px">Cloudflare GraphQL API (server-side)</td></tr>
                <tr><td>D1 rows read / written / size</td><td class="status-txt status-warn">Sample data</td><td class="mono" style="font-size:11.5px">D1 Analytics API via Worker</td></tr>
                <tr><td>Cron execution logs</td><td class="status-txt status-warn">Sample data</td><td class="mono" style="font-size:11.5px">D1 cron_runs table</td></tr>
                <tr><td>Live production billing</td><td class="status-txt status-muted">Unavailable</td><td class="mono" style="font-size:11.5px">Requires server-side billing API</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><div class="panel-title">Cron Execution History (Sample)</div></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Task</th><th>Schedule</th><th>Status</th><th class="num">Duration</th></tr></thead>
            <tbody>
              ${cf.cronHistory.map((c) => `
                <tr>
                  <td class="mono" style="font-size:12px">${esc(formatClock(c.at))}</td>
                  <td class="mono" style="font-weight:600">${esc(c.task)}</td>
                  <td class="mono" style="font-size:12px;color:var(--text-secondary)">${esc(c.schedule)}</td>
                  <td><span class="status-txt ${c.status === "Success" ? "status-ok" : "status-warn"}">${esc(c.status)}</span></td>
                  <td class="num mono">${esc(c.durationMs)}ms</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ==================== 10. DATA COLLECTOR ==================== */
  function renderCollector(state) {
    const col = state.collector;
    const activeMatches = state.matches.filter((m) => m.collectorState === "active").length;
    const failedMatches = state.matches.filter((m) => m.collectorState === "error").length;

    return `
      <div class="page-intro">
        <div>
          <h1>Data Collector Management</h1>
          <p>Monitor polling cycles, active and failing matches, and control collector execution with confirmation safeguards.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="collector-manual-refresh">Manual Refresh</button>
          ${col.status === "running"
            ? `<button type="button" class="btn btn-sm" data-action="collector-control" data-next="paused">Pause Collector</button>`
            : `<button type="button" class="btn btn-primary btn-sm" data-action="collector-control" data-next="running">Resume Collector</button>`}
          ${col.status !== "stopped"
            ? `<button type="button" class="btn btn-danger btn-sm" data-action="collector-control" data-next="stopped">Stop Collector</button>`
            : ""}
        </div>
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi"><span class="kpi-label">Collector state</span><span class="kpi-value is-sm ${col.status === "running" ? "is-ok" : col.status === "paused" ? "is-warn" : "is-danger"}">${esc(col.status.toUpperCase())}</span><span class="kpi-meta">Prototype simulation</span></div>
        <div class="kpi"><span class="kpi-label">Active matches</span><span class="kpi-value is-ok">${activeMatches}</span><span class="kpi-meta">Currently polled</span></div>
        <div class="kpi"><span class="kpi-label">Failed matches</span><span class="kpi-value ${failedMatches ? "is-danger" : ""}">${failedMatches}</span><span class="kpi-meta">${col.failedRunsToday} failed runs today</span></div>
        <div class="kpi"><span class="kpi-label">Base frequency</span><span class="kpi-value">${col.baseFrequencySec}s</span><span class="kpi-meta">Queue depth: ${col.queueDepth}</span></div>
      </div>

      <div class="panel panel-pad">
        <div class="kv-grid">
          <div class="kv-item"><div class="kv-label">Last run</div><div class="kv-value mono">${esc(formatClock(col.lastRunAt))} (${esc(formatRelativeTime(col.lastRunAt))})</div></div>
          <div class="kv-item"><div class="kv-label">Last successful run</div><div class="kv-value mono">${esc(formatClock(col.lastSuccessAt))} (${esc(formatRelativeTime(col.lastSuccessAt))})</div></div>
          <div class="kv-item"><div class="kv-label">Last error time</div><div class="kv-value mono">${esc(formatClock(col.lastErrorAt))}</div></div>
          <div class="kv-item"><div class="kv-label">Total runs today (sample)</div><div class="kv-value mono">${esc(col.totalRunsToday.toLocaleString())}</div></div>
        </div>
        <div class="mt-md banner banner-warn">
          <span><strong>Last error:</strong> ${esc(col.lastErrorMessage)}</span>
        </div>
        <div class="mt-md" style="max-width:280px">
          <div class="field">
            <label for="collectorFreq">Base collection frequency (seconds)</label>
            <input id="collectorFreq" type="number" min="5" max="300" class="input input-sm mono" value="${esc(col.baseFrequencySec)}" data-change="collector-freq" />
            <span class="field-hint">Changing frequency prompts confirmation.</span>
          </div>
        </div>
      </div>
    `;
  }

  /* ==================== 11. NOTIFICATIONS & ALERTS ==================== */
  function renderAlerts(state, ctx) {
    const filter = ctx.ui.alertFilter || "All";
    const list = state.alerts.filter((a) => {
      if (filter === "Unread") return !a.read;
      if (filter === "Critical") return a.severity === "Critical";
      return true;
    });
    const unreadCount = state.alerts.filter((a) => !a.read).length;

    return `
      <div class="page-intro">
        <div>
          <h1>Notifications &amp; Alerts</h1>
          <p>Central feed for API failures, Worker/D1 issues, stale scores, cloud usage warnings, collector failures, and match anomalies.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="alerts-mark-all-read" ${unreadCount === 0 ? "disabled" : ""}>Mark all read (${unreadCount})</button>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="segmented">
            ${["All", "Unread", "Critical"].map((f) => `<button type="button" class="seg-btn ${filter === f ? "is-active" : ""}" data-action="set-alert-filter" data-value="${f}">${f}</button>`).join("")}
          </div>
          <span class="cell-secondary">${list.length} alert${list.length === 1 ? "" : "s"}</span>
        </div>
        ${list.length ? list.map((a) => `
          <div class="alert-item ${a.read ? "" : "is-unread"}">
            <div class="alert-body">
              <div class="alert-title">${esc(a.title)}</div>
              <div class="alert-desc">${esc(a.desc)}</div>
              <div class="alert-meta">
                <span class="status-txt ${a.severity === "Critical" ? "status-danger" : a.severity === "Warning" ? "status-warn" : "status-accent"}">${esc(a.severity)}</span>
                <span>·</span><span>${esc(a.category)}</span>
                <span>·</span><span>${esc(a.source)}</span>
                <span>·</span><span>${esc(formatClock(a.at))}</span>
                ${a.read ? `<span>· Read</span>` : `<span>· Unread</span>`}
              </div>
            </div>
            <div class="inline-actions">
              ${a.read ? "" : `<button type="button" class="btn btn-xs" data-action="alert-read" data-id="${esc(a.id)}">Mark read</button>`}
            </div>
          </div>`).join("") : `<div class="empty-state"><strong>No alerts in this view</strong><p>Switch filter tabs to see all sample notifications.</p></div>`}
      </div>
    `;
  }

  /* ==================== 12. ADMIN USERS & PERMISSIONS ==================== */
  function renderUsers(state) {
    const isSuper = state.session?.role === "Super Admin";
    return `
      <div class="page-intro">
        <div>
          <h1>Admin Users &amp; Permissions</h1>
          <p>Role-based access control prototype for Super Admin and Admin accounts, active sessions, and password management.</p>
        </div>
      </div>

      <div class="banner banner-info">
        <span><strong>Security notice:</strong> In production, authentication, password hashing, session cookies, and RBAC checks <strong>must</strong> be enforced server-side. No Cloudflare or database credentials are exposed here.</span>
      </div>

      <div class="panel">
        <div class="panel-header"><div class="panel-title">Admin Accounts</div><span class="cell-secondary">Current role: <b>${esc(state.session?.role || "Admin")}</b></span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>User</th><th>Role</th><th>Status</th><th>MFA</th><th>Last Sign-In</th></tr></thead>
            <tbody>
              ${state.adminUsers.map((u) => `
                <tr>
                  <td><div class="cell-primary">${esc(u.name)}</div><div class="cell-secondary mono">${esc(u.email)}</div></td>
                  <td><span class="status-txt ${u.role === "Super Admin" ? "status-accent" : "status-muted"}">${esc(u.role)}</span></td>
                  <td class="status-txt status-ok">${esc(u.status)}</td>
                  <td>${u.mfaEnabled ? "Enabled" : "Not configured"}</td>
                  <td class="mono" style="font-size:12px">${esc(formatClock(u.lastLoginAt))}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <div class="panel-title">Permissions Matrix</div>
            <div class="panel-sub">${isSuper ? "Super Admin can adjust Admin permissions in this prototype." : "Sign in as Super Admin to edit permissions."}</div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Permission</th><th>Super Admin</th><th>Admin</th></tr></thead>
            <tbody>
              ${state.permissionsMatrix.map((p) => `
                <tr>
                  <td class="cell-primary">${esc(p.label)}</td>
                  <td class="status-txt status-ok">Allowed</td>
                  <td>
                    <button type="button" class="switch is-blue" role="switch" aria-checked="${p.admin ? "true" : "false"}" ${isSuper ? "" : "disabled"} data-action="toggle-permission" data-key="${esc(p.key)}">
                      <span class="switch-track"><span class="switch-thumb"></span></span>
                      <span class="switch-label">${p.admin ? "Allowed" : "Restricted"}</span>
                    </button>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><div class="panel-title">Active Sessions</div></div>
          <div class="rule-list">
            ${state.sessions.map((s) => `
              <div class="rule-row">
                <div class="rule-info">
                  <strong>${esc(s.user)} · ${esc(s.role)}</strong>
                  <span>${esc(s.device)} · Started ${esc(formatRelativeTime(s.startedAt))}</span>
                </div>
                ${s.current
                  ? `<span class="status-txt status-ok">Current session</span>`
                  : `<button type="button" class="btn btn-xs btn-danger" data-action="revoke-session" data-id="${esc(s.id)}" ${isSuper ? "" : "disabled"}>Revoke</button>`}
              </div>`).join("")}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><div class="panel-title">Change Password (Prototype UI)</div></div>
          <form class="panel-pad" data-submit="change-password" style="display:flex;flex-direction:column;gap:12px">
            <div class="field"><label for="pwCurrent">Current password</label><input id="pwCurrent" name="current" type="password" class="input input-sm" autocomplete="current-password" required /></div>
            <div class="field"><label for="pwNew">New password (min 10 characters)</label><input id="pwNew" name="next" type="password" class="input input-sm" autocomplete="new-password" minlength="10" required /></div>
            <div class="field"><label for="pwConfirm">Confirm new password</label><input id="pwConfirm" name="confirm" type="password" class="input input-sm" autocomplete="new-password" minlength="10" required /></div>
            <div><button type="submit" class="btn btn-primary btn-sm">Validate &amp; Log Change</button></div>
            <span class="field-hint">No password is stored or transmitted in this frontend prototype.</span>
          </form>
        </div>
      </div>
    `;
  }

  /* ==================== 13. AUDIT LOGS ==================== */
  function renderAudit(state, ctx) {
    const q = String(ctx.ui.auditSearch || "").trim().toLowerCase();
    const logs = state.auditLogs.filter((l) => !q || `${l.actor} ${l.action} ${l.target} ${l.detail} ${l.role}`.toLowerCase().includes(q));
    return `
      <div class="page-intro">
        <div>
          <h1>Audit Logs</h1>
          <p>Chronological record of every priority change, visibility override, collector action, permission update, and settings modification in this session.</p>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="search-box">
            ${SEARCH_ICON}
            <input type="search" class="input input-sm" placeholder="Filter by actor, action, match, detail..." value="${esc(ctx.ui.auditSearch || "")}" data-input="audit-search" />
          </div>
          <span class="cell-secondary mono">${logs.length} record${logs.length === 1 ? "" : "s"}</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              ${logs.map((l) => `
                <tr>
                  <td class="mono" style="font-size:12px;white-space:nowrap">${esc(formatClock(l.at))}</td>
                  <td><div class="cell-primary">${esc(l.actor)}</div><div class="cell-secondary">${esc(l.role)}</div></td>
                  <td class="mono" style="font-size:12px;color:var(--accent)">${esc(l.action)}</td>
                  <td style="font-size:12.5px;font-weight:500">${esc(l.target)}</td>
                  <td style="font-size:12.5px;color:var(--text-secondary)">${esc(l.detail)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ==================== 14. APP SETTINGS ==================== */
  function renderSettings(state) {
    const s = state.settings;
    const isSuper = state.session?.role === "Super Admin";
    return `
      <div class="page-intro">
        <div>
          <h1>App Settings</h1>
          <p>Global configuration defaults for priority limits, polling, cache TTL, automatic visibility, maintenance mode, and Android app versioning.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-sm" data-action="reset-prototype">Reset Prototype Data</button>
        </div>
      </div>

      <form class="panel" data-submit="save-settings">
        <div class="panel-header"><div class="panel-title">Priority &amp; Collection Defaults</div></div>
        <div class="panel-pad form-grid-3">
          <div class="field">
            <label for="setMaxHigh">Max High Priority matches</label>
            <input id="setMaxHigh" name="maxHighPrioritySlots" type="number" min="1" max="20" class="input mono" value="${esc(s.maxHighPrioritySlots)}" />
          </div>
          <div class="field">
            <label for="setDefPrio">Default priority for new matches</label>
            <select id="setDefPrio" name="defaultPriority" class="select">
              ${["HIGH", "NORMAL", "LOW", "PAUSED"].map((p) => `<option value="${p}" ${s.defaultPriority === p ? "selected" : ""}>${p}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="setHideDays">Hide finished after (days)</label>
            <input id="setHideDays" name="hideFinishedAfterDays" type="number" min="0" max="60" class="input mono" value="${esc(s.visibilityRules.hideFinishedAfterDays)}" />
          </div>
          <div class="field">
            <label for="setFreqHigh">HIGH frequency (sec)</label>
            <input id="setFreqHigh" name="freqHigh" type="number" min="2" max="120" class="input mono" value="${esc(s.frequencies.HIGH)}" />
          </div>
          <div class="field">
            <label for="setFreqNorm">NORMAL frequency (sec)</label>
            <input id="setFreqNorm" name="freqNormal" type="number" min="5" max="300" class="input mono" value="${esc(s.frequencies.NORMAL)}" />
          </div>
          <div class="field">
            <label for="setFreqLow">LOW frequency (sec)</label>
            <input id="setFreqLow" name="freqLow" type="number" min="15" max="600" class="input mono" value="${esc(s.frequencies.LOW)}" />
          </div>
        </div>

        <div class="panel-header" style="border-top:1px solid var(--border)"><div class="panel-title">Cache &amp; App Version</div></div>
        <div class="panel-pad form-grid-3">
          <div class="field">
            <label for="setCacheLive">/live-matches TTL (sec)</label>
            <input id="setCacheLive" name="liveMatchesTtlSec" type="number" min="1" max="120" class="input mono" value="${esc(s.cache.liveMatchesTtlSec)}" />
          </div>
          <div class="field">
            <label for="setCacheScore">/score TTL (sec)</label>
            <input id="setCacheScore" name="matchScoreTtlSec" type="number" min="1" max="120" class="input mono" value="${esc(s.cache.matchScoreTtlSec)}" />
          </div>
          <div class="field">
            <label for="setCacheStale">Stale-if-error TTL (sec)</label>
            <input id="setCacheStale" name="staleIfErrorSec" type="number" min="10" max="3600" class="input mono" value="${esc(s.cache.staleIfErrorSec)}" />
          </div>
          <div class="field">
            <label for="setAppVer">Current Android app version</label>
            <input id="setAppVer" name="appVersion" type="text" class="input mono" value="${esc(s.appVersion)}" />
          </div>
          <div class="field">
            <label for="setMinVer">Minimum supported version</label>
            <input id="setMinVer" name="minSupportedVersion" type="text" class="input mono" value="${esc(s.minSupportedVersion)}" />
          </div>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary btn-sm">Save Prototype Settings</button>
        </div>
      </form>

      <div class="panel">
        <div class="panel-header"><div class="panel-title">Maintenance Mode &amp; Feature Flags</div></div>
        <div class="rule-list">
          <div class="rule-row">
            <div class="rule-info">
              <strong>Maintenance mode</strong>
              <span>Displays a maintenance notice in the Android app when enabled. Requires Super Admin confirmation.</span>
            </div>
            <button type="button" class="switch" role="switch" aria-checked="${s.maintenanceMode ? "true" : "false"}" ${isSuper ? "" : "disabled"} data-action="toggle-maintenance">
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span class="switch-label">${s.maintenanceMode ? "Enabled" : "Off"}</span>
            </button>
          </div>
          ${[
            ["defaultMatchVisibility", "Default visibility for new matches", s.visibilityRules.defaultMatchVisibility, "vis-rule"],
            ["animatedPitchView", "Animated live pitch screen", s.features.animatedPitchView, "feature"],
            ["ballByBallCommentary", "Ball-by-ball commentary tab", s.features.ballByBallCommentary, "feature"],
            ["pushNotifications", "Match push notifications", s.features.pushNotifications, "feature"],
            ["playerProfiles", "Player profile pages", s.features.playerProfiles, "feature"],
            ["seriesPointsTable", "Series points table", s.features.seriesPointsTable, "feature"]
          ].map(([key, label, on, kind]) => `
            <div class="rule-row">
              <div class="rule-info"><strong>${esc(label)}</strong></div>
              <button type="button" class="switch is-blue" role="switch" aria-checked="${on ? "true" : "false"}" data-action="${kind === "vis-rule" ? "toggle-vis-rule" : "toggle-feature"}" data-${kind === "vis-rule" ? "rule" : "feature"}="${esc(key)}">
                <span class="switch-track"><span class="switch-thumb"></span></span>
                <span class="switch-label">${on ? "On" : "Off"}</span>
              </button>
            </div>`).join("")}
        </div>
      </div>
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
