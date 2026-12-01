const API = "https://cricket-api-jma4.onrender.com";

const matchesBox = document.getElementById("matches");
const matchCount = document.getElementById("matchCount");
const connectionStatus = document.getElementById("connectionStatus");
const refreshButton = document.getElementById("refreshButton");
const homeView = document.getElementById("homeView");
const detailView = document.getElementById("detailView");
const matchDetails = document.getElementById("matchDetails");

let allMatches = [];
let activeFilter = "all";

function getMatchKind(status = "") {
  const value = status.toLowerCase();

  if (value.includes("live") || value.includes("innings") ||
      value.includes("batting") || value.includes("opt to")) {
    return "Live";
  }

  if (value.includes("won") || value.includes("draw") ||
      value.includes("abandon") || value.includes("no result")) {
    return "Completed";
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

function renderMatches() {
  const filtered = activeFilter === "all"
    ? allMatches
    : allMatches.filter(match => getMatchKind(match.status) === activeFilter);

  matchCount.textContent = `${filtered.length} matches`;

  if (!filtered.length) {
    matchesBox.innerHTML = '<div class="message-card">No matches found in this category.</div>';
    return;
  }

  matchesBox.innerHTML = filtered.map(match => {
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const firstTeam = teams[0] || "Team 1";
    const secondTeam = teams[1] || "Team 2";
    const kind = getMatchKind(match.status);
    const title = match.title || `${firstTeam} vs ${secondTeam}`;

    return `
      <article class="match-card" data-match-id="${Number(match.id)}">
        <div class="match-top">
          <span class="${kind === "Live" ? "live-label" : ""}">${escapeHTML(kind)}</span>
          <span>${escapeHTML(match.start_time || "Match centre")}</span>
        </div>
        <div class="teams">
          <div><span class="team-name">${escapeHTML(firstTeam)}</span></div>
          <span class="vs">VS</span>
          <div><span class="team-name">${escapeHTML(secondTeam)}</span></div>
        </div>
        <div class="match-bottom">
          <span>${escapeHTML(title)}</span>
          <button type="button">View scorecard →</button>
        </div>
      </article>`;
  }).join("");

  matchesBox.querySelectorAll(".match-card").forEach(card => {
    card.addEventListener("click", () => openMatch(card.dataset.matchId));
  });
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
        <div class="detail-score">
          ${score.runs ?? "—"}/${score.wickets ?? "—"}
        </div>
        <p class="detail-muted">
          ${escapeHTML(score.team || "")}
          · ${escapeHTML(score.overs ?? "—")} overs
          · Run Rate: ${escapeHTML(data.run_rate ?? "—")}
        </p>
        <p class="detail-muted">${escapeHTML(data.status || "")}</p>
      </div>

      <div class="commentary-panel">
        <div class="commentary-heading">
          <h3>Ball-by-Ball Commentary</h3>
          <span class="commentary-live">● LIVE</span>
        </div>
        <p id="commentaryScore" class="detail-muted">Loading live score...</p>
        <div id="recentOvers"></div>
        <div id="commentaryContent">
          <p class="commentary-empty">Loading commentary...</p>
        </div>
      </div>

      <div class="detail-panel">
        <h3>Batting</h3>
        ${renderTable(
          ["Batter", "R", "B", "4s", "6s"],
          batting.map(player => [
            player.name, player.runs, player.balls,
            player.fours, player.sixes
          ])
        )}
      </div>

      <div class="detail-panel">
        <h3>Bowling</h3>
        ${renderTable(
          ["Bowler", "O", "R", "W", "Econ"],
          bowling.map(player => [
            player.name, player.overs, player.runs,
            player.wickets, player.econ
          ])
        )}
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

document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-filter]").forEach(item =>
      item.classList.remove("active"));
    button.classList.add("active");
    activeFilter = button.dataset.filter;
    renderMatches();
  });
});

refreshButton.addEventListener("click", loadMatches);

document.getElementById("backButton").addEventListener("click", () => {
  stopCommentaryUpdates();
  detailView.hidden = true;
  homeView.hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("homeLink").addEventListener("click", event => {
  event.preventDefault();
  stopCommentaryUpdates();
  detailView.hidden = true;
  homeView.hidden = false;
});

loadMatches();

// Ball-by-ball commentary
let commentaryTimer = null;
let previousDeliveryId = null;
let currentCommentaryMatchId = null;

function getBallClass(result) {
  if (result === "W") return "wicket";
  if (result === "4" || result === "6") return "boundary";
  if (["WD", "NB", "B", "LB"].includes(result)) return "extra";
  return "";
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
    const id = `${item.innings_id}-${item.ball}-${item.timestamp}`;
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

async function loadCommentary(matchId) {
  try {
    const response = await fetch(
      `${API}/matches/${encodeURIComponent(matchId)}/commentary`
    );
    if (!response.ok) throw new Error(`Server error: ${response.status}`);

    const result = await response.json();
    const data = result.data || {};
    const balls = (data.commentary || []).filter(item => item.type === "ball");

    if (balls.length) {
      const latest = balls[0];
      const latestId = `${latest.innings_id}-${latest.ball}-${latest.timestamp}`;

      if (previousDeliveryId && latestId !== previousDeliveryId) {
        previousDeliveryId = latestId;
        renderCommentary(data.commentary, data.miniscore);
      } else {
        previousDeliveryId = latestId;
        renderCommentary(data.commentary, data.miniscore);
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
