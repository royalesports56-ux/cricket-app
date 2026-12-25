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
      users: null,
      series: null,
      teams: null,
      players: null,
      collectorConfig: null,
      collectorStatus: null,
      apiManagement: null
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

  const MATCH_LIVE_CACHE_TTL_MS = 30_000;
  const MATCH_LIVE_CACHE_MAX_ENTRIES = 50;
  const matchLiveCache = new Map();
  let activeModalMatchId = null;
  let modalRequestSeq = 0;

  function clearData() {
    matchLiveCache.clear();
    closeMatchDetailModal();
    ctx.data = {
      summary: null,
      matches: null,
      metrics: null,
      alerts: null,
      auditLogs: null,
      settings: null,
      users: null,
      series: null,
      teams: null,
      players: null,
      collectorConfig: null,
      collectorStatus: null,
      apiManagement: null
    };
  }

  function isPlainObject(val) {
    return Boolean(val && typeof val === "object" && !Array.isArray(val));
  }

  function safeText(val, fallback = "—") {
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed ? trimmed : fallback;
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
    return fallback;
  }

  function safeNum(val, decimals = null) {
    if (val === null || val === undefined || val === "") return "—";
    if (typeof val === "boolean" || typeof val === "object") return "—";
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    if (decimals !== null) return num.toFixed(decimals);
    return String(num);
  }

  function optionalText(val) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed || null;
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
    return null;
  }

  function formatModalTs(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return safeText(val);
    return `${d.toISOString().replace("T", " ").slice(0, 19)} UTC`;
  }

  function getCachedMatchLive(matchId) {
    const key = String(matchId);
    const entry = matchLiveCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt >= MATCH_LIVE_CACHE_TTL_MS) {
      matchLiveCache.delete(key);
      return null;
    }
    return entry;
  }

  function setCachedMatchLive(matchId, entry) {
    const key = String(matchId);
    if (matchLiveCache.has(key)) matchLiveCache.delete(key);
    while (matchLiveCache.size >= MATCH_LIVE_CACHE_MAX_ENTRIES) {
      const oldestKey = matchLiveCache.keys().next().value;
      if (oldestKey === undefined) break;
      matchLiveCache.delete(oldestKey);
    }
    matchLiveCache.set(key, entry);
  }

  function hasLiveScoreData(cs) {
    if (!isPlainObject(cs)) return false;
    return (
      optionalText(cs.team) !== null ||
      safeNum(cs.runs) !== "—" ||
      safeNum(cs.wickets) !== "—" ||
      safeNum(cs.overs) !== "—"
    );
  }

  function formatScorePair(runs, wickets) {
    const r = safeNum(runs);
    const w = safeNum(wickets);
    if (r === "—" && w === "—") return "—";
    if (w === "—") return r;
    if (r === "—") return `—/${w}`;
    return `${r}/${w}`;
  }

  function findMatchRecord(matchId) {
    if (!Array.isArray(ctx.data.matches)) return null;
    return ctx.data.matches.find((m) => String(m.matchId) === String(matchId)) || null;
  }

  function closeMatchDetailModal() {
    activeModalMatchId = null;
    modalRequestSeq++;
    const root = document.getElementById("adminModalRoot");
    if (root) root.innerHTML = "";
    document.body.classList.remove("has-modal");
  }

  function renderMatchMetaSection(match, liveData) {
    const dataObj = isPlainObject(liveData) ? liveData : {};
    const statusText = optionalText(match?.status) || optionalText(dataObj.status) || "—";
    const stateText = optionalText(match?.state) || optionalText(dataObj.state) || "—";
    const startText = optionalText(match?.startTime) || optionalText(dataObj.start_time) || "—";
    const rows = [
      ["Status", statusText],
      ["State", stateText],
      ["Start Time", startText],
      ["Priority", match ? safeText(match.priority) : "—"],
      ["App Visibility", match ? safeText(match.visibilityMode) : "—"],
      ["Controls Updated By", match ? safeText(match.controlUpdatedBy, "Default") : "—"],
      ["D1 Updated", match?.updatedAt ? formatModalTs(match.updatedAt) : "—"]
    ];

    const optionalFields = [
      ["Series", optionalText(match?.series) || optionalText(dataObj.series)],
      ["Format", optionalText(match?.format) || optionalText(dataObj.format)],
      ["Venue", optionalText(match?.venue) || optionalText(dataObj.venue)],
      ["Toss", optionalText(match?.toss) || optionalText(dataObj.toss)]
    ];
    for (const [label, val] of optionalFields) {
      if (val) rows.push([label, val]);
    }

    return `
      <section class="modal-section">
        <div class="section-band-head">
          <span class="section-band-title">Match Metadata (D1)</span>
        </div>
        <div class="modal-meta-grid">
          ${rows.map(([label, value]) => `
            <div class="modal-meta-cell">
              <span class="metric-label">${esc(label)}</span>
              <span class="modal-meta-value">${esc(value)}</span>
            </div>
          `).join("")}
        </div>
      </section>
    `;
  }

  function renderLiveSections(data) {
    const currentScore = isPlainObject(data.current_score) ? data.current_score : null;
    const innings = Array.isArray(data.innings) ? data.innings.filter(isPlainObject) : [];
    const batting = Array.isArray(data.batting) ? data.batting.filter(isPlainObject) : [];
    const bowling = Array.isArray(data.bowling) ? data.bowling.filter(isPlainObject) : [];
    const topRunRate = data.run_rate ?? currentScore?.run_rate ?? null;

    const hasAnyContent =
      hasLiveScoreData(currentScore) ||
      innings.length > 0 ||
      batting.length > 0 ||
      bowling.length > 0;

    if (!hasAnyContent) {
      return `
        <section class="modal-section">
          <div class="modal-state">Live data has not been collected for this match yet.</div>
        </section>
      `;
    }

    const scoreHtml = hasLiveScoreData(currentScore) ? `
      <section class="modal-section">
        <div class="section-band-head">
          <span class="section-band-title">Current Score</span>
          ${optionalText(currentScore.innings) ? `<span class="section-band-meta">Innings ${esc(safeText(currentScore.innings))}</span>` : ""}
        </div>
        <div class="metric-strip cols-4" style="border-bottom:0">
          <div class="metric-cell">
            <span class="metric-label">Batting Team</span>
            <span class="modal-score-team">${esc(safeText(currentScore.team))}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Score</span>
            <span class="metric-value">${esc(formatScorePair(currentScore.runs, currentScore.wickets))}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Overs</span>
            <span class="metric-value">${esc(safeNum(currentScore.overs))}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">Run Rate</span>
            <span class="metric-value">${esc(safeNum(topRunRate, 2))}</span>
          </div>
        </div>
      </section>
    ` : "";

    const inningsHtml = innings.length ? `
      <section class="modal-section">
        <div class="section-band-head">
          <span class="section-band-title">Innings</span>
          <span class="section-band-meta">${esc(String(innings.length))} total</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Team</th><th class="num">Score</th><th class="num">Overs</th><th class="num">Run Rate</th></tr>
            </thead>
            <tbody>
              ${innings.map((inn) => `
                <tr>
                  <td class="cell-primary">${esc(safeText(inn.team))}</td>
                  <td class="num mono">${esc(formatScorePair(inn.runs, inn.wickets))}</td>
                  <td class="num mono">${esc(safeNum(inn.overs))}</td>
                  <td class="num mono">${esc(safeNum(inn.run_rate, 2))}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    ` : "";

    const battingHtml = batting.length ? `
      <section class="modal-section">
        <div class="section-band-head">
          <span class="section-band-title">Batting</span>
          <span class="section-band-meta">${esc(String(batting.length))} players</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th><th>Dismissal</th></tr>
            </thead>
            <tbody>
              ${batting.map((b) => `
                <tr>
                  <td class="cell-primary nowrap">${esc(safeText(b.name))}</td>
                  <td class="num mono">${esc(safeNum(b.runs))}</td>
                  <td class="num mono">${esc(safeNum(b.balls))}</td>
                  <td class="num mono">${esc(safeNum(b.fours))}</td>
                  <td class="num mono">${esc(safeNum(b.sixes))}</td>
                  <td class="num mono">${esc(safeNum(b.sr ?? b.strike_rate ?? b.strikeRate, 2))}</td>
                  <td class="cell-secondary">${esc(safeText(b.dismissal, "Not out"))}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    ` : "";

    const bowlingHtml = bowling.length ? `
      <section class="modal-section">
        <div class="section-band-head">
          <span class="section-band-title">Bowling</span>
          <span class="section-band-meta">${esc(String(bowling.length))} bowlers</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Bowler</th><th class="num">O</th><th class="num">M</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr>
            </thead>
            <tbody>
              ${bowling.map((bw) => `
                <tr>
                  <td class="cell-primary nowrap">${esc(safeText(bw.name))}</td>
                  <td class="num mono">${esc(safeNum(bw.overs))}</td>
                  <td class="num mono">${esc(safeNum(bw.maidens))}</td>
                  <td class="num mono">${esc(safeNum(bw.runs))}</td>
                  <td class="num mono">${esc(safeNum(bw.wickets))}</td>
                  <td class="num mono">${esc(safeNum(bw.econ ?? bw.economy, 2))}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>
    ` : "";

    return `${scoreHtml}${inningsHtml}${battingHtml}${bowlingHtml}`;
  }

  function renderMatchDetailModal(view) {
    const root = document.getElementById("adminModalRoot");
    if (!root) return;

    const match = view.match;
    const matchId = safeText(match?.matchId ?? view.matchId);
    const title = optionalText(match?.title) || optionalText(view.liveData?.title) || "Match Details";
    const metaHtml = renderMatchMetaSection(match, view.liveData);

    let bodyHtml = "";
    if (view.state === "loading") {
      bodyHtml = `
        <section class="modal-section">
          <div class="modal-state is-loading">
            <span class="modal-spinner" aria-hidden="true"></span>
            <span>Loading live match snapshot…</span>
          </div>
        </section>
      `;
    } else if (view.state === "empty") {
      bodyHtml = `
        <section class="modal-section">
          <div class="modal-state">Live data has not been collected for this match yet.</div>
        </section>
      `;
    } else if (view.state === "error") {
      bodyHtml = `
        <section class="modal-section">
          <div class="modal-state is-error">${esc(safeText(view.errorMessage, "Unable to load live match data."))}</div>
        </section>
      `;
    } else if (view.state === "ready" && isPlainObject(view.liveData)) {
      bodyHtml = renderLiveSections(view.liveData);
    }

    let footerStatus = "GET /matches/:id/live";
    if (view.state === "ready" || view.state === "empty") {
      const tsText = view.fetchedAt ? `Snapshot: ${formatModalTs(view.fetchedAt)}` : "Snapshot time unavailable";
      if (view.fromCache) {
        const ageSec = Math.max(0, Math.round((Date.now() - view.cachedAt) / 1000));
        footerStatus = `Cached (${ageSec}s ago) · ${tsText}`;
      } else {
        footerStatus = `Loaded · ${tsText}`;
      }
    }

    root.innerHTML = `
      <div class="modal-backdrop" data-action="modal-close-backdrop" role="presentation">
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="matchDetailModalTitle">
          <header class="modal-header">
            <div class="modal-title-group">
              <h2 id="matchDetailModalTitle" class="modal-title">${esc(title)}</h2>
              <div class="modal-subtitle mono">Match ID: ${esc(matchId)}</div>
            </div>
            <button type="button" class="btn btn-sm" data-action="modal-close" aria-label="Close match details">Close</button>
          </header>
          <div class="modal-body">
            ${metaHtml}
            ${bodyHtml}
          </div>
          <footer class="modal-footer">
            <span class="modal-footer-meta mono">${esc(footerStatus)}</span>
            <div class="modal-footer-actions">
              <button type="button" class="btn btn-sm" data-action="match-detail-refresh" data-id="${esc(String(matchId))}" ${view.state === "loading" ? "disabled" : ""}>Refresh Live</button>
              <button type="button" class="btn btn-sm" data-action="modal-close">Close</button>
            </div>
          </footer>
        </div>
      </div>
    `;
    document.body.classList.add("has-modal");
  }

  async function openMatchDetailModal(matchId, opts = {}) {
    if (!matchId) return;
    const match = findMatchRecord(matchId);
    activeModalMatchId = String(matchId);
    const seq = ++modalRequestSeq;

    if (!opts.forceRefresh) {
      const cached = getCachedMatchLive(matchId);
      if (cached) {
        renderMatchDetailModal({
          matchId,
          match,
          state: cached.kind === "empty" ? "empty" : "ready",
          liveData: cached.data,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
          cachedAt: cached.cachedAt
        });
        return;
      }
    }

    renderMatchDetailModal({ matchId, match, state: "loading" });

    const res = await api.call("matchLive", { params: { id: matchId } });
    if (seq !== modalRequestSeq || activeModalMatchId !== String(matchId)) return;

    if (!res.ok) {
      if (res.status === 404) {
        const cachedAt = Date.now();
        setCachedMatchLive(matchId, { kind: "empty", data: null, fetchedAt: null, cachedAt });
        renderMatchDetailModal({
          matchId,
          match,
          state: "empty",
          liveData: null,
          fetchedAt: null,
          fromCache: false,
          cachedAt
        });
        return;
      }
      renderMatchDetailModal({
        matchId,
        match,
        state: "error",
        errorMessage: res.error || "Unable to load live match data."
      });
      return;
    }

    const payload = isPlainObject(res.data?.data) ? res.data.data : null;
    const fetchedAt = optionalText(res.data?.fetched_at);
    const hasContent = payload && (
      hasLiveScoreData(payload.current_score) ||
      (Array.isArray(payload.innings) && payload.innings.some(isPlainObject)) ||
      (Array.isArray(payload.batting) && payload.batting.some(isPlainObject)) ||
      (Array.isArray(payload.bowling) && payload.bowling.some(isPlainObject))
    );
    const cachedAt = Date.now();

    if (!hasContent) {
      setCachedMatchLive(matchId, { kind: "empty", data: payload, fetchedAt, cachedAt });
      renderMatchDetailModal({
        matchId,
        match,
        state: "empty",
        liveData: payload,
        fetchedAt,
        fromCache: false,
        cachedAt
      });
      return;
    }

    setCachedMatchLive(matchId, { kind: "ok", data: payload, fetchedAt, cachedAt });
    renderMatchDetailModal({
      matchId,
      match,
      state: "ready",
      liveData: payload,
      fetchedAt,
      fromCache: false,
      cachedAt
    });
  }

  function hasPerm(perm) {
    return Boolean(ctx.auth.user?.permissions?.includes(perm));
  }

  async function loadAuthorizedData() {
    if (!ctx.auth.authenticated) return;
    const jobs = [];
    const load = (_permission, route, assign, pick = (d) => d) => {
      jobs.push(api.call(route).then((r) => {
        if (!r.ok) return;
        const payload = r.data?.data ?? r.data ?? {};
        assign(pick(payload));
      }));
    };
    load("dashboard.read", "dashboardSummary", (v) => {
      ctx.data.summary = {
        ...v,
        totalMatches: v.total_matches ?? v.totalMatches ?? 0,
        priorityCounts: { HIGH: v.high_priority_matches ?? 0 },
        visibilityCounts: { HIDDEN: v.hidden_matches ?? 0 },
        unreadAlerts: v.unread_notifications ?? 0,
        collector: {
          collector_name: v.collector_status?.name || v.collector_status?.collector_name || "Collector",
          last_run: v.collector_status?.last_run || v.last_successful_collection,
          last_success: v.last_successful_collection,
          last_error: v.last_collection_error
        }
      };
    });
    load("matches.read", "matchesList", (v) => {
      ctx.data.matches = (v.matches || []).map((m) => ({
        ...m,
        matchId: m.match_id ?? m.matchId ?? m.id,
        visibilityMode: m.visibility ?? m.visibilityMode ?? "AUTO",
        updatedAt: m.updated_at ?? m.updatedAt
      }));
    });
    load("metrics.read", "cloudflareUsage", (v) => { ctx.data.metrics = v; });
    load("alerts.read", "alertsList", (v) => { ctx.data.alerts = v.notifications || v.alerts || []; });
    load("audit.read", "auditLogs", (v) => { ctx.data.auditLogs = v.logs || v.events || []; });
    load("settings.read", "settingsRead", (v) => { ctx.data.settings = v.settings || v; });
    load("users.read", "usersList", (v) => { ctx.data.users = v.users || []; });
    load("series.read", "seriesList", (v) => { ctx.data.series = v.series || []; });
    load("teams.read", "teamsList", (v) => { ctx.data.teams = v.teams || []; });
    load("players.read", "playersList", (v) => { ctx.data.players = v.players || []; });
    load("collector.read", "collectorConfig", (v) => { ctx.data.collectorConfig = v.config || v; });
    load("collector.read", "collectorStatus", (v) => { ctx.data.collectorStatus = v.status || v; });
    load("api.read", "apiManagement", (v) => { ctx.data.apiManagement = v; });
    await Promise.all(jobs);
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
      ? (ctx.auth.user?.username || ctx.auth.user?.email || "Admin")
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

    if (action === "modal-close") return closeMatchDetailModal();
    if (action === "modal-close-backdrop") {
      if (event.target === btn) closeMatchDetailModal();
      return;
    }
    if (action === "match-detail") {
      return openMatchDetailModal(btn.dataset.id, { forceRefresh: false });
    }
    if (action === "match-detail-refresh") {
      return openMatchDetailModal(btn.dataset.id, { forceRefresh: true });
    }

    if (action === "refresh-match") {
      const id = btn.dataset.id;
      showToast("Manual match refresh is not exposed by the current Worker API.", "warn");
      return;
    }

    if (action === "collector-action") {
      const act = btn.dataset.collectorAction;
      const r = await api.call("collectorControl", { body: { action: act } });
      showToast(r.ok ? "Collector action accepted." : r.error, r.ok ? "ok" : "danger");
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
      const r = await api.call("matchVisibility", { params: { id }, body: { visibility: el.value } });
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
      showToast(`Signed in as ${r.data.user?.username || "Admin"}.`, "ok");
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
      const r = await api.changePassword();
      showToast(r.error, "warn");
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
    if (event.key === "Escape") {
      if (activeModalMatchId !== null) {
        closeMatchDetailModal();
        return;
      }
      if (navOpen) {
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
  checkSession(false);
})();
