const API = "https://cricket-api-jma4.onrender.com";

const matchesBox = document.getElementById("matches");
const matchCount = document.getElementById("matchCount");
const connectionStatus = document.getElementById("connectionStatus");
const refreshButton = document.getElementById("refreshButton");
const homeView = document.getElementById("homeView");
const matchesView = document.getElementById("matchesView");
const detailView = document.getElementById("detailView");
const matchDetails = document.getElementById("matchDetails");

let allMatches = [];
let activeFilter = "all";
let searchQuery = "";
const matchCardScoreCache = new Map();
const matchCardScoreLoading = new Set();

const searchButton = document.getElementById("searchButton");
const searchPanel = document.getElementById("searchPanel");
const matchSearchInput = document.getElementById("matchSearchInput");
const clearSearchButton = document.getElementById("clearSearchButton");

searchButton.addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;

  if (!searchPanel.hidden) {
    matchSearchInput.focus();
  } else {
    searchQuery = "";
    matchSearchInput.value = "";
    renderMatches();
  }
});

matchSearchInput.addEventListener("input", () => {
  searchQuery = matchSearchInput.value.trim().toLowerCase();
  renderMatches();
});

clearSearchButton.addEventListener("click", () => {
  matchSearchInput.value = "";
  searchQuery = "";
  renderMatches();
  matchSearchInput.focus();
});


function getMatchKind(status = "", title = "") {
  const statusText = String(status).toLowerCase().trim();
  const matchText = `${statusText} ${String(title).toLowerCase()}`;

  // Completed matches
  if (
    ["completed", "complete", "finished", "result"].includes(statusText) ||
    matchText.includes(" won") ||
    matchText.includes("draw") ||
    matchText.includes("abandon") ||
    matchText.includes("no result") ||
    matchText.includes("match over") ||
    matchText.includes("complete")
  ) {
    return "Completed";
  }

  // Live matches
  if (
    statusText.includes("live") ||
    statusText.includes("innings") ||
    statusText.includes("batting") ||
    statusText.includes("opt to")
  ) {
    return "Live";
  }

  return "Upcoming";
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function renderTeamSide(teamName, teamDetail = {}) {
  const name = String(teamName || teamDetail.name || "Team");
  const initials = name.split(/\s+/).map(word => word[0]).join("").slice(0, 3).toUpperCase();
  const logo = typeof teamDetail.logo === "string" && /^https?:\/\//i.test(teamDetail.logo)
    ? teamDetail.logo
    : "";

  return `<div class="team-side">
    ${logo
      ? `<img class="team-logo" src="${escapeHTML(logo)}" alt="${escapeHTML(name)} logo" loading="lazy">`
      : `<span class="team-logo" aria-label="${escapeHTML(name)}">${escapeHTML(initials)}</span>`}
    <span class="team-name">${escapeHTML(name)}</span>
  </div>`;
}

function renderMatches() {
  const filtered = allMatches.filter(match => {
    const matchesFilter = activeFilter === "all" ||
      getMatchKind(match.status, match.title) === activeFilter;

    const teams = Array.isArray(match.teams) ? match.teams : [];
    const searchableText = [
      match.title,
      match.status,
      ...teams
    ].join(" ").toLowerCase();

    const matchesSearch = searchableText.includes(searchQuery);

    return matchesFilter && matchesSearch;
  });

  matchCount.textContent = `${filtered.length} matches`;

  if (!filtered.length) {
    matchesBox.innerHTML = '<div class="message-card">No matches found in this category.</div>';
    return;
  }

  matchesBox.innerHTML = filtered.map(match => {
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const teamDetails = Array.isArray(match.team_details) ? match.team_details : [];
    const hasTeams = teams.length >= 2;
    const firstTeam = teams[0] || teamDetails[0]?.name || "Loading team";
    const secondTeam = teams[1] || teamDetails[1]?.name || "Loading team";
    const kind = getMatchKind(match.status, match.title);
    const rawTitle = match.title || `${firstTeam} vs ${secondTeam}`;
    const title = rawTitle.replace(/\s*[-–|]\s*(Live|Upcoming|Finished|Completed)\s*$/i, "") || rawTitle;

    return `
      <article class="match-card" data-match-id="${Number(match.id)}">
        <div class="match-top">
          <span class="match-heading" title="${escapeHTML(title)}">${escapeHTML(title)}</span>
          <span class="match-kind-label ${kind === "Live" ? "live-label" : kind === "Completed" ? "completed-label" : "upcoming-label"}">${escapeHTML(kind === "Completed" ? "Finished" : kind)}</span>
        </div>
        ${hasTeams ? `
        <div class="teams" data-match-teams="${Number(match.id)}">
          ${renderTeamSide(firstTeam, teamDetails[0])}
          <span class="vs">VS</span>
          ${renderTeamSide(secondTeam, teamDetails[1])}
        </div>
        ` : `<div class="match-title-fallback">${escapeHTML(title)}</div>`}
        ${kind === "Live" ? (() => {
          const score = matchCardScoreCache.get(String(match.id));
          return `<div class="match-card-score" data-match-score="${Number(match.id)}">
            ${score ? `
              ${score.firstInnings ? `
                <div class="innings-row">
                  <span class="innings-label">1ST INNINGS</span>
                  <strong>${escapeHTML(score.firstInnings.team)} ${escapeHTML(score.firstInnings.runs)}/${escapeHTML(score.firstInnings.wickets)}</strong>
                  <span>${escapeHTML(score.firstInnings.overs)} overs</span>
                </div>
              ` : ""}
              <div class="innings-row current-innings">
                <span class="innings-label">${score.currentInningsNumber}${score.currentInningsNumber === 1 ? "ST" : score.currentInningsNumber === 2 ? "ND" : score.currentInningsNumber === 3 ? "RD" : "TH"} INNINGS · LIVE</span>
                <strong>${escapeHTML(score.team)} ${escapeHTML(score.runs)}/${escapeHTML(score.wickets)}</strong>
                <span>${escapeHTML(score.overs)} overs · RR ${escapeHTML(score.runRate)}</span>
              </div>
              <div class="chase-status">${escapeHTML(score.chaseStatus || "Live match")}</div>
            ` : '<span>Loading innings scores...</span>'}
          </div>`;
        })() : ""}
        <div class="match-bottom">
          ${hasTeams ? `<span>${escapeHTML(title)}</span>` : ""}
          <button type="button">View scorecard →</button>
        </div>
      </article>`;
  }).join("");

  matchesBox.querySelectorAll(".match-card").forEach(card => {
    card.addEventListener("click", () => openMatch(card.dataset.matchId));
  });

  filtered.forEach(match => loadMatchCardScore(match.id));
}

async function loadMatchCardScore(id) {
  const key = String(id);

  if (matchCardScoreCache.has(key) || matchCardScoreLoading.has(key)) return;

  matchCardScoreLoading.add(key);

  try {
    const response = await fetch(`${API}/matches/${encodeURIComponent(id)}/live`);
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    const data = result.data || {};
    const match = allMatches.find(item => String(item.id) === key);
    const fetchedTeams = Array.isArray(data.teams) ? data.teams : [];
    const fetchedTeamDetails = Array.isArray(data.team_details) ? data.team_details : [];

    if (fetchedTeams.length >= 2) {
      const teamsTarget = matchesBox.querySelector(`[data-match-teams="${key}"]`);
      if (teamsTarget) {
        teamsTarget.innerHTML = [
          renderTeamSide(fetchedTeams[0], fetchedTeamDetails[0]),
          '<span class="vs">VS</span>',
          renderTeamSide(fetchedTeams[1], fetchedTeamDetails[1])
        ].join("");
      }
    }

    if (getMatchKind(match?.status, match?.title) !== "Live") return;

    const innings = Array.isArray(data.innings) ? data.innings : [];

    const orderedInnings = [...innings].sort(
      (a, b) => Number(a.innings || 0) - Number(b.innings || 0)
    );

    const current = orderedInnings.length
      ? orderedInnings[orderedInnings.length - 1]
      : (data.current_score || {});

    const first = orderedInnings.length > 1 ? orderedInnings[0] : null;

    if (!orderedInnings.length && !data.current_score) {
      throw new Error("No innings score available");
    }

    const scoreData = {
      firstInnings: first ? {
        team: first.team || "Team",
        runs: first.runs ?? "—",
        wickets: first.wickets ?? "—",
        overs: first.overs ?? "—"
      } : null,
      currentInningsNumber: Number(current.innings || orderedInnings.length || 1),
      team: current.team || "Current innings",
      runs: current.runs ?? "—",
      wickets: current.wickets ?? "—",
      overs: current.overs ?? "—",
      runRate: current.run_rate ?? data.run_rate ?? "—",
      chaseStatus: data.status || ""
    };

    matchCardScoreCache.set(key, scoreData);

    const target = matchesBox.querySelector(`[data-match-score="${key}"]`);
    if (target) {
      target.innerHTML = `
        ${scoreData.firstInnings ? `
          <div class="innings-row">
            <span class="innings-label">1ST INNINGS</span>
            <strong>${escapeHTML(scoreData.firstInnings.team)} ${escapeHTML(scoreData.firstInnings.runs)}/${escapeHTML(scoreData.firstInnings.wickets)}</strong>
            <span>${escapeHTML(scoreData.firstInnings.overs)} overs</span>
          </div>
        ` : ""}
        <div class="innings-row current-innings">
          <span class="innings-label">${scoreData.currentInningsNumber}${scoreData.currentInningsNumber === 1 ? "ST" : scoreData.currentInningsNumber === 2 ? "ND" : scoreData.currentInningsNumber === 3 ? "RD" : "TH"} INNINGS · LIVE</span>
          <strong>${escapeHTML(scoreData.team)} ${escapeHTML(scoreData.runs)}/${escapeHTML(scoreData.wickets)}</strong>
          <span>${escapeHTML(scoreData.overs)} overs · RR ${escapeHTML(scoreData.runRate)}</span>
        </div>
        <div class="chase-status">${escapeHTML(scoreData.chaseStatus || "Live match")}</div>`;
    }
  } catch (error) {
    console.warn("Match card score unavailable:", id, error);
    const target = matchesBox.querySelector(`[data-match-score="${key}"]`);
    if (target) target.innerHTML = "<span>Live score temporarily unavailable</span>";
  } finally {
    matchCardScoreLoading.delete(key);
  }
}
async function loadMatches() {
  connectionStatus.textContent = "Connecting to cricket API...";
  matchesBox.innerHTML = '<div class="loading-card">Loading live matches...</div>';
  refreshButton.disabled = true;

  try {
    const response = await fetch(`${API}/live-matches`);
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    allMatches = result.data?.matches || [];

    if (!Array.isArray(allMatches)) {
      throw new Error("Invalid match data received");
    }

    connectionStatus.textContent = `Live API connected · ${allMatches.length} matches`;
    renderMatches();
  } catch (error) {
    console.error("Match loading error:", error);
    connectionStatus.textContent = "Could not connect to live scores";
    matchesBox.innerHTML = `
      <div class="message-card">
        Unable to load matches right now.<br>
        Please check your connection and try again.
      </div>`;
    matchCount.textContent = "Unavailable";
  } finally {
    refreshButton.disabled = false;
  }
}

async function openMatch(id) {
  homeView.hidden = true;
  matchesView.hidden = true;
  detailView.hidden = false;
  matchDetails.innerHTML = '<div class="loading-card">Loading match scorecard...</div>';

  try {
    const response = await fetch(`${API}/matches/${encodeURIComponent(id)}/live`);
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    const data = result.data;

    if (!data) throw new Error("Match details unavailable");

    const score = data.current_score || {};
    const batting = Array.isArray(data.batting) ? data.batting : [];
    const bowling = Array.isArray(data.bowling) ? data.bowling : [];
    const title = data.title || "Match Details";

    matchDetails.innerHTML = `
      <div class="detail-panel">
        <p class="eyebrow">MATCH CENTRE</p>
        <h2>${escapeHTML(title)}</h2>
        <div class="detail-score" id="matchMainScore">
          ${score.runs ?? "—"}/${score.wickets ?? "—"}
        </div>
        <p class="detail-muted" id="matchScoreMeta">
          ${escapeHTML(score.team || "")}
          · ${escapeHTML(score.overs ?? "—")} overs
          · Run Rate: ${escapeHTML(data.run_rate ?? "—")}
        </p>
        <p class="detail-muted" id="matchStatus">${escapeHTML(data.status || "")}</p>
      </div>

      <div class="commentary-panel">
        <div class="commentary-heading">
          <h3>Ball-by-Ball Commentary</h3>
          <span class="commentary-live">● LIVE</span>
        </div>
        <div id="liveBallIndicator" class="live-ball-indicator">
          <span class="live-ball-label">LAST BALL</span>
          <span id="liveBallResult" class="live-ball-result">—</span>
          <span id="liveBallDescription" class="live-ball-description">Waiting for delivery</span>
        </div>
        <p id="commentaryScore" class="detail-muted">Loading live score...</p>
        <div id="recentOvers"></div>
        <div id="commentaryContent">
          <p class="commentary-empty">Loading commentary...</p>
        </div>
      </div>

      <div class="detail-panel">
        <h3>Batting</h3>
        <div id="battingTable">${renderTable(
          ["Batter", "R", "B", "4s", "6s"],
          batting.map(player => [
            player.name, player.runs, player.balls,
            player.fours, player.sixes
          ])
        )}</div>
      </div>

      <div class="detail-panel">
        <h3>Bowling</h3>
        <div id="bowlingTable">${renderTable(
          ["Bowler", "O", "R", "W", "Econ"],
          bowling.map(player => [
            player.name, player.overs, player.runs,
            player.wickets, player.econ
          ])
        )}</div>
      </div>`;

    startCommentaryUpdates(id);
  } catch (error) {
    console.error("Scorecard error:", error);
    matchDetails.innerHTML = `
      <div class="message-card">
        Could not load this scorecard.<br>
        Please go back and try again.
      </div>`;
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderTable(headers, rows) {
  if (!rows.length) {
    return '<p class="detail-muted">Player information is not available.</p>';
  }

  return `
    <div style="overflow-x:auto">
      <table class="score-table">
        <thead><tr>${headers.map(item =>
          `<th>${escapeHTML(item)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(row =>
          `<tr>${row.map(item =>
            `<td>${escapeHTML(item ?? "—")}</td>`).join("")}</tr>`
        ).join("")}</tbody>
      </table>
    </div>`;
}

document.querySelectorAll(".match-tabs [data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".match-tabs [data-filter]").forEach(item =>
      item.classList.remove("active"));
    button.classList.add("active");
    activeFilter = button.dataset.filter;
    renderMatches();
  });
});

refreshButton.addEventListener("click", loadMatches);

document.getElementById("backButton").addEventListener("click", () => {
  stopCommentaryUpdates();
  navigateToPage("matches");
});

document.getElementById("homeLink").addEventListener("click", event => {
  event.preventDefault();
  navigateToPage("home");
});

loadMatches();

// Ball-by-ball commentary
let commentaryTimer = null;
let previousDeliveryId = null;
let currentCommentaryMatchId = null;

function getBallClass(result) {
  if (result === "W") return "wicket";
  if (result === "4") return "boundary boundary-four";
  if (result === "6") return "boundary boundary-six";
  if (["WD", "NB", "B", "LB"].includes(result)) {
    return `extra extra-${result.toLowerCase()}`;
  }
  if (["1", "2", "3"].includes(result)) return "run";
  if (result === "0") return "dot";
  return "";
}

function updateLiveBallIndicator(item, animate = false) {
  const indicator = document.getElementById("liveBallIndicator");
  const resultBox = document.getElementById("liveBallResult");
  const descriptionBox = document.getElementById("liveBallDescription");

  if (!indicator || !resultBox || !descriptionBox || !item) return;

  const result = String(item.result || "?");
  const descriptions = {
    "0": "DOT BALL",
    "1": "1 RUN",
    "2": "2 RUNS",
    "3": "3 RUNS",
    "4": "FOUR!",
    "6": "SIX!",
    "W": "WICKET!",
    "WD": "WIDE BALL",
    "NB": "NO BALL",
    "B": "BYE",
    "LB": "LEG BYE"
  };

  resultBox.textContent = result;
  resultBox.className = `live-ball-result ${getBallClass(result)}`;
  descriptionBox.textContent = descriptions[result] || "DELIVERY";

  indicator.classList.remove("live-ball-arrival");

  if (animate) {
    void indicator.offsetWidth;
    indicator.classList.add("live-ball-arrival");
  }
}

function renderCommentary(items, mini) {
  const box = document.getElementById("commentaryContent");
  const scoreBox = document.getElementById("commentaryScore");
  if (!box) return;

  if (mini) {
    const team = mini.batTeam || {};
    scoreBox.textContent =
      `${team.teamScore ?? "—"}/${team.teamWkts ?? "—"} · ${mini.overs ?? "—"} overs`;
  }

  const balls = items.filter(item => item.type === "ball");

  const oversBox = document.getElementById("recentOvers");
  if (oversBox) {
    const groups = new Map();
    [...balls].reverse().forEach(item => {
      const overNumber = String(item.ball || "").split(".")[0];
      const groupKey = `${item.innings_id}-${overNumber}`;
      if (!groups.has(groupKey)) {
        groups.set(groupKey, { over: overNumber, deliveries: [] });
      }
      groups.get(groupKey).deliveries.push(item);
    });

    const recentOvers = [...groups.values()].slice(-3).reverse();

    oversBox.innerHTML = recentOvers.map(({ over, deliveries }) => `
      <div class="recent-over-row">
        <span class="recent-over-label">${escapeHTML(over)} ov</span>
        <div class="recent-over-balls">
          ${deliveries.map(item => {
            const result = item.result || "?";
            return `<span class="recent-over-ball ${getBallClass(result)}">${escapeHTML(result)}</span>`;
          }).join("")}
        </div>
      </div>
    `).join("");
  }

  if (!balls.length) {
    box.innerHTML = '<p class="commentary-empty">Ball-by-ball commentary not available yet.</p>';
    return;
  }

  box.innerHTML = balls.map(item => {
    const id = item.delivery_id || `${item.innings_id}-${item.ball}-${item.timestamp}`;
    const isNew = id === previousDeliveryId;
    const result = item.result || "?";

    return `
      <div class="commentary-item ${isNew ? "ball-new" : ""}">
        <span class="commentary-over">${escapeHTML(item.ball)}</span>
        <span class="ball-result ${getBallClass(result)}">${escapeHTML(result)}</span>
        <div>
          <div class="commentary-bowler">${escapeHTML(item.bowler || "")}</div>
          <div class="commentary-text">${escapeHTML(item.text || "")}</div>
        </div>
      </div>`;
  }).join("");
}


function updateLivePlayerTable(tableId, headers, livePlayers, mapPlayer) {
  const box = document.getElementById(tableId);
  if (!box || !livePlayers.length) return;

  const rows = [...box.querySelectorAll("tbody tr")].map(row =>
    [...row.cells].map(cell => cell.textContent.trim())
  );

  livePlayers.forEach(player => {
    const newRow = mapPlayer(player);
    const name = String(newRow[0] || "").toLowerCase();

    const existingIndex = rows.findIndex(row =>
      String(row[0] || "").toLowerCase() === name
    );

    if (existingIndex >= 0) {
      rows[existingIndex] = newRow;
    } else {
      rows.push(newRow);
    }
  });

  box.innerHTML = renderTable(headers, rows);
}

async function loadCommentary(matchId) {
  try {
    const response = await fetch(
      `${API}/matches/${encodeURIComponent(matchId)}/commentary`
    );
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    const data = result.data || {};
    const mini = data.miniscore || {};

    // Keep the main score synchronized with commentary miniscore.
    const scoreBox = document.getElementById("matchMainScore");
    const metaBox = document.getElementById("matchScoreMeta");
    const statusBox = document.getElementById("matchStatus");

    if (scoreBox && mini.batTeam) {
      scoreBox.textContent =
        `${mini.batTeam.teamScore ?? "—"}/${mini.batTeam.teamWkts ?? "—"}`;
    }

    if (metaBox && mini.batTeam) {
      const team = mini.batTeamScoreObj?.teamName || "";
      metaBox.textContent =
        `${team} · ${mini.overs ?? "—"} overs · Run Rate: ${mini.currentRunRate ?? "—"}`;
    }

    if (statusBox && mini.status) {
      statusBox.textContent = mini.status;
    }

    const liveBatters = [
      mini.batsmanStriker,
      mini.batsmanNonStriker
    ].filter(Boolean);

    updateLivePlayerTable(
      "battingTable",
      ["Batter", "R", "B", "4s", "6s"],
      liveBatters,
      player => [
        player.name, player.runs, player.balls,
        player.fours, player.sixes
      ]
    );

    const liveBowlers = [
      mini.bowlerStriker,
      mini.bowlerNonStriker
    ].filter(Boolean);

    updateLivePlayerTable(
      "bowlingTable",
      ["Bowler", "O", "R", "W", "Econ"],
      liveBowlers,
      player => [
        player.name, player.overs, player.runs,
        player.wickets, player.economy
      ]
    );

    const balls = (data.commentary || []).filter(item => item.type === "ball");

    if (balls.length) {
      const latest = balls[0];
      const latestId = latest.delivery_id || `${latest.innings_id}-${latest.ball}-${latest.timestamp}`;

      const isNewDelivery = Boolean(
        previousDeliveryId && latestId !== previousDeliveryId
      );

      previousDeliveryId = latestId;
      renderCommentary(data.commentary, data.miniscore);
      updateLiveBallIndicator(latest, isNewDelivery);

      if (!isNewDelivery) {
        document.querySelectorAll(".ball-new").forEach(item =>
          item.classList.remove("ball-new")
        );
      }
    } else {
      renderCommentary(data.commentary || [], data.miniscore);
    }
  } catch (error) {
    console.error("Commentary loading error:", error);
    const box = document.getElementById("commentaryContent");
    if (box) box.innerHTML =
      '<p class="commentary-empty">Commentary temporarily unavailable.</p>';
  }
}

async function refreshMatchScore(matchId) {
  try {
    const response = await fetch(
      `${API}/matches/${encodeURIComponent(matchId)}/live`
    );
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    const data = result.data;
    if (!data) return;

    const score = data.current_score || {};
    const scoreBox = document.getElementById("matchMainScore");
    const metaBox = document.getElementById("matchScoreMeta");
    const statusBox = document.getElementById("matchStatus");
    const battingBox = document.getElementById("battingTable");
    const bowlingBox = document.getElementById("bowlingTable");

    if (scoreBox) {
      scoreBox.textContent =
        `${score.runs ?? "—"}/${score.wickets ?? "—"}`;
    }

    if (metaBox) {
      metaBox.textContent =
        `${score.team || ""} · ${score.overs ?? "—"} overs · Run Rate: ${data.run_rate ?? "—"}`;
    }

    if (statusBox) statusBox.textContent = data.status || "";

    const batting = Array.isArray(data.batting) ? data.batting : [];
    const bowling = Array.isArray(data.bowling) ? data.bowling : [];

    if (battingBox) {
      battingBox.innerHTML = renderTable(
        ["Batter", "R", "B", "4s", "6s"],
        batting.map(player => [
          player.name, player.runs, player.balls,
          player.fours, player.sixes
        ])
      );
    }

    if (bowlingBox) {
      bowlingBox.innerHTML = renderTable(
        ["Bowler", "O", "R", "W", "Econ"],
        bowling.map(player => [
          player.name, player.overs, player.runs,
          player.wickets, player.econ
        ])
      );
    }
  } catch (error) {
    console.error("Live score refresh error:", error);
  }
}

function startCommentaryUpdates(matchId) {
  clearInterval(commentaryTimer);
  previousDeliveryId = null;
  currentCommentaryMatchId = String(matchId);

  loadCommentary(matchId);

  commentaryTimer = setInterval(() => {
    if (currentCommentaryMatchId === String(matchId)) {
      loadCommentary(matchId);
    }
  }, 5000);
}

function stopCommentaryUpdates() {
  clearInterval(commentaryTimer);
  commentaryTimer = null;
  currentCommentaryMatchId = null;
}

// Main app navigation
const otherView = document.getElementById("otherView");
const otherPageTitle = document.getElementById("otherPageTitle");
const otherPageSubtitle = document.getElementById("otherPageSubtitle");
const otherPageContent = document.getElementById("otherPageContent");

const explorePages = {
  series: {
    title: "Series",
    subtitle: "Explore cricket tournaments and fixtures.",
    message: "Series information will appear here when the series data source is connected."
  },
  teams: {
    title: "Teams",
    subtitle: "Explore international and domestic cricket teams.",
    message: "Team profiles and squad information are not available yet."
  },
  players: {
    title: "Players",
    subtitle: "Discover players, profiles and career records.",
    message: "Player profiles and statistics are not available yet."
  },
  rankings: {
    title: "Rankings",
    subtitle: "Track team and player rankings.",
    message: "Official rankings will appear here when ranking data is connected."
  },
  channels: {
    title: "Channels",
    subtitle: "Explore cricket channels and coverage.",
    message: "Cricket channels will be available here soon."
  },
  profile: {
    title: "Your Profile",
    subtitle: "Your cricket experience and preferences.",
    message: "Profile settings will be available here soon."
  }
};

function navigateToPage(page) {
  stopCommentaryUpdates();
  detailView.hidden = true;

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  if (page === "home") {
    homeView.hidden = false;
    matchesView.hidden = true;
    otherView.hidden = true;
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  if (page === "matches") {
    homeView.hidden = true;
    matchesView.hidden = false;
    otherView.hidden = true;

    activeFilter = "Live";
    document.querySelectorAll(".match-tabs [data-filter]").forEach(button => {
      button.classList.toggle("active", button.dataset.filter === activeFilter);
    });

    renderMatches();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  const content = explorePages[page];
  if (!content) return;

  homeView.hidden = true;
  matchesView.hidden = true;
  otherView.hidden = false;
  otherPageTitle.textContent = content.title;
  otherPageSubtitle.textContent = content.subtitle;
  otherPageContent.innerHTML = `
    <div class="explore-panel">
      <div class="explore-panel-icon">🏏</div>
      <h2>${content.title}</h2>
      <p>${content.message}</p>
    </div>
  `;

  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    navigateToPage(button.dataset.page);
  });
});

// Open Matches by default when the app starts.
navigateToPage("matches");
