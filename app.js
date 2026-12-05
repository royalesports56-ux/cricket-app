const API =
  window.location.hostname === "localhost" && window.location.port === ""
    ? "https://cricket-app-qjuw.onrender.com"
    : "";

const matchesBox = document.getElementById("matches");
const matchCount = document.getElementById("matchCount");
const refreshButton = document.getElementById("refreshButton");
const homeView = document.getElementById("homeView");
const homeDashboard = document.getElementById("homeDashboard");
const matchesView = document.getElementById("matchesView");
const detailView = document.getElementById("detailView");
const allOversView = document.getElementById("allOversView");
const matchDetails = document.getElementById("matchDetails");
const seriesView = document.getElementById("seriesView");
const seriesContent = document.getElementById("seriesContent");
const rankingsView = document.getElementById("rankingsView");
const rankingsContent = document.getElementById("rankingsContent");
const teamsView = document.getElementById("teamsView");
const teamsContent = document.getElementById("teamsContent");
const pointsView = document.getElementById("pointsView");
const pointsContent = document.getElementById("pointsContent");
const channelsView = document.getElementById("channelsView");
const channelsContent = document.getElementById("channelsContent");
const mobileSubnav = document.getElementById("mobileSubnav");

let allMatches = [];
let activeFilter = "Live";
let searchQuery = "";
let isLoadingMatches = true;
let currentPage = "home";
let previousPage = "home";
let activeRankingsFormat = "Test";
let activeRankingsCategory = "Batters";
let selectedTeamKey = "";
let selectedPointsSeries = "";
let currentOpenMatchId = null;
let currentOpenMatchKind = "Live";
let currentMatchCentreTab = "live";
let currentOpenMatchSnapshot = null;
let activeMatchRequestToken = 0;
let scorecardSelectedInningsId = null;
const scorecardRenderSignatures = new Map();
let lastLiveEventDeliveryId = null;
let lastLiveRibbonScrollKey = null;
let isAllOversOpen = false;
let allOversSelectedInningsId = null;
const matchCardScoreCache = new Map();
const matchCardScoreLoading = new Set();
const matchDetailCache = new Map();
const matchCommentaryCache = new Map();
const matchLiveProgressionCache = new Map();
const POLL_STORAGE_KEY = "sportzy_match_poll_v1";
const localPollVoteMemory = new Map();

const MAX_CONCURRENT_REQUESTS = 4;
const DETAIL_CACHE_TTL_MS = 5000;
const highPriorityQueue = [];
const lowPriorityQueue = [];
const inFlightRequests = new Map();
let activeRequests = 0;

function drainRequestQueue() {
  while (activeRequests < MAX_CONCURRENT_REQUESTS) {
    const next = highPriorityQueue.shift() || lowPriorityQueue.shift();
    if (!next) break;
    if (next.aborted) continue;

    activeRequests += 1;

    fetch(next.url, next.controller ? { signal: next.controller.signal } : undefined)
      .then(async response => {
        if (!response.ok) {
          throw new Error(`Server error: ${response.status}`);
        }
        return response.json();
      })
      .then(json => {
        next.resolve(json);
      })
      .catch(error => {
        next.reject(error);
      })
      .finally(() => {
        if (inFlightRequests.get(next.url) === next) {
          inFlightRequests.delete(next.url);
        }
        activeRequests -= 1;
        drainRequestQueue();
      });
  }
}

function enqueueJsonFetch(url, { priority = "low", background = false } = {}) {
  const existing = inFlightRequests.get(url);
  if (existing) {
    if (priority === "high" && existing.priority === "low") {
      existing.priority = "high";
      existing.background = false;
      const queuedIdx = lowPriorityQueue.indexOf(existing);
      if (queuedIdx >= 0) {
        lowPriorityQueue.splice(queuedIdx, 1);
        highPriorityQueue.push(existing);
        drainRequestQueue();
      }
    }
    return existing.promise;
  }

  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  const entry = {
    url,
    priority,
    background,
    controller: background ? new AbortController() : null,
    aborted: false,
    promise,
    resolve: resolvePromise,
    reject: rejectPromise
  };

  inFlightRequests.set(url, entry);

  if (priority === "high") {
    highPriorityQueue.push(entry);
  } else {
    lowPriorityQueue.push(entry);
  }

  drainRequestQueue();
  return promise;
}

function prioritizeForegroundRequests(keepUrl = "") {
  for (let i = lowPriorityQueue.length - 1; i >= 0; i--) {
    const item = lowPriorityQueue[i];
    if (keepUrl && item.url === keepUrl) {
      item.priority = "high";
      item.background = false;
      item.controller = null;
      lowPriorityQueue.splice(i, 1);
      highPriorityQueue.push(item);
    } else {
      item.aborted = true;
      lowPriorityQueue.splice(i, 1);
      if (inFlightRequests.get(item.url) === item) {
        inFlightRequests.delete(item.url);
      }
      item.reject(new DOMException("Aborted for foreground request", "AbortError"));
    }
  }

  for (const [url, entry] of inFlightRequests.entries()) {
    if (entry.priority === "low" && url !== keepUrl && entry.controller) {
      entry.aborted = true;
      entry.controller.abort();
      inFlightRequests.delete(url);
    }
  }
}

const searchButton = document.getElementById("searchButton");
const searchPanel = document.getElementById("searchPanel");
const matchSearchInput = document.getElementById("matchSearchInput");
const clearSearchButton = document.getElementById("clearSearchButton");

searchButton.addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;
  searchButton.setAttribute("aria-expanded", String(!searchPanel.hidden));

  if (!searchPanel.hidden) {
    matchSearchInput.focus();
  } else {
    searchQuery = "";
    matchSearchInput.value = "";
    renderActiveListView();
  }
});

matchSearchInput.addEventListener("input", () => {
  searchQuery = matchSearchInput.value.trim().toLowerCase();
  renderActiveListView();
});

clearSearchButton.addEventListener("click", () => {
  matchSearchInput.value = "";
  searchQuery = "";
  renderActiveListView();
  matchSearchInput.focus();
});

const loadedLogoUrlCache = new Set();
const failedLogoUrlCache = new Set();

function replaceImgWithInitials(img) {
  const fallback = document.createElement("span");
  const sizeClasses = [...img.classList].filter(c => c === "team-logo" || c.startsWith("team-logo--"));
  fallback.className = [...sizeClasses, "is-initials"].join(" ");
  if (img.alt) {
    fallback.setAttribute("aria-label", img.alt.replace(/\s+(?:flag|logo)$/i, ""));
  } else {
    fallback.setAttribute("aria-hidden", "true");
  }
  fallback.textContent = img.dataset.fallback || "TM";
  img.replaceWith(fallback);
}

document.addEventListener("load", event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains("team-logo")) return;
  const rawSrc = img.getAttribute("src") || "";
  if (rawSrc) loadedLogoUrlCache.add(rawSrc);
  if (img.src) loadedLogoUrlCache.add(img.src);
}, true);

document.addEventListener("error", event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.fallback) return;
  const rawSrc = img.getAttribute("src") || "";
  if (rawSrc) failedLogoUrlCache.add(rawSrc);
  if (img.src) failedLogoUrlCache.add(img.src);

  const localFallback = img.dataset.localFallback || "";
  if (localFallback && !failedLogoUrlCache.has(localFallback)) {
    img.removeAttribute("data-local-fallback");
    if (img.dataset.localKind === "flag") {
      img.classList.remove("is-crest");
      img.classList.add("is-flag");
    } else {
      img.classList.remove("is-flag");
      img.classList.add("is-crest");
    }
    img.src = localFallback;
    return;
  }

  replaceImgWithInitials(img);
}, true);


function getMatchKind(status = "", title = "") {
  const statusText = String(status).toLowerCase().trim();
  const titleText = String(title).toLowerCase();

  // Completed matches based on explicit match status
  if (
    ["completed", "complete", "finished", "result"].includes(statusText) ||
    statusText.includes("complete") ||
    statusText.includes(" won") ||
    statusText.includes("draw") ||
    statusText.includes("abandon") ||
    statusText.includes("no result") ||
    statusText.includes("match over")
  ) {
    return "Completed";
  }

  // Live matches (takes priority over "Complete" in title unless status is completed)
  if (
    statusText.includes("live") ||
    statusText.includes("innings") ||
    statusText.includes("batting") ||
    statusText.includes("opt to") ||
    statusText.includes("need ") ||
    statusText.includes("require") ||
    statusText.includes("trail by") ||
    statusText.includes("lead by") ||
    /\b(stumps|tea|lunch|drinks|innings break)\b/.test(statusText)
  ) {
    return "Live";
  }

  // Fallback completed check from title when status is not explicitly Live/Completed
  if (
    titleText.includes(" won") ||
    titleText.includes("draw") ||
    titleText.includes("abandon") ||
    titleText.includes("no result") ||
    titleText.includes("match over") ||
    titleText.includes("complete")
  ) {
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

const completedCardCache = new Map();

function normalizeTeamToken(value = "") {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeTeamLookupKey(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const TEAM_IDENTITY_REGISTRY = [
  // ===== INTERNATIONAL TEAMS IN / SUPPORTED BY FEED =====
  { canonicalName: "India", shortCode: "IND", aliases: ["India", "India Men", "IND"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },
  { canonicalName: "India Women", shortCode: "INDW", aliases: ["India Women", "India W", "INDW", "IND W"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },
  { canonicalName: "India A", shortCode: "INDA", aliases: ["India A", "INDA", "IND A"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },
  { canonicalName: "India U19", shortCode: "INDU19", aliases: ["India U19", "India Under 19", "INDU19"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },
  { canonicalName: "India Women U19", shortCode: "INDWU19", aliases: ["India Women U19", "India U19 Women", "India Women Under 19", "INDWU19"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },
  { canonicalName: "India A Women", shortCode: "INDWA", aliases: ["India A Women", "India Women A", "INDWA"], category: "international", countryCode: "in", assetPath: "assets/flags/in.svg", strictShortMatch: true },

  { canonicalName: "Australia", shortCode: "AUS", aliases: ["Australia", "Australia Men", "AUS"], category: "international", countryCode: "au", assetPath: "assets/flags/au.svg", strictShortMatch: true },
  { canonicalName: "Australia Women", shortCode: "AUSW", aliases: ["Australia Women", "Australia W", "AUSW", "AUS W"], category: "international", countryCode: "au", assetPath: "assets/flags/au.svg", strictShortMatch: true },
  { canonicalName: "Australia A", shortCode: "AUSA", aliases: ["Australia A", "AUSA", "AUS A"], category: "international", countryCode: "au", assetPath: "assets/flags/au.svg", strictShortMatch: true },
  { canonicalName: "Australia U19", shortCode: "AUSU19", aliases: ["Australia U19", "Australia Under 19", "AUSU19"], category: "international", countryCode: "au", assetPath: "assets/flags/au.svg", strictShortMatch: true },

  { canonicalName: "England", shortCode: "ENG", aliases: ["England", "England Men", "ENG"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },
  { canonicalName: "England Women", shortCode: "ENGW", aliases: ["England Women", "England W", "ENGW", "ENG W"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },
  { canonicalName: "England Lions", shortCode: "ENGA", aliases: ["England Lions", "England A", "ENGA", "ENG A"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },
  { canonicalName: "England U19", shortCode: "ENGU19", aliases: ["England U19", "England Under 19", "ENGU19"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },
  { canonicalName: "England Women U19", shortCode: "ENGWU19", aliases: ["England Women U19", "England U19 Women", "England Women Under 19", "ENGWU19"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },
  { canonicalName: "England A Women", shortCode: "ENGAW", aliases: ["England A Women", "England Women A", "ENGAW"], category: "international", countryCode: "gb-eng", assetPath: "assets/flags/gb-eng.svg", strictShortMatch: true },

  { canonicalName: "South Africa", shortCode: "RSA", aliases: ["South Africa", "South Africa Men", "RSA", "SA"], category: "international", countryCode: "za", assetPath: "assets/flags/za.svg", strictShortMatch: true },
  { canonicalName: "South Africa Women", shortCode: "RSAW", aliases: ["South Africa Women", "South Africa W", "RSAW", "SAW"], category: "international", countryCode: "za", assetPath: "assets/flags/za.svg", strictShortMatch: true },
  { canonicalName: "South Africa A", shortCode: "RSAA", aliases: ["South Africa A", "SA A", "RSA A", "RSAA"], category: "international", countryCode: "za", assetPath: "assets/flags/za.svg", strictShortMatch: true },
  { canonicalName: "South Africa U19", shortCode: "RSAU19", aliases: ["South Africa U19", "RSAU19"], category: "international", countryCode: "za", assetPath: "assets/flags/za.svg", strictShortMatch: true },

  { canonicalName: "Bangladesh", shortCode: "BAN", aliases: ["Bangladesh", "BAN"], category: "international", countryCode: "bd", assetPath: "assets/flags/bd.svg", strictShortMatch: true },
  { canonicalName: "Bangladesh Women", shortCode: "BANW", aliases: ["Bangladesh Women", "Bangladesh W", "BANW"], category: "international", countryCode: "bd", assetPath: "assets/flags/bd.svg", strictShortMatch: true },
  { canonicalName: "Bangladesh A", shortCode: "BANA", aliases: ["Bangladesh A", "BANA", "BAN A"], category: "international", countryCode: "bd", assetPath: "assets/flags/bd.svg", strictShortMatch: true },

  { canonicalName: "Pakistan", shortCode: "PAK", aliases: ["Pakistan", "PAK"], category: "international", countryCode: "pk", assetPath: "assets/flags/pk.svg", strictShortMatch: true },
  { canonicalName: "Pakistan Women", shortCode: "PAKW", aliases: ["Pakistan Women", "Pakistan W", "PAKW"], category: "international", countryCode: "pk", assetPath: "assets/flags/pk.svg", strictShortMatch: true },
  { canonicalName: "Pakistan A", shortCode: "PAKA", aliases: ["Pakistan A", "Pakistan Shaheens", "PAKA", "PAK A"], category: "international", countryCode: "pk", assetPath: "assets/flags/pk.svg", strictShortMatch: true },

  { canonicalName: "New Zealand", shortCode: "NZ", aliases: ["New Zealand", "NZ", "NZL"], category: "international", countryCode: "nz", assetPath: "assets/flags/nz.svg", strictShortMatch: true },
  { canonicalName: "New Zealand Women", shortCode: "NZW", aliases: ["New Zealand Women", "New Zealand W", "NZW"], category: "international", countryCode: "nz", assetPath: "assets/flags/nz.svg", strictShortMatch: true },
  { canonicalName: "New Zealand A", shortCode: "NZA", aliases: ["New Zealand A", "NZA", "NZ A"], category: "international", countryCode: "nz", assetPath: "assets/flags/nz.svg", strictShortMatch: true },

  { canonicalName: "Sri Lanka", shortCode: "SL", aliases: ["Sri Lanka", "SL", "SRI"], category: "international", countryCode: "lk", assetPath: "assets/flags/lk.svg", strictShortMatch: true },
  { canonicalName: "Sri Lanka Women", shortCode: "SLW", aliases: ["Sri Lanka Women", "Sri Lanka W", "SLW"], category: "international", countryCode: "lk", assetPath: "assets/flags/lk.svg", strictShortMatch: true },
  { canonicalName: "Sri Lanka A", shortCode: "SLA", aliases: ["Sri Lanka A", "SLA", "SL A"], category: "international", countryCode: "lk", assetPath: "assets/flags/lk.svg", strictShortMatch: true },

  { canonicalName: "Afghanistan", shortCode: "AFG", aliases: ["Afghanistan", "AFG"], category: "international", countryCode: "af", assetPath: "assets/flags/af.svg", strictShortMatch: true },
  { canonicalName: "Afghanistan A", shortCode: "AFGA", aliases: ["Afghanistan A", "AFGA", "AFG A"], category: "international", countryCode: "af", assetPath: "assets/flags/af.svg", strictShortMatch: true },

  { canonicalName: "Ireland", shortCode: "IRE", aliases: ["Ireland", "IRE", "IRL"], category: "international", countryCode: "ie", assetPath: "assets/flags/ie.svg", strictShortMatch: true },
  { canonicalName: "Ireland Women", shortCode: "IREW", aliases: ["Ireland Women", "Ireland W", "IREW"], category: "international", countryCode: "ie", assetPath: "assets/flags/ie.svg", strictShortMatch: true },
  { canonicalName: "Ireland Wolves", shortCode: "IREA", aliases: ["Ireland Wolves", "Ireland A", "IREA"], category: "international", countryCode: "ie", assetPath: "assets/flags/ie.svg", strictShortMatch: true },

  { canonicalName: "Zimbabwe", shortCode: "ZIM", aliases: ["Zimbabwe", "ZIM"], category: "international", countryCode: "zw", assetPath: "assets/flags/zw.svg", strictShortMatch: true },
  { canonicalName: "Zimbabwe Women", shortCode: "ZIMW", aliases: ["Zimbabwe Women", "Zimbabwe W", "ZIMW"], category: "international", countryCode: "zw", assetPath: "assets/flags/zw.svg", strictShortMatch: true },
  { canonicalName: "Zimbabwe A", shortCode: "ZIMA", aliases: ["Zimbabwe A", "ZIMA"], category: "international", countryCode: "zw", assetPath: "assets/flags/zw.svg", strictShortMatch: true },

  { canonicalName: "West Indies", shortCode: "WI", aliases: ["West Indies", "Windies", "WI"], category: "international", countryCode: "", assetPath: "", strictShortMatch: true },
  { canonicalName: "Scotland", shortCode: "SCO", aliases: ["Scotland", "SCO"], category: "international", countryCode: "gb-sct", assetPath: "assets/flags/gb-sct.svg", strictShortMatch: true },
  { canonicalName: "Netherlands", shortCode: "NED", aliases: ["Netherlands", "The Netherlands", "Holland", "NED"], category: "international", countryCode: "nl", assetPath: "assets/flags/nl.svg", strictShortMatch: true },
  { canonicalName: "United States", shortCode: "USA", aliases: ["United States", "United States of America", "USA", "US"], category: "international", countryCode: "us", assetPath: "assets/flags/us.svg", strictShortMatch: true },
  { canonicalName: "United Arab Emirates", shortCode: "UAE", aliases: ["United Arab Emirates", "UAE"], category: "international", countryCode: "ae", assetPath: "assets/flags/ae.svg", strictShortMatch: true },
  { canonicalName: "Nepal", shortCode: "NEP", aliases: ["Nepal", "NEP"], category: "international", countryCode: "np", assetPath: "assets/flags/np.svg", strictShortMatch: true },
  { canonicalName: "Nepal A", shortCode: "NEP A", aliases: ["Nepal A", "NEP A", "NEPA"], category: "international", countryCode: "np", assetPath: "assets/flags/np.svg", strictShortMatch: true },
  { canonicalName: "Namibia", shortCode: "NAM", aliases: ["Namibia", "NAM"], category: "international", countryCode: "na", assetPath: "assets/flags/na.svg", strictShortMatch: true },
  { canonicalName: "Uganda", shortCode: "UGA", aliases: ["Uganda", "UGA"], category: "international", countryCode: "ug", assetPath: "assets/flags/ug.svg", strictShortMatch: true },
  { canonicalName: "Italy", shortCode: "ITA", aliases: ["Italy", "ITA"], category: "international", countryCode: "it", assetPath: "assets/flags/it.svg", strictShortMatch: true },
  { canonicalName: "Bhutan", shortCode: "BTN", aliases: ["Bhutan", "BTN", "BHU"], category: "international", countryCode: "bt", assetPath: "assets/flags/bt.svg", strictShortMatch: true },
  { canonicalName: "Maldives", shortCode: "MDV", aliases: ["Maldives", "MDV"], category: "international", countryCode: "mv", assetPath: "assets/flags/mv.svg", strictShortMatch: true },
  { canonicalName: "Thailand", shortCode: "THAI", aliases: ["Thailand", "THAI", "THA"], category: "international", countryCode: "th", assetPath: "assets/flags/th.svg", strictShortMatch: true },
  { canonicalName: "Bahrain", shortCode: "BHR", aliases: ["Bahrain", "BHR", "BAH"], category: "international", countryCode: "bh", assetPath: "assets/flags/bh.svg", strictShortMatch: true },
  { canonicalName: "Jersey", shortCode: "JER", aliases: ["Jersey", "JER", "JEY"], category: "international", countryCode: "je", assetPath: "assets/flags/je.svg", strictShortMatch: true },
  { canonicalName: "Kuwait", shortCode: "KUW", aliases: ["Kuwait", "KUW", "KWT"], category: "international", countryCode: "kw", assetPath: "assets/flags/kw.svg", strictShortMatch: true },
  { canonicalName: "Canada", shortCode: "CAN", aliases: ["Canada", "CAN"], category: "international", countryCode: "ca", assetPath: "assets/flags/ca.svg", strictShortMatch: true },
  { canonicalName: "Oman", shortCode: "OMN", aliases: ["Oman", "OMN", "OMA"], category: "international", countryCode: "om", assetPath: "assets/flags/om.svg", strictShortMatch: true },
  { canonicalName: "Hong Kong", shortCode: "HK", aliases: ["Hong Kong", "Hong Kong China", "HK", "HKG"], category: "international", countryCode: "hk", assetPath: "assets/flags/hk.svg", strictShortMatch: true },
  { canonicalName: "Papua New Guinea", shortCode: "PNG", aliases: ["Papua New Guinea", "PNG"], category: "international", countryCode: "pg", assetPath: "assets/flags/pg.svg", strictShortMatch: true },
  { canonicalName: "Kenya", shortCode: "KEN", aliases: ["Kenya", "KEN"], category: "international", countryCode: "ke", assetPath: "assets/flags/ke.svg", strictShortMatch: true },
  { canonicalName: "Singapore", shortCode: "SIN", aliases: ["Singapore", "SIN", "SGP"], category: "international", countryCode: "sg", assetPath: "assets/flags/sg.svg", strictShortMatch: true },
  { canonicalName: "Malaysia", shortCode: "MAS", aliases: ["Malaysia", "MAS", "MAL"], category: "international", countryCode: "my", assetPath: "assets/flags/my.svg", strictShortMatch: true },
  { canonicalName: "Guernsey", shortCode: "GGY", aliases: ["Guernsey", "GGY"], category: "international", countryCode: "gg", assetPath: "assets/flags/gg.svg", strictShortMatch: true },
  { canonicalName: "Bermuda", shortCode: "BMU", aliases: ["Bermuda", "BMU", "BER"], category: "international", countryCode: "bm", assetPath: "assets/flags/bm.svg", strictShortMatch: true },

  // ===== VERIFIED FRANCHISE & DOMESTIC TEAMS =====
  // ILT20
  { canonicalName: "Abu Dhabi Knight Riders", shortCode: "ADKR", aliases: ["Abu Dhabi Knight Riders"], category: "franchise", countryCode: "", assetPath: "assets/logos/adkr.svg", strictShortMatch: true },
  { canonicalName: "Gulf Giants", shortCode: "GG", aliases: ["Gulf Giants"], category: "franchise", countryCode: "", assetPath: "assets/logos/gulf-giants.svg", strictShortMatch: false },
  { canonicalName: "MI Emirates", shortCode: "MIE", aliases: ["MI Emirates", "Mumbai Indians Emirates"], category: "franchise", countryCode: "", assetPath: "assets/logos/mi-emirates.svg", strictShortMatch: true },
  { canonicalName: "Sharjah Warriorz", shortCode: "SW", aliases: ["Sharjah Warriorz", "Sharjah Wariorz", "Sharjah Warriors"], category: "franchise", countryCode: "", assetPath: "assets/logos/sharjah-warriorz.png", strictShortMatch: true },

  // BBL / WBBL
  { canonicalName: "Perth Scorchers Women", shortCode: "PRSW", aliases: ["Perth Scorchers Women", "Perth Scorchers W"], category: "franchise", countryCode: "", assetPath: "assets/logos/perth-scorchers.svg", strictShortMatch: true },
  { canonicalName: "Perth Scorchers", shortCode: "PRS", aliases: ["Perth Scorchers"], category: "franchise", countryCode: "", assetPath: "assets/logos/perth-scorchers.svg", strictShortMatch: true },
  { canonicalName: "Brisbane Heat Women", shortCode: "BRHW", aliases: ["Brisbane Heat Women", "Brisbane Heat W"], category: "franchise", countryCode: "", assetPath: "assets/logos/brisbane-heat.svg", strictShortMatch: true },
  { canonicalName: "Brisbane Heat", shortCode: "BRH", aliases: ["Brisbane Heat"], category: "franchise", countryCode: "", assetPath: "assets/logos/brisbane-heat.svg", strictShortMatch: true },
  { canonicalName: "Sydney Sixers Women", shortCode: "SYSW", aliases: ["Sydney Sixers Women", "Sydney Sixers W"], category: "franchise", countryCode: "", assetPath: "assets/logos/sydney-sixers.svg", strictShortMatch: true },
  { canonicalName: "Sydney Sixers", shortCode: "SYS", aliases: ["Sydney Sixers"], category: "franchise", countryCode: "", assetPath: "assets/logos/sydney-sixers.svg", strictShortMatch: true },

  // Australian State Domestic (Sheffield Shield)
  { canonicalName: "New South Wales", shortCode: "NSW", aliases: ["New South Wales", "New South Wales Blues"], category: "domestic", countryCode: "", assetPath: "assets/logos/nsw.png", strictShortMatch: true },
  { canonicalName: "Western Australia", shortCode: "WA", aliases: ["Western Australia", "Western Warriors"], category: "domestic", countryCode: "", assetPath: "assets/logos/western-australia.png", strictShortMatch: true },
  { canonicalName: "Victoria", shortCode: "VIC", aliases: ["Victoria", "Victoria Men"], category: "domestic", countryCode: "", assetPath: "assets/logos/victoria.svg", strictShortMatch: true },
  { canonicalName: "Queensland", shortCode: "QL", aliases: ["Queensland", "Quensland", "Queensland Bulls"], category: "domestic", countryCode: "", assetPath: "assets/logos/queensland.svg", strictShortMatch: true },
  { canonicalName: "South Australia", shortCode: "SAUS", aliases: ["South Australia", "South Australia Redbacks"], category: "domestic", countryCode: "", assetPath: "assets/logos/south-australia.webp", strictShortMatch: true },
  { canonicalName: "Tasmania", shortCode: "TAS", aliases: ["Tasmania", "Tasmanian Tigers"], category: "domestic", countryCode: "", assetPath: "assets/logos/tasmania.png", strictShortMatch: true },

  // South African Domestic
  { canonicalName: "Dolphins", shortCode: "DOL", aliases: ["Dolphins", "Hollywoodbets Dolphins", "KwaZulu-Natal Dolphins"], category: "domestic", countryCode: "", assetPath: "assets/logos/dolphins.svg", strictShortMatch: true },
  { canonicalName: "Warriors", shortCode: "WAR", aliases: ["Warriors", "Wariors", "Eastern Province Warriors"], category: "domestic", countryCode: "", assetPath: "assets/logos/warriors.svg", strictShortMatch: false },
  { canonicalName: "Lions", shortCode: "LIONS", aliases: ["Lions", "DP World Lions", "Highveld Lions"], category: "domestic", countryCode: "", assetPath: "assets/logos/lions-sa.jpg", strictShortMatch: false },

  // Indian State Domestic (Syed Mushtaq Ali Trophy / Ranji)
  { canonicalName: "Mumbai", shortCode: "MUM", aliases: ["Mumbai", "Mumbai Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/mumbai.svg", strictShortMatch: false },
  { canonicalName: "Delhi", shortCode: "DEL", aliases: ["Delhi", "Delhi Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/delhi.png", strictShortMatch: false },
  { canonicalName: "Punjab", shortCode: "PUN", aliases: ["Punjab", "Punjab Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/punjab.png", strictShortMatch: false },
  { canonicalName: "Baroda", shortCode: "BRD", aliases: ["Baroda", "Baroda Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/baroda.png", strictShortMatch: true },
  { canonicalName: "Vidarbha", shortCode: "VID", aliases: ["Vidarbha", "Vidarbha Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/vidarbha.png", strictShortMatch: true },
  { canonicalName: "Andhra", shortCode: "AP", aliases: ["Andhra", "Andhra Pradesh", "Andhra Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/andhra.png", strictShortMatch: false },
  { canonicalName: "Rajasthan", shortCode: "RAJ", aliases: ["Rajasthan", "Rajasthan Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/rajasthan.gif", strictShortMatch: false },
  { canonicalName: "Kerala", shortCode: "KER", aliases: ["Kerala", "Kerala Cricket Team"], category: "domestic", countryCode: "", assetPath: "assets/logos/kerala.png", strictShortMatch: true }
];

const TEAM_BY_NORMALIZED_NAME = new Map();
const TEAM_BY_STRICT_CODE = new Map();
const AMBIGUOUS_CODES = new Set();

TEAM_IDENTITY_REGISTRY.forEach(entry => {
  const names = [entry.canonicalName, ...(entry.aliases || [])];
  names.forEach(alias => {
    const key = normalizeTeamLookupKey(alias);
    if (key && !TEAM_BY_NORMALIZED_NAME.has(key)) {
      TEAM_BY_NORMALIZED_NAME.set(key, entry);
    }
    const compact = normalizeTeamToken(alias);
    if (compact && !TEAM_BY_NORMALIZED_NAME.has(compact)) {
      TEAM_BY_NORMALIZED_NAME.set(compact, entry);
    }
  });

  if (entry.strictShortMatch) {
    const codeKey = normalizeTeamToken(entry.shortCode);
    if (codeKey) {
      if (TEAM_BY_STRICT_CODE.has(codeKey) && TEAM_BY_STRICT_CODE.get(codeKey) !== entry) {
        AMBIGUOUS_CODES.add(codeKey);
        TEAM_BY_STRICT_CODE.delete(codeKey);
      } else if (!AMBIGUOUS_CODES.has(codeKey)) {
        TEAM_BY_STRICT_CODE.set(codeKey, entry);
      }
    }
  }
});

const resolvedTeamIdentityCache = new Map();

function isValidTeamImageUrl(url) {
  const clean = String(url || "").trim();
  if (!clean) return false;
  return /^(?:https?:\/\/|\/|assets\/)/i.test(clean);
}

function getTeamShortName(name = "", teamDetail = {}) {
  const explicitShort = String(teamDetail?.short_name || "").trim();
  if (explicitShort) return explicitShort.toUpperCase();

  const nameLookup = TEAM_BY_NORMALIZED_NAME.get(normalizeTeamLookupKey(name)) ||
    TEAM_BY_NORMALIZED_NAME.get(normalizeTeamToken(name));
  if (nameLookup?.shortCode) return nameLookup.shortCode.toUpperCase();

  const words = String(name)
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "TM";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map(word => word[0]).join("").slice(0, 5).toUpperCase();
}

function getTeamBadgeText(name = "", teamDetail = {}) {
  return getTeamShortName(name, teamDetail).slice(0, 5);
}

function resolveTeamIdentity(teamName = "", teamDetail = {}) {
  const rawName = String(teamName || teamDetail?.name || "").trim();
  const rawShort = String(teamDetail?.short_name || "").trim();
  const apiLogo = isValidTeamImageUrl(teamDetail?.logo) ? String(teamDetail.logo).trim() : "";
  const cacheKey = `${normalizeTeamLookupKey(rawName)}|${normalizeTeamToken(rawShort)}|${apiLogo}`;

  let base = resolvedTeamIdentityCache.get(cacheKey);
  if (!base) {
    const nameKey = normalizeTeamLookupKey(rawName);
    const compactNameKey = normalizeTeamToken(rawName);
    const shortKey = normalizeTeamToken(rawShort);

    let entry = TEAM_BY_NORMALIZED_NAME.get(nameKey) || TEAM_BY_NORMALIZED_NAME.get(compactNameKey) || null;
    if (!entry && (!rawName || compactNameKey === shortKey)) {
      entry = TEAM_BY_STRICT_CODE.get(shortKey) || TEAM_BY_NORMALIZED_NAME.get(shortKey) || null;
    }

    const displayName = entry?.canonicalName || rawName || rawShort || "Team";
    const shortName = rawShort ? rawShort.toUpperCase() : (entry?.shortCode || getTeamShortName(displayName, teamDetail));
    const badgeText = shortName.slice(0, 5);
    const localAssetPath = entry?.assetPath || "";
    const localAssetKind = localAssetPath ? (entry?.category === "international" ? "flag" : "logo") : "";

    base = {
      key: normalizeTeamToken(entry?.canonicalName || rawName || shortName) || "team",
      displayName,
      shortName,
      badgeText,
      category: entry?.category || "unknown",
      countryCode: entry?.countryCode || "",
      apiLogo,
      localAssetPath,
      localAssetKind,
      matchedRegistry: Boolean(entry)
    };
    resolvedTeamIdentityCache.set(cacheKey, base);
  }

  // Resolution priority: 1) API logo (if not failed), 2) Verified local flag/logo (if not failed), 3) Initials fallback
  let src = "";
  let assetKind = "initials";
  let localFallback = "";
  let localKind = "";

  if (base.apiLogo && !failedLogoUrlCache.has(base.apiLogo)) {
    src = base.apiLogo;
    assetKind = "logo";
    if (base.localAssetPath && !failedLogoUrlCache.has(base.localAssetPath)) {
      localFallback = base.localAssetPath;
      localKind = base.localAssetKind;
    }
  } else if (base.localAssetPath && !failedLogoUrlCache.has(base.localAssetPath)) {
    src = base.localAssetPath;
    assetKind = base.localAssetKind;
  }

  return {
    ...base,
    src,
    assetKind,
    localFallback,
    localKind
  };
}

function renderTeamLogoMarkup(teamName = "", teamDetail = {}, options = {}) {
  const { size = "md", extraClass = "", decorative = false } = options;
  const identity = resolveTeamIdentity(teamName, teamDetail);
  const sizeClass = size && size !== "md" ? ` team-logo--${size}` : "";
  const extra = extraClass ? ` ${extraClass}` : "";

  if (identity.src) {
    const kindClass = identity.assetKind === "flag" ? " is-flag" : " is-crest";
    const altText = decorative
      ? ""
      : `${identity.displayName} ${identity.assetKind === "flag" ? "flag" : "logo"}`;
    const backupAttrs = identity.localFallback
      ? ` data-local-fallback="${escapeHTML(identity.localFallback)}" data-local-kind="${escapeHTML(identity.localKind)}"`
      : "";
    return `<img class="team-logo${sizeClass}${kindClass}${extra}" src="${escapeHTML(identity.src)}" alt="${escapeHTML(altText)}" loading="eager" decoding="async" referrerpolicy="no-referrer" data-fallback="${escapeHTML(identity.badgeText)}"${backupAttrs}${decorative ? ' aria-hidden="true"' : ""}>`;
  }

  const labelAttr = decorative
    ? 'aria-hidden="true"'
    : `aria-label="${escapeHTML(identity.displayName)}"`;
  return `<span class="team-logo${sizeClass} is-initials${extra}" ${labelAttr}>${escapeHTML(identity.badgeText)}</span>`;
}

function parseMatchHeaderMeta(match = {}) {
  const title = String(match.title || "").trim();
  const series = String(match.series || match.series_name || "").trim();

  const vsComma = title.match(/^.+?\svs\s.+?,\s*(.+?)(?:\s*[-–|]\s*(.+))?$/i);
  if (vsComma) {
    const matchInfo = vsComma[1].trim();
    return series ? `${series} · ${matchInfo}` : matchInfo;
  }

  const fmtMatch = title.match(/^(T20I|T20|ODI|Test)(?=[A-Z])/);
  if (fmtMatch) {
    return series ? `${series} · ${fmtMatch[1]}` : `${fmtMatch[1]} Match`;
  }

  return series || "Cricket Match";
}

function extractSeriesLabel(match = {}) {
  const explicitSeries = String(match.series || match.series_name || "").trim();
  if (explicitSeries) return explicitSeries;

  const title = String(match.title || "").trim();
  const vsComma = title.match(/^.+?\svs\s.+?,\s*(.+?)(?:\s*[-–|]\s*(?:Live|Complete|Completed|Upcoming|Finished))?$/i);
  if (vsComma) {
    let detail = vsComma[1].replace(/\s*[-–|]\s*.*$/, "").trim();
    if (/super league/i.test(detail)) return "Super League";
    if (/super\s*16/i.test(detail)) return "Super 16";
    const groupMatch = detail.match(/\b(Group\s+[A-Z0-9]+)\b/i);
    if (groupMatch) return groupMatch[1];
    if (/unofficial\s*odi|unoficial\s*odi/i.test(detail)) return "Unofficial ODI Series";
    if (/unofficial\s*t20i|unoficial\s*t20i/i.test(detail)) return "Unofficial T20I Series";
    if (/chal+enger/i.test(detail)) return "Challenger Series";
    detail = detail.replace(/^\d+(?:st|nd|rd|th)\s+match(?:\s*,\s*)?/i, "").trim();
    if (/\bT20I\b/i.test(detail)) return "T20I Fixtures";
    if (/\bODI\b/i.test(detail)) return "ODI Fixtures";
    if (/\bTest\b/i.test(detail)) return "Test Matches";
    if (detail) return detail;
    return "Bilateral & League Fixtures";
  }

  const fmtMatch = title.match(/^(T20I|T20|ODI|Test)(?=[A-Z])/);
  if (fmtMatch) {
    return `${fmtMatch[1]} Matches`;
  }

  if (/\bT20I\b/i.test(title)) return "T20I Fixtures";
  if (/\bODI\b/i.test(title)) return "ODI Fixtures";
  if (/\bTest\b/i.test(title)) return "Test Matches";
  if (/\bT20\b/i.test(title)) return "T20 Fixtures";
  return "Bilateral & League Fixtures";
}

function formatParsedScoreBlock(raw = "") {
  const text = String(raw || "").trim();
  if (!text) return null;

  const singleInnings = text.match(/^(\d+(?:-\d+)?)\s*\(([^)]+)\)$/);
  if (singleInnings) {
    return {
      score: singleInnings[1].replace("-", "/"),
      overs: `${singleInnings[2].trim()} ov`
    };
  }

  return {
    score: text.replace(/(\d+)-(\d+)/g, "$1/$2").replace(/\s+d\b/gi, "d"),
    overs: ""
  };
}

function parseCompletedTitle(match = {}) {
  const title = String(match.title || "").trim();
  const teamDetails = Array.isArray(match.team_details) ? match.team_details : [];
  const shorts = teamDetails.map(t => String(t?.short_name || "").trim()).filter(Boolean);

  let rest = title;
  const fmtMatch = rest.match(/^(T20I|T20|ODI|Test)(?=[A-Z])/);
  if (fmtMatch) {
    rest = rest.slice(fmtMatch[0].length);
  }

  if (shorts.length >= 2) {
    const escaped = shorts.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pairPattern = new RegExp(
      `^(${escaped[0]}|${escaped[1]})(.+?)(${escaped[0]}|${escaped[1]})(.+?)(?=(?:[A-Z][a-z]|Match\\b))(.*)$`
    );
    const matched = rest.match(pairPattern);
    if (matched) {
      const scoreByShort = {};
      scoreByShort[normalizeTeamToken(matched[1])] = formatParsedScoreBlock(matched[2]);
      scoreByShort[normalizeTeamToken(matched[3])] = formatParsedScoreBlock(matched[4]);
      return {
        scoreByShort,
        resultText: matched[5].trim()
      };
    }
  }

  const dashSplit = title.match(/^.+?\s*[-–|]\s*([^–|-]+)$/);
  if (dashSplit) {
    const suffix = dashSplit[1].trim();
    if (/^complete$/i.test(suffix)) {
      return { scoreByShort: null, resultText: "Match completed" };
    }
    return { scoreByShort: null, resultText: suffix };
  }

  return { scoreByShort: null, resultText: "Match completed" };
}

function formatUpcomingTiming(match = {}) {
  const dateText = String(match.date || match.match_date || "").trim();
  const startTime = String(match.start_time || "").trim();
  const cleanTime = startTime
    ? startTime.split(",").map(part => part.trim()).filter(Boolean).join(" · ")
    : "";

  if (dateText && cleanTime) return `${dateText} · ${cleanTime}`;
  if (dateText) return dateText;
  if (cleanTime) return cleanTime;
  return "Schedule to be announced";
}

function findTeamIndexForInnings(inningsTeam, teams, teamDetails) {
  const target = normalizeTeamToken(inningsTeam);
  if (!target) return -1;

  for (let i = 0; i < 2; i++) {
    const nameTok = normalizeTeamToken(teams[i] || teamDetails[i]?.name || "");
    const shortTok = normalizeTeamToken(teamDetails[i]?.short_name || "");
    if ((nameTok && nameTok === target) || (shortTok && shortTok === target)) {
      return i;
    }
  }

  for (let i = 0; i < 2; i++) {
    const nameTok = normalizeTeamToken(teams[i] || teamDetails[i]?.name || "");
    if (nameTok && (nameTok.includes(target) || target.includes(nameTok))) {
      return i;
    }
  }

  return -1;
}

function buildInningsScoreData(match, data) {
  const teams = Array.isArray(data.teams) && data.teams.length >= 2
    ? data.teams
    : (Array.isArray(match?.teams) ? match.teams : []);
  const teamDetails = Array.isArray(data.team_details) && data.team_details.length >= 2
    ? data.team_details
    : (Array.isArray(match?.team_details) ? match.team_details : []);

  const innings = Array.isArray(data.innings) ? data.innings : [];
  const orderedInnings = [...innings].sort(
    (a, b) => Number(a.innings || 0) - Number(b.innings || 0)
  );

  const hasCurrentScore = Boolean(
    data.current_score &&
    (data.current_score.runs !== undefined ||
      data.current_score.wickets !== undefined ||
      data.current_score.team)
  );

  if (!orderedInnings.length && !hasCurrentScore) {
    return null;
  }

  const inningsList = orderedInnings.length ? orderedInnings : [data.current_score];
  const teamScores = [null, null];
  let currentInningsTeamIndex = -1;

  inningsList.forEach((inn, idx) => {
    let teamIdx = findTeamIndexForInnings(inn.team, teams, teamDetails);
    if (teamIdx < 0 && teamScores[idx] === null && idx < 2) {
      teamIdx = idx;
    }
    if (teamIdx >= 0 && teamIdx < 2) {
      const scoreText = inn.wickets !== undefined && inn.wickets !== null
        ? `${inn.runs ?? "—"}/${inn.wickets}`
        : `${inn.runs ?? "—"}`;
      const oversText = inn.overs !== undefined && inn.overs !== null
        ? `${inn.overs} ov`
        : "";
      const entry = {
        score: scoreText,
        overs: oversText,
        runRate: inn.run_rate ?? null,
        inningsNumber: Number(inn.innings || idx + 1)
      };

      if (!teamScores[teamIdx]) {
        teamScores[teamIdx] = entry;
      } else {
        teamScores[teamIdx] = {
          score: `${teamScores[teamIdx].score} & ${entry.score}`,
          overs: entry.overs || teamScores[teamIdx].overs,
          runRate: entry.runRate ?? teamScores[teamIdx].runRate,
          inningsNumber: entry.inningsNumber
        };
      }

      if (idx === inningsList.length - 1) {
        currentInningsTeamIndex = teamIdx;
      }
    }
  });

  const latest = inningsList[inningsList.length - 1] || {};
  const statusText = String(data.status || "").trim();
  const isChase = /\b(need|require|trail by|lead by)\b/i.test(statusText);

  return {
    teamScores,
    currentInningsTeamIndex,
    runRate: latest.run_rate ?? data.run_rate ?? null,
    statusText,
    isChase
  };
}

function renderTeamRow(teamName, teamDetail = {}, scoreObj = null, options = {}) {
  const { isBatting = false, emptyLabel = "" } = options;
  const identity = resolveTeamIdentity(teamName, teamDetail);
  const fullName = identity.displayName;
  const shortName = identity.shortName;
  const showSubtitle = Boolean(fullName && normalizeTeamToken(fullName) !== normalizeTeamToken(shortName));

  return `
    <div class="team-row ${isBatting ? "is-batting" : ""}">
      ${renderTeamLogoMarkup(fullName, teamDetail, { size: "md" })}
      <div class="team-label-wrap">
        <span class="team-name" title="${escapeHTML(fullName)}">${escapeHTML(shortName)}</span>
        ${showSubtitle ? `<span class="team-full-sub" title="${escapeHTML(fullName)}">${escapeHTML(fullName)}</span>` : ""}
      </div>
      <div class="team-score-col">
        ${scoreObj
          ? `<strong class="team-score">${escapeHTML(scoreObj.score)}</strong>${scoreObj.overs ? `<span class="team-overs">(${escapeHTML(scoreObj.overs)})</span>` : ""}`
          : (emptyLabel ? `<span class="team-score-empty">${escapeHTML(emptyLabel)}</span>` : "")}
        ${isBatting ? '<span class="batting-marker" aria-label="Batting">*</span>' : ""}
      </div>
    </div>`;
}

function renderMatchTeamsMarkup(match, kind, liveScoreData = null, completedData = null) {
  const teams = Array.isArray(match.teams) ? match.teams : [];
  const teamDetails = Array.isArray(match.team_details) ? match.team_details : [];
  const hasTeams = teams.length >= 2 || teamDetails.length >= 2;

  if (!hasTeams) {
    const fallbackTitle = String(match.title || "Match details").replace(/\s*[-–|]\s*(Live|Upcoming|Finished|Completed)\s*$/i, "");
    return `<div class="match-title-fallback">${escapeHTML(fallbackTitle)}</div>`;
  }

  const firstName = teams[0] || teamDetails[0]?.name || "Team 1";
  const secondName = teams[1] || teamDetails[1]?.name || "Team 2";

  if (kind === "Live") {
    const scoreData = liveScoreData;
    const t0Score = scoreData?.teamScores?.[0] || null;
    const t1Score = scoreData?.teamScores?.[1] || null;
    const pendingText = scoreData === undefined ? "Loading..." : (scoreData ? "Yet to bat" : "—");
    const isT0Batting = scoreData?.currentInningsTeamIndex === 0;
    const isT1Batting = scoreData?.currentInningsTeamIndex === 1;

    return [
      renderTeamRow(firstName, teamDetails[0], t0Score, {
        isBatting: isT0Batting,
        emptyLabel: pendingText
      }),
      renderTeamRow(secondName, teamDetails[1], t1Score, {
        isBatting: isT1Batting,
        emptyLabel: pendingText
      })
    ].join("");
  }

  if (kind === "Completed") {
    const detailScores = completedData?.teamScores || null;
    const parsed = parseCompletedTitle(match);
    const short0 = normalizeTeamToken(teamDetails[0]?.short_name || "");
    const short1 = normalizeTeamToken(teamDetails[1]?.short_name || "");
    const t0Score = detailScores?.[0] || (parsed.scoreByShort && short0 ? parsed.scoreByShort[short0] : null);
    const t1Score = detailScores?.[1] || (parsed.scoreByShort && short1 ? parsed.scoreByShort[short1] : null);

    return [
      renderTeamRow(firstName, teamDetails[0], t0Score),
      renderTeamRow(secondName, teamDetails[1], t1Score)
    ].join("");
  }

  return [
    renderTeamRow(firstName, teamDetails[0], null),
    renderTeamRow(secondName, teamDetails[1], null)
  ].join("");
}

function renderMatchFooterMarkup(match, kind, liveScoreData = null, completedData = null) {
  if (kind === "Live") {
    let statusHtml = '<span class="match-status-note">Loading live score...</span>';
    if (liveScoreData === null) {
      statusHtml = '<span class="match-status-note">Live score awaiting first delivery</span>';
    } else if (liveScoreData && liveScoreData.unavailable) {
      statusHtml = '<span class="match-status-note">Live score temporarily unavailable</span>';
    } else if (liveScoreData) {
      const parts = [];
      if (liveScoreData.statusText) {
        parts.push(liveScoreData.statusText);
      }
      if (liveScoreData.runRate !== null && liveScoreData.runRate !== undefined && liveScoreData.runRate !== "") {
        parts.push(`CRR ${liveScoreData.runRate}`);
      }
      const noteText = parts.join(" · ") || "Match in progress";
      const noteClass = liveScoreData.isChase ? "match-status-note is-chase" : "match-status-note is-live-note";
      statusHtml = `<span class="${noteClass}">${escapeHTML(noteText)}</span>`;
    }

    return `${statusHtml}<span class="card-chevron" aria-hidden="true">›</span>`;
  }

  if (kind === "Completed") {
    const parsed = parseCompletedTitle(match);
    const resultText = completedData?.statusText || parsed.resultText || "Match completed";
    return `<span class="match-status-note is-result-note">${escapeHTML(resultText)}</span><span class="card-chevron" aria-hidden="true">›</span>`;
  }

  const timingText = formatUpcomingTiming(match);
  return `<span class="match-status-note is-upcoming-note">${escapeHTML(timingText)}</span><span class="card-chevron" aria-hidden="true">›</span>`;
}

function getLoadingSkeletonMarkup(count = 4) {
  return Array.from({ length: count }, () => '<div class="loading-skeleton" aria-hidden="true"></div>').join("");
}

function updateMatchTabsUI(filterValue) {
  const tabsWrap = document.querySelector(".match-tabs");
  const buttons = [...document.querySelectorAll(".match-tabs [data-filter]")];
  let activeIndex = 0;

  buttons.forEach((button, index) => {
    const isActive = button.dataset.filter === filterValue;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
    if (isActive) activeIndex = index;
  });

  if (tabsWrap) {
    tabsWrap.style.setProperty("--tab-index", String(activeIndex));
  }
}

function matchesSearchQuery(match = {}) {
  if (!searchQuery) return true;
  const teams = Array.isArray(match.teams) ? match.teams : [];
  const teamDetails = Array.isArray(match.team_details) ? match.team_details : [];
  const shortNames = teamDetails.map(detail => detail?.short_name || "");
  const searchableText = [
    match.title,
    match.status,
    match.series,
    match.series_name,
    extractSeriesLabel(match),
    ...teams,
    ...shortNames
  ].join(" ").toLowerCase();
  return searchableText.includes(searchQuery);
}

function renderMatchCardMarkup(match) {
  const key = String(match.id);
  const kind = getMatchKind(match.status, match.title);
  const headerMeta = parseMatchHeaderMeta(match);
  const liveScoreData = kind === "Live" ? (matchCardScoreCache.has(key) ? matchCardScoreCache.get(key) : undefined) : null;
  const completedData = kind === "Completed" ? (completedCardCache.get(key) || null) : null;
  const kindLabel = kind === "Completed" ? "Finished" : kind;
  const kindClass = kind === "Live" ? "live-label" : kind === "Completed" ? "completed-label" : "upcoming-label";

  return `
    <article class="match-card match-card-${kind.toLowerCase()}" data-match-id="${Number(match.id)}" tabindex="0">
      <div class="match-top">
        <span class="match-heading" title="${escapeHTML(headerMeta)}">${escapeHTML(headerMeta)}</span>
      </div>
      <div class="match-card-body">
        <div class="teams match-teams-rows" data-match-teams="${Number(match.id)}">
          ${renderMatchTeamsMarkup(match, kind, liveScoreData, completedData)}
        </div>
        <div class="match-status-divider" aria-hidden="true"></div>
        <div class="match-right-status">
          <span class="match-kind-label ${kindClass}">${escapeHTML(kindLabel)}</span>
        </div>
      </div>
      <div class="match-bottom match-footer-strip" data-match-footer="${Number(match.id)}">
        ${renderMatchFooterMarkup(match, kind, liveScoreData, completedData)}
      </div>
    </article>`;
}

function bindMatchCards(container) {
  if (!container) return;
  container.querySelectorAll(".match-card").forEach(card => {
    card.addEventListener("click", () => openMatch(card.dataset.matchId));
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMatch(card.dataset.matchId);
      }
    });
  });
}

function queueVisibleLiveCardFetches(matches = []) {
  matches.forEach(match => {
    const kind = getMatchKind(match.status, match.title);
    const hasTeams = Array.isArray(match.teams) && match.teams.length >= 2;
    const hasTeamDetails = Array.isArray(match.team_details) && match.team_details.length >= 2;
    const needsTeamFallback = !hasTeams && !hasTeamDetails;
    if (kind === "Live" || needsTeamFallback) {
      loadMatchCardScore(match.id);
    }
  });
}

function renderFeaturedBoardMarkup(match, kind, liveScoreData = undefined, completedData = null) {
  const teams = Array.isArray(match.teams) ? match.teams : [];
  const teamDetails = Array.isArray(match.team_details) ? match.team_details : [];
  const firstFull = teams[0] || teamDetails[0]?.name || "Team 1";
  const secondFull = teams[1] || teamDetails[1]?.name || "Team 2";
  const firstShort = getTeamShortName(firstFull, teamDetails[0]);
  const secondShort = getTeamShortName(secondFull, teamDetails[1]);
  const parsedCompleted = kind === "Completed" ? parseCompletedTitle(match) : null;

  const resolveScore = idx => {
    if (kind === "Live") {
      return liveScoreData?.teamScores?.[idx] || null;
    }
    if (kind === "Completed") {
      const shortTok = normalizeTeamToken(teamDetails[idx]?.short_name || "");
      return completedData?.teamScores?.[idx] ||
        (parsedCompleted?.scoreByShort && shortTok ? parsedCompleted.scoreByShort[shortTok] : null);
    }
    return null;
  };

  const renderSide = (idx, fullName, shortName, sideClass) => {
    const detail = teamDetails[idx] || {};
    const identity = resolveTeamIdentity(fullName, detail);
    const score = resolveScore(idx);
    const emptyText = kind === "Live"
      ? (liveScoreData === undefined ? "Loading..." : (liveScoreData ? "Yet to bat" : "—"))
      : (kind === "Upcoming" ? "Scheduled" : "—");

    return `
      <div class="featured-team-col ${sideClass}">
        <div class="featured-team-id">
          ${renderTeamLogoMarkup(identity.displayName, detail, { size: "md" })}
          <span class="featured-team-short">${escapeHTML(identity.shortName)}</span>
        </div>
        <span class="featured-team-fullname" title="${escapeHTML(identity.displayName)}">${escapeHTML(identity.displayName)}</span>
        ${score
          ? `<div class="featured-score-line">
              <strong class="featured-score-num">${escapeHTML(score.score)}</strong>
              ${score.overs ? `<span class="featured-score-overs">(${escapeHTML(score.overs)})</span>` : ""}
            </div>`
          : `<span class="featured-score-empty">${escapeHTML(emptyText)}</span>`}
      </div>`;
  };

  return `
    ${renderSide(0, firstFull, firstShort, "is-left")}
    <div class="featured-vs" aria-hidden="true">vs</div>
    ${renderSide(1, secondFull, secondShort, "is-right")}`;
}

function getFeaturedFooterNoteText(match, kind, liveScoreData = undefined, completedData = null) {
  if (kind === "Live") {
    if (liveScoreData && !liveScoreData.unavailable) {
      const parts = [];
      if (liveScoreData.statusText) parts.push(liveScoreData.statusText);
      if (liveScoreData.runRate !== null && liveScoreData.runRate !== undefined && liveScoreData.runRate !== "") {
        parts.push(`CRR ${liveScoreData.runRate}`);
      }
      return parts.join(" · ") || "Match in progress";
    }
    return String(match.status || "Live match in progress");
  }
  if (kind === "Completed") {
    const parsed = parseCompletedTitle(match);
    return completedData?.statusText || parsed.resultText || "Match completed";
  }
  return formatUpcomingTiming(match);
}

function getSeriesGroups(matches = []) {
  const groups = new Map();
  matches.forEach(match => {
    const label = extractSeriesLabel(match);
    if (!groups.has(label)) {
      groups.set(label, { label, matches: [], liveCount: 0 });
    }
    const group = groups.get(label);
    group.matches.push(match);
    if (getMatchKind(match.status, match.title) === "Live") {
      group.liveCount += 1;
    }
  });

  return [...groups.values()].sort((a, b) => {
    if (b.liveCount !== a.liveCount) return b.liveCount - a.liveCount;
    return b.matches.length - a.matches.length;
  });
}

function renderHomeDashboard() {
  if (!homeDashboard) return;

  if (isLoadingMatches && !allMatches.length) {
    homeDashboard.innerHTML = `
      <div class="home-featured-skeleton loading-skeleton" aria-hidden="true"></div>
      <div class="match-list">
        ${getLoadingSkeletonMarkup(4)}
      </div>`;
    return;
  }

  const matchingList = allMatches.filter(matchesSearchQuery);
  if (!matchingList.length) {
    homeDashboard.innerHTML = `<div class="message-card">${searchQuery ? "No matches match your search query." : "No matches are currently available."}</div>`;
    return;
  }

  const liveMatches = matchingList.filter(m => getMatchKind(m.status, m.title) === "Live");
  const upcomingMatches = matchingList.filter(m => getMatchKind(m.status, m.title) === "Upcoming");
  const completedMatches = matchingList.filter(m => getMatchKind(m.status, m.title) === "Completed");

  const featuredMatch = liveMatches[0] || upcomingMatches[0] || completedMatches[0];
  const featuredKey = String(featuredMatch.id);
  const featuredKind = getMatchKind(featuredMatch.status, featuredMatch.title);
  const featuredLiveData = featuredKind === "Live"
    ? (matchCardScoreCache.has(featuredKey) ? matchCardScoreCache.get(featuredKey) : undefined)
    : null;
  const featuredCompletedData = featuredKind === "Completed" ? (completedCardCache.get(featuredKey) || null) : null;
  const featuredStatusLabel = featuredKind === "Completed" ? "Finished" : featuredKind;
  const featuredStatusCls = featuredKind === "Live" ? "is-live" : featuredKind === "Completed" ? "is-completed" : "is-upcoming";

  const homeLiveCards = liveMatches.slice(0, 4);
  const homeUpcomingCards = upcomingMatches.slice(0, 4);
  const homeCompletedCards = completedMatches.slice(0, 4);
  const seriesGroups = getSeriesGroups(matchingList).slice(0, 4);

  const visibleNeedScores = [featuredMatch, ...homeLiveCards]
    .filter((m, idx, arr) => m && arr.findIndex(x => String(x.id) === String(m.id)) === idx);

  homeDashboard.innerHTML = `
    <article class="featured-hero-card" data-featured-match-id="${Number(featuredMatch.id)}" tabindex="0" aria-label="Featured match">
      <div class="featured-hero-top">
        <span class="featured-hero-meta">${escapeHTML(parseMatchHeaderMeta(featuredMatch))}</span>
        <span class="featured-hero-status ${featuredStatusCls}">${escapeHTML(featuredStatusLabel)}</span>
      </div>
      <div class="featured-board-strip" id="homeFeaturedBoard">
        ${renderFeaturedBoardMarkup(featuredMatch, featuredKind, featuredLiveData, featuredCompletedData)}
      </div>
      <div class="featured-hero-footer">
        <span class="featured-hero-note" id="homeFeaturedNote">${escapeHTML(getFeaturedFooterNoteText(featuredMatch, featuredKind, featuredLiveData, featuredCompletedData))}</span>
        <span class="featured-hero-cta">Match Centre →</span>
      </div>
    </article>

    ${homeLiveCards.length ? `
      <section class="home-section">
        <div class="section-heading">
          <h2>Live Matches</h2>
          <button type="button" class="section-action-link" data-go-matches="Live">All live (${liveMatches.length}) →</button>
        </div>
        <div class="match-list">
          ${homeLiveCards.map(renderMatchCardMarkup).join("")}
        </div>
      </section>` : ""}

    ${homeUpcomingCards.length ? `
      <section class="home-section">
        <div class="section-heading">
          <h2>Upcoming Fixtures</h2>
          <button type="button" class="section-action-link" data-go-matches="Upcoming">Full schedule (${upcomingMatches.length}) →</button>
        </div>
        <div class="match-list">
          ${homeUpcomingCards.map(renderMatchCardMarkup).join("")}
        </div>
      </section>` : ""}

    ${homeCompletedCards.length ? `
      <section class="home-section">
        <div class="section-heading">
          <h2>Recent Results</h2>
          <button type="button" class="section-action-link" data-go-matches="Completed">All results (${completedMatches.length}) →</button>
        </div>
        <div class="match-list">
          ${homeCompletedCards.map(renderMatchCardMarkup).join("")}
        </div>
      </section>` : ""}

    ${seriesGroups.length ? `
      <section class="home-section">
        <div class="section-heading">
          <h2>Series &amp; Competitions</h2>
          <button type="button" class="section-action-link" data-go-series="true">View all →</button>
        </div>
        <div class="home-series-grid">
          ${seriesGroups.map(group => `
            <button type="button" class="series-summary-card" data-series-jump="${escapeHTML(group.label)}">
              <div class="series-summary-copy">
                <strong>${escapeHTML(group.label)}</strong>
                <span>${group.liveCount ? `${group.liveCount} live · ` : ""}${group.matches.length} ${group.matches.length === 1 ? "match" : "matches"}</span>
              </div>
              <span class="card-chevron" aria-hidden="true">›</span>
            </button>`).join("")}
        </div>
      </section>` : ""}`;

  const heroCard = homeDashboard.querySelector(".featured-hero-card");
  if (heroCard) {
    heroCard.addEventListener("click", () => openMatch(heroCard.dataset.featuredMatchId));
    heroCard.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMatch(heroCard.dataset.featuredMatchId);
      }
    });
  }

  bindMatchCards(homeDashboard);

  homeDashboard.querySelectorAll("[data-go-matches]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.goMatches || "Live";
      navigateToPage("matches", { preserveFilter: true });
    });
  });

  homeDashboard.querySelectorAll("[data-go-series], [data-series-jump]").forEach(btn => {
    btn.addEventListener("click", () => {
      navigateToPage("series");
    });
  });

  queueVisibleLiveCardFetches(visibleNeedScores);
}

function renderSeriesView() {
  if (!seriesContent) return;

  if (isLoadingMatches && !allMatches.length) {
    seriesContent.innerHTML = `<div class="match-list">${getLoadingSkeletonMarkup(4)}</div>`;
    return;
  }

  const matchingList = allMatches.filter(matchesSearchQuery);
  const groups = getSeriesGroups(matchingList);

  if (!groups.length) {
    seriesContent.innerHTML = '<div class="message-card">No series or fixtures match your search.</div>';
    return;
  }

  seriesContent.innerHTML = groups.map(group => `
    <section class="series-group-block">
      <div class="series-group-header">
        <h2>${escapeHTML(group.label)}</h2>
        <span class="series-group-meta">${group.liveCount ? `${group.liveCount} live · ` : ""}${group.matches.length} ${group.matches.length === 1 ? "match" : "matches"}</span>
      </div>
      <div class="match-list">
        ${group.matches.map(renderMatchCardMarkup).join("")}
      </div>
    </section>`).join("");

  bindMatchCards(seriesContent);
  queueVisibleLiveCardFetches(matchingList);
}

function renderRankingsRows(rows = []) {
  return rows.map(row => `
    <div class="ranking-row">
      <span class="ranking-pos">${escapeHTML(String(row.rank ?? "—"))}</span>
      <div class="ranking-player-meta">
        <strong>${escapeHTML(String(row.name || "—"))}</strong>
        <span>${escapeHTML(String(row.team || "—"))}</span>
      </div>
      <span class="ranking-rating">${escapeHTML(String(row.rating ?? "—"))}</span>
    </div>`).join("");
}

function renderRankingsView() {
  if (!rankingsContent) return;

  const formats = ["Test", "ODI", "T20"];
  const categories = ["Batters", "Bowlers", "All-rounders"];
  // Future API integration slot: populate with verified rows from a rankings endpoint.
  const rankingsRows = [];

  rankingsContent.innerHTML = `
    <div class="rankings-format-tabs" role="tablist" aria-label="Cricket formats">
      ${formats.map(fmt => `
        <button type="button" class="rankings-format-btn ${activeRankingsFormat === fmt ? "active" : ""}" role="tab" aria-selected="${activeRankingsFormat === fmt}" data-rank-format="${fmt}">${fmt}</button>`).join("")}
    </div>

    <div class="rankings-category-tabs" role="tablist" aria-label="Player categories">
      ${categories.map(cat => `
        <button type="button" class="rankings-category-btn ${activeRankingsCategory === cat ? "active" : ""}" role="tab" aria-selected="${activeRankingsCategory === cat}" data-rank-category="${cat}">${cat}</button>`).join("")}
    </div>

    <div class="detail-panel">
      <div class="rankings-panel-head">
        <h2>${escapeHTML(activeRankingsFormat)} ${escapeHTML(activeRankingsCategory)}</h2>
        <span class="rankings-context-label">ICC Player Rankings</span>
      </div>

      <div class="rankings-list">
        <div class="ranking-row ranking-row-head">
          <span>Pos</span>
          <span>Player</span>
          <span style="text-align:right">Rating</span>
        </div>
        ${rankingsRows.length
          ? renderRankingsRows(rankingsRows)
          : `<div class="honest-empty-box">
              <strong>${escapeHTML(activeRankingsFormat)} ${escapeHTML(activeRankingsCategory)} rankings unavailable</strong>
              Official ranking standings are not provided by the current cricket API feed.
            </div>`}
      </div>
    </div>`;

  rankingsContent.querySelectorAll("[data-rank-format]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeRankingsFormat = btn.dataset.rankFormat;
      renderRankingsView();
    });
  });

  rankingsContent.querySelectorAll("[data-rank-category]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeRankingsCategory = btn.dataset.rankCategory;
      renderRankingsView();
    });
  });
}

function getAvailableTeamsFromMatches(matches = []) {
  const teamMap = new Map();

  matches.forEach(match => {
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const details = Array.isArray(match.team_details) ? match.team_details : [];

    for (let i = 0; i < 2; i++) {
      const detail = details[i] || {};
      const rawName = String(teams[i] || detail.name || "").trim();
      if (!rawName) continue;
      const identity = resolveTeamIdentity(rawName, detail);
      const key = identity.key;
      if (!key) continue;

      if (!teamMap.has(key)) {
        teamMap.set(key, {
          key,
          id: detail.id || null,
          name: identity.displayName,
          shortName: identity.shortName,
          badgeText: identity.badgeText,
          detail: { ...detail, name: identity.displayName, short_name: detail.short_name || identity.shortName },
          matches: []
        });
      }
      const entry = teamMap.get(key);
      if (!entry.detail.logo && detail.logo) {
        entry.detail.logo = detail.logo;
      }
      if (!entry.matches.some(m => String(m.id) === String(match.id))) {
        entry.matches.push(match);
      }
    }
  });

  return [...teamMap.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function extractRealSquadForTeam(team) {
  for (const m of team.matches) {
    const cached = matchDetailCache.get(String(m.id))?.data;
    if (!cached) continue;
    const rawSquad = cached.squad || cached.squads || cached.playing_xi || null;
    if (Array.isArray(rawSquad) && rawSquad.length) {
      return rawSquad;
    }
  }
  return null;
}

function renderTeamsView() {
  if (!teamsContent) return;

  if (isLoadingMatches && !allMatches.length) {
    teamsContent.innerHTML = `<div class="match-list">${getLoadingSkeletonMarkup(4)}</div>`;
    return;
  }

  const allTeams = getAvailableTeamsFromMatches(allMatches);
  const filteredTeams = searchQuery
    ? allTeams.filter(t => `${t.name} ${t.shortName}`.toLowerCase().includes(searchQuery))
    : allTeams;

  if (!filteredTeams.length) {
    teamsContent.innerHTML = `<div class="message-card">${searchQuery ? "No teams match your search query." : "No team information is available in the current match feed."}</div>`;
    return;
  }

  if (!filteredTeams.some(t => t.key === selectedTeamKey)) {
    selectedTeamKey = filteredTeams[0].key;
  }
  const activeTeam = filteredTeams.find(t => t.key === selectedTeamKey) || filteredTeams[0];
  const squadData = extractRealSquadForTeam(activeTeam);

  teamsContent.innerHTML = `
    <div class="teams-layout">
      <div class="team-selector-list" role="listbox" aria-label="Available teams">
        ${filteredTeams.map(team => `
          <button type="button" class="team-select-card ${team.key === activeTeam.key ? "active" : ""}" role="option" aria-selected="${team.key === activeTeam.key}" data-team-key="${escapeHTML(team.key)}">
            ${renderTeamLogoMarkup(team.name, team.detail, { size: "md" })}
            <div class="team-select-copy">
              <strong>${escapeHTML(team.name)}</strong>
              <span>${escapeHTML(team.shortName)}</span>
            </div>
            <span class="team-select-count">${team.matches.length} ${team.matches.length === 1 ? "match" : "matches"}</span>
          </button>`).join("")}
      </div>

      <div class="team-detail-stack">
        <div class="detail-panel">
          <div class="team-detail-banner">
            ${renderTeamLogoMarkup(activeTeam.name, activeTeam.detail, { size: "lg" })}
            <div>
              <h2>${escapeHTML(activeTeam.name)}</h2>
              <p>${escapeHTML(activeTeam.shortName)} · ${activeTeam.matches.length} ${activeTeam.matches.length === 1 ? "fixture" : "fixtures"} in current feed</p>
            </div>
          </div>
        </div>

        <div class="detail-panel">
          <h3>Playing XI</h3>
          <p class="detail-muted">Playing XI and player roles are not provided in the current API feed.</p>
        </div>

        <div class="detail-panel">
          <h3>Squad Roster</h3>
          ${squadData
            ? `<div class="squad-grid">${squadData.map(p => `
                <div class="squad-player-item">
                  <strong>${escapeHTML(p.name || p)}</strong>
                  ${p.role ? `<span>${escapeHTML(p.role)}</span>` : ""}
                </div>`).join("")}</div>`
            : '<p class="detail-muted">Squad list and player role details are not provided by the current API.</p>'}
        </div>

        <div class="detail-panel">
          <h3>Fixtures (${activeTeam.matches.length})</h3>
          <div class="match-list">
            ${activeTeam.matches.map(renderMatchCardMarkup).join("")}
          </div>
        </div>
      </div>
    </div>`;

  teamsContent.querySelectorAll("[data-team-key]").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedTeamKey = btn.dataset.teamKey;
      renderTeamsView();
    });
  });

  bindMatchCards(teamsContent);
  queueVisibleLiveCardFetches(activeTeam.matches);
}

function renderPointsStandingsRows(rows = []) {
  return rows.map(row => `
    <tr>
      <td><strong>${escapeHTML(String(row.team || "—"))}</strong></td>
      <td>${escapeHTML(String(row.played ?? "—"))}</td>
      <td>${escapeHTML(String(row.won ?? "—"))}</td>
      <td>${escapeHTML(String(row.lost ?? "—"))}</td>
      <td>${escapeHTML(String(row.tied ?? "—"))}</td>
      <td><strong>${escapeHTML(String(row.points ?? "—"))}</strong></td>
      <td>${escapeHTML(String(row.nrr ?? "—"))}</td>
    </tr>`).join("");
}

function renderPointsView() {
  if (!pointsContent) return;

  if (isLoadingMatches && !allMatches.length) {
    pointsContent.innerHTML = `<div class="loading-skeleton" aria-hidden="true"></div>`;
    return;
  }

  const groups = getSeriesGroups(allMatches);
  if (!groups.length) {
    pointsContent.innerHTML = '<div class="message-card">No tournaments are currently available in the feed.</div>';
    return;
  }

  if (!groups.some(g => g.label === selectedPointsSeries)) {
    selectedPointsSeries = groups[0].label;
  }

  // Future API integration slot: populate standings rows when a standings endpoint is connected.
  const standingsRows = [];

  pointsContent.innerHTML = `
    <div class="detail-panel">
      <div class="points-toolbar">
        <h2>${escapeHTML(selectedPointsSeries)}</h2>
        <div class="points-filter-row">
          <label for="pointsSeriesSelect" class="sr-only">Select tournament</label>
          <select id="pointsSeriesSelect" class="points-select">
            ${groups.map(group => `
              <option value="${escapeHTML(group.label)}" ${group.label === selectedPointsSeries ? "selected" : ""}>${escapeHTML(group.label)} (${group.matches.length})</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="mc-table-scroll">
        <table class="score-table points-standings-table">
          <thead>
            <tr>
              <th>Team</th>
              <th>Played</th>
              <th>Won</th>
              <th>Lost</th>
              <th>Tied</th>
              <th>Points</th>
              <th>NRR</th>
            </tr>
          </thead>
          <tbody>
            ${standingsRows.length ? renderPointsStandingsRows(standingsRows) : ""}
          </tbody>
        </table>
      </div>

      ${!standingsRows.length ? `
        <div class="honest-empty-box">
          <strong>Points table standings unavailable</strong>
          Tournament standings (Played, Won, Lost, Tied, Points, NRR) for ${escapeHTML(selectedPointsSeries)} are not provided in the current API feed.
        </div>` : ""}
    </div>`;

  const selectEl = document.getElementById("pointsSeriesSelect");
  if (selectEl) {
    selectEl.addEventListener("change", () => {
      selectedPointsSeries = selectEl.value;
      renderPointsView();
    });
  }
}

function renderChannelsView() {
  if (!channelsContent) return;
  channelsContent.innerHTML = `
    <div class="explore-panel">
      <div class="explore-panel-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--purple-700)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M7.5 6.5C10.2 9.5 10.2 14.5 7.5 17.5"></path>
          <path d="M16.5 6.5C13.8 9.5 13.8 14.5 16.5 17.5"></path>
        </svg>
      </div>
      <h2>Channels</h2>
      <p>Cricket channels will be available here soon.</p>
    </div>`;
}

function renderActiveListView() {
  if (currentPage === "home") {
    renderHomeDashboard();
  } else if (currentPage === "matches") {
    renderMatches();
  } else if (currentPage === "series") {
    renderSeriesView();
  } else if (currentPage === "rankings") {
    renderRankingsView();
  } else if (currentPage === "teams") {
    renderTeamsView();
  } else if (currentPage === "points") {
    renderPointsView();
  } else if (currentPage === "channels") {
    renderChannelsView();
  }
}

function renderMatches() {
  if (isLoadingMatches && !allMatches.length) {
    matchesBox.innerHTML = getLoadingSkeletonMarkup(4);
    matchCount.textContent = "Loading...";
    return;
  }

  const filtered = allMatches.filter(match => {
    const matchesFilter = activeFilter === "all" ||
      getMatchKind(match.status, match.title) === activeFilter;

    return matchesFilter && matchesSearchQuery(match);
  });

  matchCount.textContent = `${filtered.length} ${filtered.length === 1 ? "match" : "matches"}`;

  if (!filtered.length) {
    matchesBox.innerHTML = '<div class="message-card">No matches found in this category.</div>';
    return;
  }

  matchesBox.innerHTML = filtered.map(renderMatchCardMarkup).join("");
  bindMatchCards(matchesBox);
  queueVisibleLiveCardFetches(filtered);
}

function syncRenderedCardNodes(match, kind, scoreData) {
  const key = String(match.id);
  const completedData = kind === "Completed" ? (completedCardCache.get(key) || null) : null;

  document.querySelectorAll(`[data-match-teams="${key}"]`).forEach(el => {
    el.innerHTML = renderMatchTeamsMarkup(match, kind, scoreData, completedData);
  });

  document.querySelectorAll(`[data-match-footer="${key}"]`).forEach(el => {
    el.innerHTML = renderMatchFooterMarkup(match, kind, scoreData, completedData);
  });

  const featuredCard = document.querySelector(`[data-featured-match-id="${key}"]`);
  if (featuredCard) {
    const boardEl = document.getElementById("homeFeaturedBoard");
    const noteEl = document.getElementById("homeFeaturedNote");
    if (boardEl) boardEl.innerHTML = renderFeaturedBoardMarkup(match, kind, scoreData, completedData);
    if (noteEl) noteEl.textContent = getFeaturedFooterNoteText(match, kind, scoreData, completedData);
  }
}

async function loadMatchCardScore(id) {
  const key = String(id);

  if (!detailView.hidden || matchCardScoreCache.has(key) || matchCardScoreLoading.has(key)) return;

  matchCardScoreLoading.add(key);

  try {
    const result = await enqueueJsonFetch(
      `${API}/matches/${encodeURIComponent(id)}/live`,
      { priority: "low", background: true }
    );
    const data = result.data || {};
    matchDetailCache.set(key, { data, timestamp: Date.now() });
    const match = allMatches.find(item => String(item.id) === key);
    const fetchedTeams = Array.isArray(data.teams) ? data.teams : [];
    const fetchedTeamDetails = Array.isArray(data.team_details) ? data.team_details : [];

    if (fetchedTeams.length >= 2 && match) {
      match.teams = fetchedTeams;
      if (fetchedTeamDetails.length >= 2) {
        match.team_details = fetchedTeamDetails;
      }
    }

    const kind = getMatchKind(match?.status, match?.title);

    if (kind !== "Live") {
      if (match) {
        syncRenderedCardNodes(match, kind, null);
      }
      return;
    }

    const scoreData = buildInningsScoreData(match, data);

    if (!scoreData) {
      const prePlayData = {
        teamScores: [null, null],
        currentInningsTeamIndex: -1,
        runRate: null,
        statusText: String(data.status || "Live score awaiting first delivery").trim(),
        isChase: false
      };
      if (match) {
        syncRenderedCardNodes(match, "Live", prePlayData);
      }
      return;
    }

    matchCardScoreCache.set(key, scoreData);

    if (match) {
      syncRenderedCardNodes(match, "Live", scoreData);
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
    const match = allMatches.find(item => String(item.id) === key);
    if (match && getMatchKind(match.status, match.title) === "Live") {
      const unavailableData = { unavailable: true, teamScores: [null, null] };
      syncRenderedCardNodes(match, "Live", unavailableData);
    }
  } finally {
    matchCardScoreLoading.delete(key);
  }
}

async function loadMatches() {
  isLoadingMatches = true;
  matchCardScoreCache.clear();
  completedCardCache.clear();
  matchDetailCache.clear();
  if (homeDashboard && currentPage === "home") {
    homeDashboard.innerHTML = `<div class="home-featured-skeleton loading-skeleton" aria-hidden="true"></div><div class="match-list">${getLoadingSkeletonMarkup(4)}</div>`;
  }
  matchesBox.innerHTML = getLoadingSkeletonMarkup(4);
  matchCount.textContent = "Loading...";
  if (refreshButton) {
    refreshButton.disabled = true;
    refreshButton.classList.add("is-spinning");
  }

  try {
    const result = await enqueueJsonFetch(`${API}/live-matches`, { priority: "high" });
    allMatches = result.data?.matches || [];

    if (!Array.isArray(allMatches)) {
      throw new Error("Invalid match data received");
    }

    isLoadingMatches = false;
    renderActiveListView();
  } catch (error) {
    isLoadingMatches = false;
    console.error("Match loading error:", error);
    const errorHtml = `
      <div class="message-card">
        Unable to load matches right now.<br>
        Please check your connection and try again.
      </div>`;
    matchesBox.innerHTML = errorHtml;
    if (homeDashboard) homeDashboard.innerHTML = errorHtml;
    if (seriesContent) seriesContent.innerHTML = errorHtml;
    if (teamsContent) teamsContent.innerHTML = errorHtml;
    if (pointsContent) pointsContent.innerHTML = errorHtml;
    matchCount.textContent = "Unavailable";
  } finally {
    isLoadingMatches = false;
    if (refreshButton) {
      refreshButton.disabled = false;
      refreshButton.classList.remove("is-spinning");
    }
  }
}

function formatLocalSchedule(match = {}, data = {}, mini = null) {
  const startTimeRaw = String(data.start_time || match.start_time || "").trim();
  const statusRaw = String(data.status || match.status || "").trim();
  const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";

  const monthMap = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  let utcDate = null;
  let hasExplicitDate = false;

  const isoCandidate = data.start_timestamp || match.start_timestamp || data.date_time_gmt || match.date_time_gmt;
  if (isoCandidate) {
    const parsedIso = new Date(isoCandidate);
    if (!Number.isNaN(parsedIso.getTime())) {
      utcDate = parsedIso;
      hasExplicitDate = true;
    }
  }

  if (!utcDate) {
    const statusDateMatch = `${statusRaw} ${startTimeRaw}`.match(
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})(?:,?\s+(\d{4}))?,?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?\s*GMT\b/i
    );
    if (statusDateMatch) {
      const monthIdx = monthMap[statusDateMatch[1].slice(0, 3).toLowerCase()];
      const day = Number(statusDateMatch[2]);
      const now = new Date();
      let year = statusDateMatch[3] ? Number(statusDateMatch[3]) : now.getUTCFullYear();
      let hours = Number(statusDateMatch[4]);
      const mins = Number(statusDateMatch[5]);
      const mer = (statusDateMatch[6] || "").toUpperCase();
      if (mer === "PM" && hours < 12) hours += 12;
      if (mer === "AM" && hours === 12) hours = 0;
      if (!statusDateMatch[3] && now.getUTCMonth() === 11 && monthIdx === 0) {
        year += 1;
      }
      utcDate = new Date(Date.UTC(year, monthIdx, day, hours, mins, 0));
      hasExplicitDate = true;
    }
  }

  if (!utcDate) {
    const gmtTimeMatch = startTimeRaw.match(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\s*GMT\b/i);
    if (gmtTimeMatch) {
      let hours = Number(gmtTimeMatch[1]);
      const mins = Number(gmtTimeMatch[2]);
      const mer = gmtTimeMatch[3].toUpperCase();
      if (mer === "PM" && hours < 12) hours += 12;
      if (mer === "AM" && hours === 12) hours = 0;

      const refTs = mini?.matchUdrs?.timestamp || mini?.timestamp;
      const refDate = refTs ? new Date(refTs) : new Date();
      const base = Number.isNaN(refDate.getTime()) ? new Date() : refDate;
      if (refTs && !Number.isNaN(refDate.getTime())) {
        hasExplicitDate = true;
      }
      utcDate = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hours, mins, 0));
    }
  }

function dedupeTimeZoneLabel(localTimeText, tzName) {
  if (!tzName) return "";
  const cleanText = String(localTimeText || "").toUpperCase();
  const cleanTz = String(tzName || "").trim().toUpperCase();
  if (!cleanTz || cleanText.includes(cleanTz)) return "";
  if ((cleanTz === "ETC/UTC" || cleanTz === "ETC/GMT") && /\b(UTC|GMT)\b/.test(cleanText)) {
    return "";
  }
  return tzName;
}

  if (!utcDate || Number.isNaN(utcDate.getTime())) {
    const fallbackTime = startTimeRaw || "Start time unavailable";
    return {
      localDateText: "Date not provided in feed",
      localTimeText: fallbackTime,
      timeZoneLabel: dedupeTimeZoneLabel(fallbackTime, tzName)
    };
  }

  const localTimeText = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short"
  }).format(utcDate);

  const localDateText = hasExplicitDate
    ? new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
      }).format(utcDate)
    : "Date not provided in feed";

  return {
    localDateText,
    localTimeText,
    timeZoneLabel: dedupeTimeZoneLabel(localTimeText, tzName)
  };
}

function getTeamMetaByIdOrName(teamId, teamName, teams = [], teamDetails = []) {
  for (let i = 0; i < 2; i++) {
    const detail = teamDetails[i] || {};
    const name = teams[i] || detail.name || "";
    if (teamId && detail.id && Number(detail.id) === Number(teamId)) {
      return { name: name || teamName, detail };
    }
    const idx = findTeamIndexForInnings(teamName, teams, teamDetails);
    if (idx === i) {
      return { name: name || teamName, detail };
    }
  }
  return { name: teamName || "Team", detail: {} };
}

function oversToBallCount(oversVal) {
  if (oversVal === null || oversVal === undefined || oversVal === "") return -1;
  const raw = String(oversVal).trim();
  const match = raw.match(/^(\d+)(?:\.(\d))?$/);
  if (!match) return -1;
  const completed = Number(match[1]);
  const balls = Number(match[2] || 0);
  if (!Number.isFinite(completed) || !Number.isFinite(balls)) return -1;
  return (completed * 6) + Math.min(balls, 6);
}

function isFresherInningsScore(candidate, baseline) {
  if (!candidate) return false;
  if (!baseline) return true;
  const candBalls = oversToBallCount(candidate.overs);
  const baseBalls = oversToBallCount(baseline.overs);
  if (candBalls >= 0 && baseBalls >= 0 && candBalls !== baseBalls) {
    return candBalls > baseBalls;
  }
  const candRuns = Number(candidate.runs ?? -1);
  const baseRuns = Number(baseline.runs ?? -1);
  const candWkts = Number(candidate.wickets ?? -1);
  const baseWkts = Number(baseline.wickets ?? -1);
  if (candRuns !== baseRuns) return candRuns > baseRuns;
  return candWkts >= baseWkts;
}

function getSynchronizedInningsList(match = {}, data = {}, mini = null) {
  const teams = Array.isArray(data.teams) && data.teams.length >= 2
    ? data.teams
    : (Array.isArray(match.teams) ? match.teams : []);
  const teamDetails = Array.isArray(data.team_details) && data.team_details.length >= 2
    ? data.team_details
    : (Array.isArray(match.team_details) ? match.team_details : []);

  const rawLiveInnings = Array.isArray(data.innings) ? data.innings : [];
  const miniList = Array.isArray(mini?.matchScoreDetails?.inningsScoreList)
    ? mini.matchScoreDetails.inningsScoreList
    : [];

  const byInningsId = new Map();

  [...rawLiveInnings]
    .sort((a, b) => Number(a.innings || 0) - Number(b.innings || 0))
    .forEach((inn, idx) => {
      const id = Number(inn.innings || idx + 1);
      const meta = getTeamMetaByIdOrName(null, inn.team, teams, teamDetails);
      byInningsId.set(id, {
        inningsId: id,
        teamId: meta.detail?.id || null,
        detail: meta.detail || {},
        short: getTeamShortName(inn.team || meta.name, meta.detail),
        fullName: meta.name || inn.team || `Team ${idx + 1}`,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: inn.overs,
        ballNbr: null
      });
    });

  [...miniList]
    .sort((a, b) => Number(a.inningsId || 0) - Number(b.inningsId || 0))
    .forEach(inn => {
      const id = Number(inn.inningsId || 1);
      const existing = byInningsId.get(id);
      const meta = getTeamMetaByIdOrName(inn.batTeamId, inn.batTeamName || existing?.fullName, teams, teamDetails);
      const candidate = {
        inningsId: id,
        teamId: inn.batTeamId || existing?.teamId || null,
        detail: meta.detail || existing?.detail || {},
        short: getTeamShortName(inn.batTeamName || meta.name, meta.detail),
        fullName: meta.name || existing?.fullName || inn.batTeamName || `Team ${id}`,
        runs: inn.score,
        wickets: inn.wickets,
        overs: inn.overs ?? existing?.overs,
        ballNbr: inn.ballNbr ?? null
      };

      if (!existing || isFresherInningsScore(candidate, existing)) {
        byInningsId.set(id, candidate);
      } else if (candidate.ballNbr !== null && existing.ballNbr === null) {
        byInningsId.set(id, { ...existing, ballNbr: candidate.ballNbr, teamId: candidate.teamId });
      }
    });

  const normalizedInnings = [...byInningsId.values()]
    .sort((a, b) => a.inningsId - b.inningsId);

  if (mini && mini.batTeam && normalizedInnings.length) {
    const activeInnId = Number(mini.inningsId || normalizedInnings[normalizedInnings.length - 1].inningsId);
    const activeIdx = normalizedInnings.findIndex(item => item.inningsId === activeInnId);
    const miniActive = {
      runs: mini.batTeam.teamScore,
      wickets: mini.batTeam.teamWkts,
      overs: mini.overs
    };
    if (activeIdx >= 0) {
      if (isFresherInningsScore(miniActive, normalizedInnings[activeIdx])) {
        normalizedInnings[activeIdx] = {
          ...normalizedInnings[activeIdx],
          runs: mini.batTeam.teamScore ?? normalizedInnings[activeIdx].runs,
          wickets: mini.batTeam.teamWkts ?? normalizedInnings[activeIdx].wickets,
          overs: mini.overs ?? normalizedInnings[activeIdx].overs
        };
      }
    } else if (mini.batTeamScoreObj) {
      const batMeta = getTeamMetaByIdOrName(
        mini.batTeam.teamId,
        mini.batTeamScoreObj.teamName,
        teams,
        teamDetails
      );
      normalizedInnings.push({
        inningsId: activeInnId,
        teamId: mini.batTeam.teamId,
        detail: batMeta.detail || {},
        short: getTeamShortName(mini.batTeamScoreObj.teamName || batMeta.name, batMeta.detail),
        fullName: batMeta.name,
        runs: mini.batTeam.teamScore,
        wickets: mini.batTeam.teamWkts,
        overs: mini.overs,
        ballNbr: mini.batTeamScoreObj.teamInningsArray?.[0]?.ballNbr ?? null
      });
    }
  }

  return normalizedInnings;
}

function resolveInningsDisplay(match = {}, data = {}, mini = null, kind = "Live") {
  const teams = Array.isArray(data.teams) && data.teams.length >= 2
    ? data.teams
    : (Array.isArray(match.teams) ? match.teams : []);
  const teamDetails = Array.isArray(data.team_details) && data.team_details.length >= 2
    ? data.team_details
    : (Array.isArray(match.team_details) ? match.team_details : []);

  const t0Full = teams[0] || teamDetails[0]?.name || "Team 1";
  const t1Full = teams[1] || teamDetails[1]?.name || "Team 2";
  const t0Detail = teamDetails[0] || {};
  const t1Detail = teamDetails[1] || {};
  const t0Short = getTeamShortName(t0Full, t0Detail);
  const t1Short = getTeamShortName(t1Full, t1Detail);

  const normalizedInnings = getSynchronizedInningsList(match, data, mini);

  if (!normalizedInnings.length && data.current_score && (data.current_score.runs !== undefined || data.current_score.wickets !== undefined)) {
    const cs = data.current_score;
    const meta = getTeamMetaByIdOrName(null, cs.team, teams, teamDetails);
    normalizedInnings.push({
      inningsId: Number(cs.innings || 1),
      teamId: meta.detail?.id || null,
      detail: meta.detail || {},
      short: getTeamShortName(cs.team || meta.name, meta.detail),
      fullName: meta.name,
      runs: cs.runs,
      wickets: cs.wickets,
      overs: cs.overs,
      ballNbr: null
    });
  }

  if (!normalizedInnings.length) {
    return {
      inningsNumber: 0,
      leftTeam: { short: t0Short, fullName: t0Full, detail: t0Detail, runs: null, wickets: null, overs: null, isBatting: false, emptyText: "Yet to bat" },
      rightTeam: { short: t1Short, fullName: t1Full, detail: t1Detail, runs: null, wickets: null, overs: null, isBatting: false, emptyText: "Yet to bat" }
    };
  }

  if (normalizedInnings.length === 1) {
    const first = normalizedInnings[0];
    const otherIdx = normalizeTeamToken(first.short) === normalizeTeamToken(t0Short) ? 1 : 0;
    const otherFull = otherIdx === 0 ? t0Full : t1Full;
    const otherDetail = otherIdx === 0 ? t0Detail : t1Detail;
    const otherShort = otherIdx === 0 ? t0Short : t1Short;

    return {
      inningsNumber: 1,
      leftTeam: { ...first, isBatting: kind === "Live", emptyText: "" },
      rightTeam: { short: otherShort, fullName: otherFull, detail: otherDetail, runs: null, wickets: null, overs: null, isBatting: false, emptyText: "Yet to bat" }
    };
  }

  // Second (or latest) innings: batting team on LEFT, first innings team on RIGHT
  const firstInnings = normalizedInnings[0];
  const latestInnings = normalizedInnings[normalizedInnings.length - 1];

  return {
    inningsNumber: latestInnings.inningsId || 2,
    leftTeam: { ...latestInnings, isBatting: kind === "Live", emptyText: "" },
    rightTeam: { ...firstInnings, isBatting: false, emptyText: "" }
  };
}

function stripDismissalFromText(text = "") {
  return String(text || "")
    .replace(/\s+(?:c\s+.+?\s+b\s+.+|c\s*&\s*b\s+.+|b\s+.+|lbw\s+.+|st\s+.+?\s+b\s+.+|run\s*out\b.*|hit\s*wicket\b.*|retired\s*(?:hurt|out)\b.*|obstructing\b.*|timed\s*out\b.*|handled\s*the\s*ball\b.*)$/i, "")
    .trim();
}

function parseLastWicketInfo(mini, data, inningsNumber, activeBatters = []) {
  const activeWkts = mini?.batTeam?.teamWkts;
  if (activeWkts !== undefined && activeWkts !== null && Number(activeWkts) === 0) {
    return null;
  }

  const activeNames = new Set(
    (Array.isArray(activeBatters) ? activeBatters : [])
      .map(b => normalizePlayerName(b?.name || ""))
      .filter(Boolean)
  );
  if (mini?.batsmanStriker?.name) activeNames.add(normalizePlayerName(mini.batsmanStriker.name));
  if (mini?.batsmanNonStriker?.name) activeNames.add(normalizePlayerName(mini.batsmanNonStriker.name));

  const isNotActiveBatter = name => {
    const norm = normalizePlayerName(name);
    return Boolean(norm) && !activeNames.has(norm);
  };

  const raw = String(mini?.lastWicket || "").trim();
  if (raw) {
    const fullMatch = raw.match(/^(.+?)\s{2,}(.+?)\s+(\d+)\((\d+)\)(?:\s*-\s*(.+))?$/);
    if (fullMatch) {
      const cleanName = stripDismissalFromText(fullMatch[1].trim());
      if (isNotActiveBatter(cleanName)) {
        return {
          name: cleanName,
          dismissal: fullMatch[2].trim(),
          runs: fullMatch[3],
          balls: fullMatch[4],
          scoreContext: (fullMatch[5] || "").trim()
        };
      }
      return null;
    }

    const simpleMatch = raw.match(/^(.+?)\s+(\d+)\((\d+)\)(?:\s*-\s*(.+))?$/);
    if (simpleMatch) {
      const cleanName = stripDismissalFromText(simpleMatch[1].trim());
      if (isNotActiveBatter(cleanName)) {
        return {
          name: cleanName,
          dismissal: "",
          runs: simpleMatch[2],
          balls: simpleMatch[3],
          scoreContext: (simpleMatch[4] || "").trim()
        };
      }
      return null;
    }

    const fallbackName = stripDismissalFromText(raw);
    if (isNotActiveBatter(fallbackName)) {
      return {
        name: fallbackName,
        dismissal: "",
        runs: null,
        balls: null,
        scoreContext: ""
      };
    }
    return null;
  }

  const batting = Array.isArray(data?.batting) ? data.batting : [];
  const csWkts = data?.current_score?.wickets;
  if (inningsNumber >= 1 && (csWkts === undefined || Number(csWkts) > 0)) {
    const dismissed = batting.filter(p => {
      const d = String(p.dismissal || "").trim();
      return d && !/^(?:not out|batting|retired hurt)$/i.test(d) && !/\bnot out\b/i.test(d);
    });
    if (dismissed.length) {
      const last = dismissed[dismissed.length - 1];
      if (isNotActiveBatter(last.name)) {
        return {
          name: last.name,
          dismissal: last.dismissal,
          runs: last.runs,
          balls: last.balls,
          scoreContext: ""
        };
      }
    }
  }

  return null;
}

function extractActiveBatters(mini, data, kind) {
  const list = [];
  if (mini) {
    if (mini.batsmanStriker && String(mini.batsmanStriker.name || "").trim()) {
      list.push({
        name: mini.batsmanStriker.name,
        runs: mini.batsmanStriker.runs ?? 0,
        balls: mini.batsmanStriker.balls ?? 0,
        fours: mini.batsmanStriker.fours ?? 0,
        sixes: mini.batsmanStriker.sixes ?? 0,
        sr: mini.batsmanStriker.strikeRate ?? "—",
        isStriker: true
      });
    }
    if (mini.batsmanNonStriker && String(mini.batsmanNonStriker.name || "").trim()) {
      list.push({
        name: mini.batsmanNonStriker.name,
        runs: mini.batsmanNonStriker.runs ?? 0,
        balls: mini.batsmanNonStriker.balls ?? 0,
        fours: mini.batsmanNonStriker.fours ?? 0,
        sixes: mini.batsmanNonStriker.sixes ?? 0,
        sr: mini.batsmanNonStriker.strikeRate ?? "—",
        isStriker: false
      });
    }
  }

  if (!list.length && kind === "Live") {
    const batting = Array.isArray(data?.batting) ? data.batting : [];
    const notOut = batting.filter(p => /\b(?:not out|batting)\b/i.test(String(p.dismissal || ""))).slice(0, 2);
    notOut.forEach((p, idx) => {
      list.push({
        name: p.name,
        runs: p.runs ?? 0,
        balls: p.balls ?? 0,
        fours: p.fours ?? 0,
        sixes: p.sixes ?? 0,
        sr: p.sr ?? "—",
        isStriker: idx === 0
      });
    });
  }

  return list;
}

function formatOrdinalInnings(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return `${n}th`;
}

function extractPowerplayInfo(match = {}, data = {}, mini = null, inningsInfo = null, kind = "Live") {
  // 1. Prefer explicit API Powerplay data when provided
  const rawPp =
    mini?.ppData ||
    mini?.powerPlay ||
    mini?.powerplay ||
    mini?.pp ||
    data?.ppData ||
    data?.powerPlay ||
    data?.powerplay ||
    data?.pp ||
    null;

  if (rawPp && typeof rawPp === "object") {
    const ppList = Array.isArray(rawPp.pp) ? rawPp.pp : (Array.isArray(rawPp) ? rawPp : null);
    const activeItem = ppList
      ? (ppList.find(item => item && (item.isActive || /active|live|progress/i.test(String(item.status || "")))) || ppList[ppList.length - 1])
      : rawPp;

    if (activeItem && typeof activeItem === "object") {
      const ppType = String(activeItem.ppType || activeItem.label || activeItem.name || "PP").trim().toUpperCase();
      const ovFrom = activeItem.ovrFrom ?? activeItem.from ?? null;
      const ovTo = activeItem.ovrTo ?? activeItem.to ?? null;
      const runs = activeItem.runsScored ?? activeItem.runs ?? null;
      const wkts = activeItem.wickets ?? null;
      const isCompletedExplicit = /complete/i.test(String(activeItem.status || "")) || activeItem.isCompleted === true;
      const isActiveExplicit = activeItem.isActive === true || !isCompletedExplicit;
      const rangeText = ovFrom !== null && ovTo !== null ? `Ov ${ovFrom}–${ovTo}` : "";
      const scoreText = runs !== null && runs !== undefined
        ? `${runs}${wkts !== null && wkts !== undefined ? `/${wkts}` : " runs"}`
        : "";

      return {
        isActive: isActiveExplicit,
        shortLabel: isActiveExplicit ? ppType : `${ppType} Done`,
        badgeText: isActiveExplicit ? `${ppType} · ACTIVE` : `${ppType} · COMPLETED`,
        rangeText,
        progressText: scoreText,
        titleText: `${ppType} · ${isActiveExplicit ? "Active" : "Completed"}${rangeText ? ` (${rangeText})` : ""}${scoreText ? ` · ${scoreText}` : ""}`,
        tone: isActiveExplicit ? "active" : "completed"
      };
    }
  }

  // 2. Otherwise derive ONLY when format, active match state, innings, and overs are reliably established
  const state = String(mini?.matchScoreDetails?.state || "").trim().toLowerCase();
  const statusStr = String(
    mini?.customStatus ||
    mini?.matchScoreDetails?.customStatus ||
    mini?.status ||
    data?.status ||
    match?.status ||
    ""
  ).trim();
  const isCompletedState =
    kind === "Completed" ||
    state === "complete" ||
    /\b(won by|match tied|no result|abandoned)\b/i.test(statusStr);
  const isUpcomingState =
    kind === "Upcoming" ||
    state === "upcoming" ||
    state === "preview" ||
    !inningsInfo ||
    inningsInfo.inningsNumber < 1;

  if (kind !== "Live" || isCompletedState || isUpcomingState) {
    return null;
  }

  const format = String(
    mini?.matchScoreDetails?.matchFormat ||
    data?.matchFormat ||
    data?.match_type ||
    ""
  ).trim().toUpperCase();

  // Do not apply Powerplay rules to Test/First-Class or unknown/short-over formats
  if (!format || format === "TEST" || format === "FC" || format === "FIRST CLASS" || format === "MULTI DAY") {
    return null;
  }

  // Do not assume standard Powerplay overs when match overs are reduced / DLS revised
  if (/\b(reduced|revised|dls|duckworth)\b/i.test(statusStr) || /\b\d+\s*overs?\s*(?:match|contest|per\s*side)\b/i.test(statusStr)) {
    return null;
  }

  const oversRaw = inningsInfo.leftTeam?.overs;
  const ovBalls = oversToBallCount(oversRaw);
  if (ovBalls < 0) return null;

  // Guard against pre-play 0.0 overs before an active bowler/batter exists
  const playStarted = ovBalls > 0 || Boolean(mini?.batsmanStriker?.name && mini?.bowlerStriker?.name);
  if (!playStarted) return null;

  const oversDisplay = String(oversRaw).trim();

  if (format === "T20" || format === "T20I") {
    if (ovBalls < 36) {
      return {
        isActive: true,
        shortLabel: "PP",
        badgeText: "PP 1 · ACTIVE",
        rangeText: "Ov 1–6",
        progressText: `${oversDisplay} / 6 ov`,
        titleText: `Powerplay Active (Ov 1–6 · ${oversDisplay} ov)`,
        tone: "active"
      };
    }
    const atSixExact = ovBalls === 36 && inningsInfo.leftTeam?.runs !== null && inningsInfo.leftTeam?.runs !== undefined;
    const scoreAtSix = atSixExact
      ? `${inningsInfo.leftTeam.runs}${inningsInfo.leftTeam.wickets !== null && inningsInfo.leftTeam.wickets !== undefined ? `/${inningsInfo.leftTeam.wickets}` : ""}`
      : "";
    return {
      isActive: false,
      shortLabel: "PP Done",
      badgeText: "PP COMPLETED",
      rangeText: "Ov 1–6",
      progressText: scoreAtSix,
      titleText: `Powerplay Completed (Ov 1–6)${scoreAtSix ? ` · ${scoreAtSix}` : ""}`,
      tone: "completed"
    };
  }

  if (format === "ODI") {
    if (ovBalls < 60) {
      return {
        isActive: true,
        shortLabel: "PP1",
        badgeText: "PP 1 · ACTIVE",
        rangeText: "Ov 1–10",
        progressText: `${oversDisplay} / 10 ov`,
        titleText: `Powerplay 1 Active (Ov 1–10 · ${oversDisplay} ov)`,
        tone: "active"
      };
    }
    if (ovBalls < 240) {
      return {
        isActive: true,
        shortLabel: "PP2",
        badgeText: "PP 2 · ACTIVE",
        rangeText: "Ov 11–40",
        progressText: `${oversDisplay} / 40 ov`,
        titleText: `Powerplay 2 Active (Ov 11–40 · ${oversDisplay} ov)`,
        tone: "active"
      };
    }
    if (ovBalls < 300) {
      return {
        isActive: true,
        shortLabel: "PP3",
        badgeText: "PP 3 · ACTIVE",
        rangeText: "Ov 41–50",
        progressText: `${oversDisplay} / 50 ov`,
        titleText: `Powerplay 3 Active (Ov 41–50 · ${oversDisplay} ov)`,
        tone: "active"
      };
    }
    return {
      isActive: false,
      shortLabel: "PP Done",
      badgeText: "PP COMPLETED",
      rangeText: "Ov 1–50",
      progressText: "",
      titleText: "Powerplays Completed (Ov 1–50)",
      tone: "completed"
    };
  }

  return null;
}

function extractChaseMetrics(mini, data, inningsInfo, kind) {
  const inningsNumber = Number(inningsInfo?.inningsNumber || 0);
  const state = String(mini?.matchScoreDetails?.state || "").trim().toLowerCase();
  const statusStr = String(
    mini?.customStatus ||
    mini?.matchScoreDetails?.customStatus ||
    mini?.status ||
    data?.status ||
    ""
  );
  const isEffectivelyCompleted =
    kind === "Completed" ||
    state === "complete" ||
    /\b(won by|match tied|no result|abandoned)\b/i.test(statusStr);

  const format = String(mini?.matchScoreDetails?.matchFormat || data?.matchFormat || "").trim().toUpperCase();
  const isTestFormat = format === "TEST" || format === "FC" || format === "FIRST CLASS";
  const target = mini?.target !== undefined && mini?.target !== null && Number(mini.target) > 0
    ? Number(mini.target)
    : null;
  const crr = mini?.currentRunRate ?? data?.run_rate ?? null;
  const rrr = mini?.requiredRunRate && Number(mini.requiredRunRate) > 0 ? mini.requiredRunRate : null;

  const isLimitedOversSecond = !isTestFormat && inningsNumber >= 2;
  const isTestChase = isTestFormat && (target !== null || /\bneed\s+\d+\s+runs?\b/i.test(statusStr));
  const isChaseInnings = isLimitedOversSecond || isTestChase;

  if (!isChaseInnings) {
    return {
      inningsNumber,
      isEffectivelyCompleted,
      isChaseInnings: false,
      runsNeeded: null,
      ballsRemaining: null,
      crr,
      rrr: null,
      target: null
    };
  }

  let runsNeeded = null;
  let ballsRemaining = null;

  const needMatch = statusStr.match(/need\s+(\d+)\s+runs?\s+(?:in|off)\s+(\d+)\s+balls?/i);
  if (needMatch && !isEffectivelyCompleted) {
    runsNeeded = Number(needMatch[1]);
    ballsRemaining = Number(needMatch[2]);
  } else if (!isEffectivelyCompleted) {
    const needRunsOnly = statusStr.match(/need\s+(\d+)\s+runs?/i);
    if (needRunsOnly) {
      runsNeeded = Number(needRunsOnly[1]);
    } else if (mini?.remRunsToWin !== undefined && mini?.remRunsToWin !== null && Number(mini.remRunsToWin) > 0) {
      runsNeeded = Number(mini.remRunsToWin);
    } else if (target !== null && inningsInfo.leftTeam.runs !== null) {
      runsNeeded = Math.max(0, target - Number(inningsInfo.leftTeam.runs));
    }

    const isShortened = /\b(reduced|revised|dls|duckworth)\b/i.test(statusStr);
    const hasReliableChaseLimit = !isTestFormat && !isShortened && target !== null && target > 0;
    const maxBalls = hasReliableChaseLimit && (format === "T20" || format === "T20I")
      ? 120
      : (hasReliableChaseLimit && format === "ODI" ? 300 : null);
    const rawBallNbr = inningsInfo.leftTeam.ballNbr;
    const derivedBalls = rawBallNbr !== null && rawBallNbr !== undefined
      ? Number(rawBallNbr)
      : oversToBallCount(inningsInfo.leftTeam.overs);
    if (maxBalls && derivedBalls >= 0) {
      ballsRemaining = Math.max(0, maxBalls - derivedBalls);
    }
  }

  return {
    inningsNumber,
    isEffectivelyCompleted,
    isChaseInnings: true,
    runsNeeded,
    ballsRemaining,
    crr,
    rrr,
    target
  };
}

function buildMatchupHeaderData(match = {}, data = {}, fallbackTitle = "Match Centre") {
  const teams = Array.isArray(data.teams) && data.teams.length >= 2
    ? data.teams
    : (Array.isArray(match.teams) ? match.teams : []);
  const teamDetails = Array.isArray(data.team_details) && data.team_details.length >= 2
    ? data.team_details
    : (Array.isArray(match.team_details) ? match.team_details : []);

  if (teams.length >= 2 || teamDetails.length >= 2) {
    const buildSide = idx => {
      const detail = teamDetails[idx] || {};
      const fullName = String(teams[idx] || detail.name || `T${idx + 1}`).trim();
      const identity = resolveTeamIdentity(fullName, detail);
      return {
        fullName: identity.displayName,
        shortName: identity.shortName,
        detail
      };
    };
    const leftTeam = buildSide(0);
    const rightTeam = buildSide(1);
    return {
      label: `${leftTeam.shortName} vs ${rightTeam.shortName}`,
      leftTeam,
      rightTeam
    };
  }

  return {
    label: String(fallbackTitle || "Match Centre").trim(),
    leftTeam: null,
    rightTeam: null
  };
}

function renderMcTopbar(matchup = "Match Centre", badgeLabel = "", badgeClass = "") {
  const matchupData = typeof matchup === "string"
    ? { label: matchup, leftTeam: null, rightTeam: null }
    : (matchup || { label: "Match Centre", leftTeam: null, rightTeam: null });

  const titleMarkup = matchupData.leftTeam && matchupData.rightTeam
    ? `
      <span class="mc-top-team">
        ${renderTeamLogoMarkup(matchupData.leftTeam.fullName, matchupData.leftTeam.detail, { size: "xs", decorative: true })}
        <span class="mc-top-code">${escapeHTML(matchupData.leftTeam.shortName)}</span>
      </span>
      <span class="mc-top-vs" aria-hidden="true">vs</span>
      <span class="mc-top-team">
        ${renderTeamLogoMarkup(matchupData.rightTeam.fullName, matchupData.rightTeam.detail, { size: "xs", decorative: true })}
        <span class="mc-top-code">${escapeHTML(matchupData.rightTeam.shortName)}</span>
      </span>`
    : `<span class="mc-top-matchup">${escapeHTML(matchupData.label)}</span>`;

  return `
    <div class="mc-topbar" id="mcTopbar">
      <button type="button" class="mc-top-back-btn" id="mcTopBackBtn" aria-label="Back to previous screen">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M19 12H5"/>
          <path d="m12 19-7-7 7-7"/>
        </svg>
      </button>
      <div class="mc-top-title-wrap" aria-label="${escapeHTML(matchupData.label)}">
        ${titleMarkup}
      </div>
      ${badgeLabel
        ? `<span class="mc-top-status ${escapeHTML(badgeClass)}" id="mcHeaderBadge">${escapeHTML(badgeLabel)}</span>`
        : `<span class="mc-top-status-spacer" aria-hidden="true"></span>`}
    </div>`;
}

function renderScoreStripTeamSide(team, side, powerplay = null) {
  const hasScore = team.runs !== null && team.runs !== undefined;
  const scoreDisplay = hasScore
    ? `${team.runs}${team.wickets !== null && team.wickets !== undefined ? `/${team.wickets}` : ""}`
    : "";
  const oversDisplay = team.overs !== null && team.overs !== undefined ? `${team.overs} ov` : "";
  const emblem = renderTeamLogoMarkup(team.fullName || team.short, team.detail || {}, { size: "sm" });
  const ppInline = side === "left" && hasScore && powerplay
    ? `<span class="mc-pp-badge is-${escapeHTML(powerplay.tone)}" title="${escapeHTML(powerplay.titleText || powerplay.badgeText)}" aria-label="${escapeHTML(powerplay.titleText || powerplay.badgeText)}">${escapeHTML(powerplay.shortLabel || powerplay.badgeText)}</span>`
    : "";

  return `
    <div class="tv-strip-team tv-strip-${side} ${team.isBatting ? "is-batting" : ""}">
      <div class="tv-strip-team-head">
        ${side === "left" ? emblem : ""}
        <span class="tv-strip-short" title="${escapeHTML(team.fullName)}">${escapeHTML(team.short)}</span>
        ${team.isBatting ? '<span class="tv-strip-bat-dot" aria-label="Batting"></span>' : ""}
        ${side === "right" ? emblem : ""}
      </div>
      ${hasScore
        ? `<div class="tv-strip-score-group">
            <strong class="tv-strip-score">${escapeHTML(scoreDisplay)}</strong>
            ${oversDisplay ? `<span class="tv-strip-overs">${escapeHTML(oversDisplay)}</span>` : ""}
            ${ppInline}
          </div>`
        : ""}
    </div>`;
}

function getCommentaryBallKey(item) {
  if (!item || typeof item !== "object") return "";
  const delivId = String(item.delivery_id ?? "").trim();
  if (delivId) return delivId;
  const inn = item.innings_id ?? "";
  const ball = item.ball ?? "";
  const ts = item.timestamp ?? "";
  const res = item.result ?? "";
  const txt = String(item.text || "").slice(0, 40);
  return `${inn}|${ball}|${ts}|${res}|${txt}`;
}

function isLegalDelivery(item) {
  if (!item || typeof item !== "object") return false;
  if (typeof item.is_legal_delivery === "boolean") {
    return item.is_legal_delivery;
  }
  const delivType = String(item.delivery_type || "").trim().toLowerCase();
  if (delivType === "wide" || delivType === "noball" || delivType === "no_ball" || delivType === "no-ball") {
    return false;
  }
  const res = String(item.result ?? "").trim().toUpperCase();
  if (res.startsWith("WD") || res.startsWith("NB")) {
    return false;
  }
  return true;
}

function parseBallCoordinate(ballVal) {
  const raw = String(ballVal ?? "").trim();
  const match = raw.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return { valid: false, overIdx: -1, ballPart: -1 };
  return {
    valid: true,
    overIdx: Number(match[1]),
    ballPart: Number(match[2] ?? 0)
  };
}

function getMiniProgressionRank(mini) {
  if (!mini || typeof mini !== "object") return null;
  const list = Array.isArray(mini.matchScoreDetails?.inningsScoreList) ? mini.matchScoreDetails.inningsScoreList : [];
  const inningsId = Number(mini.inningsId || list[list.length - 1]?.inningsId || 0);
  const ovBalls = oversToBallCount(mini.overs);
  const runs = Number(mini.batTeam?.teamScore ?? -1);
  const wickets = Number(mini.batTeam?.teamWkts ?? -1);
  const ts = Number(mini.timestamp || 0);
  return { inningsId, ovBalls, runs, wickets, ts };
}

function pickFresherMini(incomingMini, existingMini) {
  if (!incomingMini) return existingMini || null;
  if (!existingMini) return incomingMini;
  const a = getMiniProgressionRank(incomingMini);
  const b = getMiniProgressionRank(existingMini);
  if (a.inningsId !== b.inningsId) return a.inningsId > b.inningsId ? incomingMini : existingMini;
  if (a.ovBalls >= 0 && b.ovBalls >= 0 && a.ovBalls !== b.ovBalls) {
    return a.ovBalls > b.ovBalls ? incomingMini : existingMini;
  }
  if (a.runs !== b.runs) return a.runs > b.runs ? incomingMini : existingMini;
  if (a.wickets !== b.wickets) return a.wickets > b.wickets ? incomingMini : existingMini;
  if (a.ts && b.ts && a.ts !== b.ts) return a.ts > b.ts ? incomingMini : existingMini;
  return incomingMini;
}

function mergeMatchCommentaryProgression(matchId, incomingMini = null, incomingCommentary = []) {
  const key = String(matchId || "");
  if (!key) {
    return {
      mini: incomingMini,
      commentaryItems: Array.isArray(incomingCommentary) ? incomingCommentary : []
    };
  }

  let entry = matchLiveProgressionCache.get(key);
  if (!entry) {
    entry = {
      bestMini: null,
      ballsByInnings: new Map(),
      nonBallItems: []
    };
    matchLiveProgressionCache.set(key, entry);
  }

  entry.bestMini = pickFresherMini(incomingMini, entry.bestMini);

  const items = Array.isArray(incomingCommentary) ? incomingCommentary : [];
  const nonBalls = [];
  // Commentary API returns newest-first; iterate from oldest to newest to assign stable chronological arrival order
  for (let idx = items.length - 1; idx >= 0; idx -= 1) {
    const item = items[idx];
    if (!item || typeof item !== "object") continue;
    if (item.type !== "ball") {
      nonBalls.unshift(item);
      continue;
    }
    const innId = Number(item.innings_id || entry.bestMini?.inningsId || 1);
    if (!entry.ballsByInnings.has(innId)) {
      entry.ballsByInnings.set(innId, new Map());
    }
    const innMap = entry.ballsByInnings.get(innId);
    const ballKey = getCommentaryBallKey(item);
    const existing = innMap.get(ballKey);
    innMap.set(ballKey, {
      ...item,
      _seq: existing?._seq ?? innMap.size + 1
    });
  }
  if (nonBalls.length) {
    entry.nonBallItems = nonBalls;
  }

  const combinedBalls = [];
  entry.ballsByInnings.forEach(innMap => {
    innMap.forEach(ball => combinedBalls.push(ball));
  });
  // Keep newest-first ordering for Commentary tab compatibility
  combinedBalls.sort((a, b) => {
    const innDiff = Number(b.innings_id || 1) - Number(a.innings_id || 1);
    if (innDiff !== 0) return innDiff;
    const ca = parseBallCoordinate(a.ball);
    const cb = parseBallCoordinate(b.ball);
    if (ca.valid && cb.valid && ca.overIdx !== cb.overIdx) return cb.overIdx - ca.overIdx;
    const tsA = Number(a.timestamp || 0);
    const tsB = Number(b.timestamp || 0);
    if (tsA && tsB && tsA !== tsB) return tsB - tsA;
    if (ca.valid && cb.valid && ca.ballPart !== cb.ballPart) return cb.ballPart - ca.ballPart;
    return Number(b._seq || 0) - Number(a._seq || 0);
  });

  return {
    mini: entry.bestMini,
    commentaryItems: [...combinedBalls, ...entry.nonBallItems]
  };
}

function getActiveInningsBalls(commentaryItems = [], mini = null, explicitInningsId = null, matchId = null) {
  const targetInnings = Number(explicitInningsId || mini?.inningsId || 0);
  const storedMap = matchId
    ? matchLiveProgressionCache.get(String(matchId))?.ballsByInnings.get(targetInnings)
    : null;

  const rawFromList = (Array.isArray(commentaryItems) ? commentaryItems : []).filter(item => item && item.type === "ball");
  const sourcePool = [];
  if (storedMap && storedMap.size) {
    storedMap.forEach(item => sourcePool.push(item));
  }
  rawFromList.forEach(item => sourcePool.push(item));
  if (!sourcePool.length) return [];

  const resolvedInnings = targetInnings > 0 ? targetInnings : Number(rawFromList[0]?.innings_id || sourcePool[0]?.innings_id || 1);
  // Strict active innings filtering — never fall back to an older innings' deliveries
  const filtered = sourcePool.filter(item => Number(item.innings_id || resolvedInnings) === resolvedInnings);
  if (!filtered.length) return [];

  const seen = new Map();
  filtered.forEach((item, idx) => {
    const key = getCommentaryBallKey(item);
    if (!seen.has(key)) {
      seen.set(key, { item, reverseIdx: filtered.length - idx });
    }
  });

  const chronological = [...seen.values()].map(v => v.item);
  chronological.sort((a, b) => {
    const ca = parseBallCoordinate(a.ball);
    const cb = parseBallCoordinate(b.ball);
    if (ca.valid && cb.valid && ca.overIdx !== cb.overIdx) return ca.overIdx - cb.overIdx;
    const tsA = Number(a.timestamp || 0);
    const tsB = Number(b.timestamp || 0);
    if (tsA && tsB && tsA !== tsB) return tsA - tsB;
    if (ca.valid && cb.valid && ca.ballPart !== cb.ballPart) return ca.ballPart - cb.ballPart;
    return Number(a._seq || 0) - Number(b._seq || 0);
  });
  return chronological;
}

function getLatestEventBall(commentaryItems = [], mini = null, explicitInningsId = null, matchId = null) {
  const pool = getActiveInningsBalls(commentaryItems, mini, explicitInningsId, matchId);
  return pool.length ? pool[pool.length - 1] : null;
}

function formatLiveEventDisplay(ballItem, kind = "Live") {
  if (!ballItem) {
    if (kind === "Upcoming") {
      return {
        headline: "Match Scheduled",
        subtitle: "Live ball events will appear once play starts",
        ballLabel: "",
        tone: "idle"
      };
    }
    if (kind === "Completed") {
      return {
        headline: "Match Completed",
        subtitle: "Final match summary below",
        ballLabel: "",
        tone: "idle"
      };
    }
    return {
      headline: "Waiting for Delivery",
      subtitle: "Ball-by-ball updates sync automatically",
      ballLabel: "",
      tone: "idle"
    };
  }

  const raw = String(ballItem.result ?? "").trim().toUpperCase();
  let headline = raw || "Delivery";
  let tone = "run";

  if (raw === "0") {
    headline = "DOT BALL";
    tone = "dot";
  } else if (raw === "1") {
    headline = "1 Run";
    tone = "run";
  } else if (raw === "2") {
    headline = "2 Runs";
    tone = "run";
  } else if (raw === "3") {
    headline = "3 Runs";
    tone = "run";
  } else if (raw === "4") {
    headline = "FOUR!";
    tone = "four";
  } else if (raw === "6") {
    headline = "SIX!";
    tone = "six";
  } else if (raw === "W" || raw.startsWith("W+")) {
    headline = "WICKET!";
    tone = "wicket";
  } else if (raw.startsWith("WD")) {
    headline = raw === "WD" ? "WIDE" : `WIDE (${raw})`;
    tone = "extra";
  } else if (raw.startsWith("NB")) {
    headline = raw === "NB" ? "NO BALL" : `NO BALL (${raw})`;
    tone = "extra";
  } else if (raw === "B" || raw.startsWith("B+")) {
    headline = "BYE";
    tone = "extra";
  } else if (raw === "LB" || raw.startsWith("LB+")) {
    headline = "LEG BYE";
    tone = "extra";
  } else if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    headline = `${n} ${n === 1 ? "Run" : "Runs"}`;
    tone = "run";
  }

  const bowler = String(ballItem.bowler || "").trim();
  const ballNum = String(ballItem.ball || "").trim();
  const textSnippet = String(ballItem.text || "").replace(/\s+/g, " ").trim();
  let subtitle = bowler;
  if (!subtitle && textSnippet) {
    subtitle = textSnippet.length > 68 ? `${textSnippet.slice(0, 65)}...` : textSnippet;
  }

  return {
    headline,
    subtitle: subtitle || (ballNum ? `Ball ${ballNum}` : "Latest delivery"),
    ballLabel: ballNum ? `Over ${ballNum}` : "",
    tone
  };
}

function parseDeliveryRuns(item) {
  const raw = String(item?.result ?? "").trim().toUpperCase();
  if (!raw || raw === "0" || raw === "W") return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw.startsWith("WD") || raw.startsWith("NB")) {
    const extraMatch = raw.match(/(?:WD|NB)\s*\+\s*(\d+)|(?:WD|NB)(\d+)/);
    const added = extraMatch ? Number(extraMatch[1] || extraMatch[2] || 0) : 0;
    return 1 + added;
  }
  const suffixNum = raw.match(/^(?:B|LB|W)\s*\+?\s*(\d+)$/);
  if (suffixNum) return Number(suffixNum[1]);
  if (raw === "B" || raw === "LB") return 1;
  return 0;
}

function groupBallsIntoOvers(balls = [], scoreOvBalls = -1) {
  const groups = new Map();

  balls.forEach(item => {
    const coord = parseBallCoordinate(item.ball);
    if (!coord.valid || coord.overIdx < 0) return;
    const overIdx = coord.overIdx;
    const displayOverNumber = overIdx + 1;
    if (!groups.has(overIdx)) {
      groups.set(overIdx, {
        overIdx,
        displayOverNumber,
        overLabel: `Ov ${displayOverNumber}`,
        deliveries: [],
        legalBallCount: 0,
        totalRuns: 0,
        isCurrent: false,
        isComplete: false,
        isPartialOlder: false
      });
    }
    const group = groups.get(overIdx);
    group.deliveries.push(item);
    if (isLegalDelivery(item)) {
      group.legalBallCount += 1;
    }
    group.totalRuns += parseDeliveryRuns(item);
  });

  const sorted = [...groups.values()].sort((a, b) => a.overIdx - b.overIdx);
  const expectedFromScore = scoreOvBalls > 0
    ? (scoreOvBalls % 6 === 0 ? scoreOvBalls / 6 : Math.floor(scoreOvBalls / 6) + 1)
    : 0;
  const latestBallOver = sorted.length ? sorted[sorted.length - 1].displayOverNumber : 0;
  const currentOverNumber = Math.max(expectedFromScore, latestBallOver);

  sorted.forEach(group => {
    group.isCurrent = currentOverNumber > 0 && group.displayOverNumber === currentOverNumber;
    group.isComplete = group.legalBallCount >= 6 || (scoreOvBalls > 0 && scoreOvBalls >= group.displayOverNumber * 6);
    group.isPartialOlder = !group.isCurrent && group.legalBallCount < 6 && group.displayOverNumber < currentOverNumber;
  });

  return {
    allOversGroups: sorted,
    currentOverNumber,
    currentOverGroup: currentOverNumber > 0
      ? (sorted.find(g => g.displayOverNumber === currentOverNumber) || null)
      : null
  };
}

function resolveRibbonState({ matchId = null, inningsInfo = null, mini = null, commentaryItems = [] }) {
  const activeInningsId = Number(inningsInfo?.inningsNumber || mini?.inningsId || 0);
  if (activeInningsId <= 0) {
    return {
      activeInningsId: 0,
      allOversGroups: [],
      currentOverNumber: 0,
      currentOverGroup: null,
      isSyncingCurrentOver: false
    };
  }

  const activeBalls = getActiveInningsBalls(commentaryItems, mini, activeInningsId, matchId);
  const leftOversBalls = oversToBallCount(inningsInfo?.leftTeam?.overs);
  const miniOversBalls = Number(mini?.inningsId || activeInningsId) === activeInningsId
    ? oversToBallCount(mini?.overs)
    : -1;
  const scoreOvBalls = Math.max(leftOversBalls, miniOversBalls);
  const grouped = groupBallsIntoOvers(activeBalls, scoreOvBalls);

  return {
    activeInningsId,
    allOversGroups: grouped.allOversGroups,
    currentOverNumber: grouped.currentOverNumber,
    currentOverGroup: grouped.currentOverGroup,
    isSyncingCurrentOver: grouped.currentOverNumber > 0 && !grouped.currentOverGroup
  };
}

function extractReliableOdds(data, mini) {
  const candidates = [
    mini?.winProbability,
    mini?.win_probability,
    mini?.odds,
    mini?.projections,
    mini?.prediction,
    mini?.predictedScore,
    data?.winProbability,
    data?.win_probability,
    data?.odds,
    data?.projections,
    data?.prediction
  ];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const entries = Object.entries(candidate).filter(([, v]) => v !== null && v !== undefined && v !== "");
    if (entries.length) return entries;
  }
  return null;
}

function updateLiveEventScreen(eventEl, latestBall, kind) {
  if (!eventEl) return;

  const isLive = kind === "Live";
  const latestBallId = latestBall ? getCommentaryBallKey(latestBall) : null;
  const isNewDelivery = Boolean(latestBallId && lastLiveEventDeliveryId && latestBallId !== lastLiveEventDeliveryId);
  if (latestBallId) {
    lastLiveEventDeliveryId = latestBallId;
  }

  const display = formatLiveEventDisplay(latestBall, kind);
  const contextEl = eventEl.querySelector(".mc-live-event-context");
  const liveTagEl = eventEl.querySelector(".mc-live-event-tag");
  const centerEl = eventEl.querySelector(".mc-live-event-center");
  const headlineEl = eventEl.querySelector(".mc-live-event-headline");
  const subEl = eventEl.querySelector(".mc-live-event-sub");

  if (contextEl) {
    contextEl.textContent = display.ballLabel || (isLive ? "LIVE FEED" : kind.toUpperCase());
  }

  if (liveTagEl) {
    if (isLive) {
      liveTagEl.className = "mc-live-event-tag is-live";
      liveTagEl.innerHTML = '<span class="mc-live-dot" aria-hidden="true"></span><span>LIVE</span>';
      liveTagEl.hidden = false;
    } else {
      liveTagEl.className = "mc-live-event-tag is-static";
      liveTagEl.textContent = kind === "Completed" ? "FINISHED" : "UPCOMING";
      liveTagEl.hidden = false;
    }
  }

  if (headlineEl && headlineEl.textContent !== display.headline) {
    headlineEl.textContent = display.headline;
  }
  if (subEl && subEl.textContent !== display.subtitle) {
    subEl.textContent = display.subtitle;
  }

  if (centerEl) {
    centerEl.dataset.tone = display.tone;
    if (isNewDelivery) {
      centerEl.classList.remove("is-animating");
      void centerEl.offsetWidth;
      centerEl.classList.add("is-animating");
    }
  }
}

function readLocalPollVotes() {
  try {
    const raw = window.localStorage?.getItem(POLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getLocalMatchVote(matchId) {
  const key = String(matchId || "").trim();
  if (!key) return null;
  if (localPollVoteMemory.has(key)) {
    return localPollVoteMemory.get(key) || null;
  }
  const stored = readLocalPollVotes();
  const entry = stored[key];
  if (entry && typeof entry === "object" && entry.teamKey) {
    localPollVoteMemory.set(key, entry);
    return entry;
  }
  return null;
}

function saveLocalMatchVote(matchId, teamObj) {
  const key = String(matchId || "").trim();
  if (!key || !teamObj || !teamObj.teamKey) return null;
  const record = {
    teamKey: String(teamObj.teamKey),
    shortName: String(teamObj.shortName || ""),
    fullName: String(teamObj.fullName || ""),
    votedAt: Date.now()
  };
  localPollVoteMemory.set(key, record);
  try {
    const all = readLocalPollVotes();
    all[key] = record;
    window.localStorage?.setItem(POLL_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // In-memory fallback already updated above
  }
  return record;
}

function normalizeCandidatePlayer(item) {
  if (!item) return null;
  if (typeof item === "string") {
    const name = item.trim();
    return name ? { name, role: "", order: null, meta: null } : null;
  }
  if (typeof item === "object") {
    const name = String(item.name || item.batName || item.playerName || item.fullName || "").trim();
    if (!name) return null;
    const rawOrder = item.batOrder ?? item.battingOrder ?? item.batting_order ?? item.order ?? item.position;
    const orderNum = rawOrder !== undefined && rawOrder !== null && rawOrder !== "" && Number.isFinite(Number(rawOrder))
      ? Number(rawOrder)
      : null;
    return {
      name,
      role: String(item.role || item.playingRole || item.playing_role || "").trim(),
      order: orderNum,
      meta: item
    };
  }
  return null;
}

function extractYetToBatData({ data = {}, mini = null, inningsInfo = null, activeBatters = [], kind = "Live" } = {}) {
  const activeTeamId = Number(mini?.batTeam?.teamId || inningsInfo?.leftTeam?.detail?.id || 0) || null;
  const activeShort = normalizeTeamToken(inningsInfo?.leftTeam?.short || "");
  const activeFull = normalizeTeamLookupKey(inningsInfo?.leftTeam?.fullName || "");
  const opposingTeamId = Number(inningsInfo?.rightTeam?.detail?.id || 0) || null;
  const opposingShort = normalizeTeamToken(inningsInfo?.rightTeam?.short || "");
  const opposingFull = normalizeTeamLookupKey(inningsInfo?.rightTeam?.fullName || "");
  const activeInningsId = Number(inningsInfo?.inningsNumber || mini?.inningsId || 0);

  const checkTeamOwnership = meta => {
    if (!meta || typeof meta !== "object") return null;
    const mTeamId = Number(meta.teamId || meta.team_id || meta.batTeamId || 0) || null;
    const mShort = normalizeTeamToken(meta.teamShortName || meta.batTeamName || meta.short_name || meta.shortName || "");
    const mName = normalizeTeamLookupKey(meta.teamName || meta.batTeamName || meta.team || "");

    if (mTeamId && opposingTeamId && mTeamId === opposingTeamId && mTeamId !== activeTeamId) return false;
    if (mShort && opposingShort && mShort === opposingShort && mShort !== activeShort) return false;
    if (mName && opposingFull && mName === opposingFull && mName !== activeFull) return false;

    if (mTeamId && activeTeamId) return mTeamId === activeTeamId;
    if (mShort && activeShort && mShort === activeShort) return true;
    if (mName && (mName === activeFull || normalizeTeamToken(mName) === activeShort)) return true;
    if (mTeamId || mShort || mName) return false;
    return null;
  };

  // Build normalized set of players who have already batted (active or dismissed in current innings)
  const battedSet = new Set();
  const addBattedName = rawName => {
    const norm = normalizePlayerName(String(rawName || "").trim());
    if (norm) battedSet.add(norm);
  };

  (Array.isArray(activeBatters) ? activeBatters : []).forEach(b => addBattedName(b?.name));
  addBattedName(mini?.batsmanStriker?.name || mini?.batsmanStriker?.batName);
  addBattedName(mini?.batsmanNonStriker?.name || mini?.batsmanNonStriker?.batName);

  const liveBatting = Array.isArray(data?.batting) ? data.batting : [];
  liveBatting.forEach(entry => {
    if (!entry || typeof entry !== "object") return;
    if (checkTeamOwnership(entry) === false) return;
    const entryInn = Number(entry.innings || entry.innings_id || entry.inningsId || 0);
    if (entryInn > 0 && activeInningsId > 0 && entryInn !== activeInningsId) return;
    addBattedName(entry.name || entry.batName || entry.playerName);
  });

  const lastWktParsed = parseLastWicketInfo(mini, data, activeInningsId, activeBatters);
  if (lastWktParsed?.name) addBattedName(lastWktParsed.name);
  if (mini?.lastWicket) {
    const rawLw = String(mini.lastWicket).trim();
    const lwName = stripDismissalFromText(rawLw.split(/\s{2,}|\s+\d+\(/)[0] || "");
    addBattedName(lwName);
  }

  const nextHintRaw = String(
    mini?.nextBatter?.name || mini?.nextBatter || mini?.next_batter?.name || mini?.next_batter ||
    data?.nextBatter?.name || data?.nextBatter || data?.next_batter?.name || data?.next_batter || ""
  ).trim();
  const nextHintNorm = normalizePlayerName(nextHintRaw);

  const activeWkts = Number(mini?.batTeam?.teamWkts ?? inningsInfo?.leftTeam?.wickets ?? 0);
  const isAllOut = Number.isFinite(activeWkts) && activeWkts >= 10;

  const finalizeList = (rawCandidates, { ordered = false, explicitSource = false } = {}) => {
    const seen = new Set();
    const players = [];
    for (const raw of rawCandidates) {
      const p = normalizeCandidatePlayer(raw);
      if (!p) continue;
      if (p.meta && checkTeamOwnership(p.meta) === false) continue;
      const norm = normalizePlayerName(p.name);
      if (!norm || battedSet.has(norm) || seen.has(norm)) continue;
      seen.add(norm);
      players.push(p);
    }

    if (!players.length) return null;

    let hasReliableNext = ordered;
    const allHaveOrder = players.every(p => p.order !== null && Number.isFinite(p.order));
    if (allHaveOrder) {
      players.sort((a, b) => a.order - b.order);
      hasReliableNext = true;
    } else if (nextHintNorm) {
      const idx = players.findIndex(p => normalizePlayerName(p.name) === nextHintNorm);
      if (idx > 0) {
        const [picked] = players.splice(idx, 1);
        players.unshift(picked);
        hasReliableNext = true;
      } else if (idx === 0) {
        hasReliableNext = true;
      }
    }

    return { players, hasReliableNext, explicitSource };
  };

  // Source 1: Explicit ordered yetToBat / yet_to_bat arrays
  const activeBatInnObjs = [
    ...(Array.isArray(mini?.batTeamScoreObj?.teamInningsArray) ? mini.batTeamScoreObj.teamInningsArray : []),
    ...(Array.isArray(mini?.matchScoreDetails?.inningsScoreList) ? mini.matchScoreDetails.inningsScoreList : []),
    ...(Array.isArray(data?.innings) ? data.innings : [])
  ].filter(inn => {
    if (!inn || typeof inn !== "object") return false;
    const innNum = Number(inn.inningsId || inn.innings || 0);
    if (innNum > 0 && activeInningsId > 0 && innNum !== activeInningsId) return false;
    return checkTeamOwnership(inn) !== false;
  });

  const explicitYetToBatLists = [
    mini?.yetToBat,
    mini?.yet_to_bat,
    mini?.batTeamScoreObj?.yetToBat,
    mini?.batTeamScoreObj?.yet_to_bat,
    ...activeBatInnObjs.map(i => i.yetToBat || i.yet_to_bat),
    data?.yetToBat,
    data?.yet_to_bat
  ];

  for (const list of explicitYetToBatLists) {
    if (!Array.isArray(list) || !list.length) continue;
    const res = finalizeList(list, { ordered: true, explicitSource: true });
    if (res) {
      return {
        visible: kind === "Live" || !isAllOut,
        players: res.players,
        hasReliableNext: res.hasReliableNext,
        isAllOut,
        sourceType: "yetToBat",
        missingReason: ""
      };
    }
  }

  // Source 2: Explicit batting order in active innings
  const explicitOrderLists = [
    mini?.battingOrder,
    mini?.batting_order,
    mini?.batTeamScoreObj?.battingOrder,
    mini?.batTeamScoreObj?.batting_order,
    ...activeBatInnObjs.map(i => i.battingOrder || i.batting_order || i.batsmenData),
    data?.battingOrder,
    data?.batting_order
  ];

  for (const container of explicitOrderLists) {
    let list = null;
    if (Array.isArray(container)) {
      list = container;
    } else if (container && typeof container === "object") {
      // Check keyed map by teamId / shortName / fullName
      for (const [k, v] of Object.entries(container)) {
        if (!Array.isArray(v)) continue;
        const kNorm = normalizeTeamLookupKey(k);
        const kTok = normalizeTeamToken(k);
        if ((activeTeamId && Number(k) === activeTeamId) || (activeShort && kTok === activeShort) || (activeFull && kNorm === activeFull)) {
          list = v;
          break;
        }
      }
    }
    if (Array.isArray(list) && list.length) {
      const res = finalizeList(list, { ordered: true, explicitSource: true });
      if (res) {
        return {
          visible: kind === "Live" || !isAllOut,
          players: res.players,
          hasReliableNext: res.hasReliableNext,
          isAllOut,
          sourceType: "battingOrder",
          missingReason: ""
        };
      }
    }
  }

  // Source 3: Explicit Playing XI strictly matched to the active batting team (NEVER tour squads)
  const xiContainers = [
    mini?.playingXI,
    mini?.playing_xi,
    mini?.batTeamScoreObj?.playingXI,
    mini?.batTeamScoreObj?.playing_xi,
    data?.playingXI,
    data?.playing_xi,
    data?.lineups
  ];

  for (const container of xiContainers) {
    if (!container) continue;
    let xiList = null;
    if (Array.isArray(container)) {
      const teamMatchedItems = container.filter(item => item && typeof item === "object" && checkTeamOwnership(item) === true);
      if (teamMatchedItems.length) {
        xiList = teamMatchedItems;
      } else {
        // Check array of team lineup blocks [{ teamId, teamName, players }]
        const teamBlock = container.find(item => item && typeof item === "object" && Array.isArray(item.players || item.playing_xi) && checkTeamOwnership(item) === true);
        if (teamBlock) xiList = teamBlock.players || teamBlock.playing_xi;
      }
    } else if (typeof container === "object") {
      for (const [k, v] of Object.entries(container)) {
        const listCandidate = Array.isArray(v) ? v : (Array.isArray(v?.players) ? v.players : null);
        if (!listCandidate) continue;
        const kNorm = normalizeTeamLookupKey(k);
        const kTok = normalizeTeamToken(k);
        const objOwned = v && typeof v === "object" && !Array.isArray(v) ? checkTeamOwnership(v) : null;
        if (
          objOwned === true ||
          (activeTeamId && Number(k) === activeTeamId) ||
          (activeShort && kTok === activeShort) ||
          (activeFull && kNorm === activeFull)
        ) {
          xiList = listCandidate;
          break;
        }
      }
    }

    if (Array.isArray(xiList) && xiList.length) {
      const res = finalizeList(xiList, { ordered: false, explicitSource: false });
      if (res) {
        return {
          visible: kind === "Live",
          players: res.players,
          hasReliableNext: res.hasReliableNext,
          isAllOut,
          sourceType: "playingXI",
          missingReason: ""
        };
      }
    }
  }

  if (kind !== "Live") {
    return {
      visible: false,
      players: [],
      hasReliableNext: false,
      isAllOut,
      sourceType: "none",
      missingReason: ""
    };
  }

  return {
    visible: true,
    players: [],
    hasReliableNext: false,
    isAllOut,
    sourceType: "unavailable",
    missingReason: isAllOut
      ? "All batters have batted in this innings."
      : "Remaining batting order is unavailable — the current live score and commentary feed does not provide Playing XI, batting order, or Yet to Bat player data."
  };
}

function extractGenuinePoll(data = {}, mini = null) {
  const candidate = data?.poll || data?.whoWillWin || mini?.poll || mini?.whoWillWin || null;
  if (!candidate || typeof candidate !== "object") return null;
  const options = Array.isArray(candidate.options) ? candidate.options : null;
  if (!options || options.length < 2) return null;
  const valid = options.filter(opt => opt && String(opt.label || opt.team || "").trim());
  return valid.length >= 2 ? { question: String(candidate.question || "Who Will Win?").trim(), options: valid } : null;
}

function buildMatchPollTeams(match = {}, data = {}) {
  const title = data?.title || match?.title || "";
  const matchup = buildMatchupHeaderData(match, data, title);
  if (!matchup.leftTeam || !matchup.rightTeam) return [];
  return [matchup.leftTeam, matchup.rightTeam].map(team => ({
    teamKey: normalizeTeamLookupKey(team.fullName || team.shortName) || normalizeTeamToken(team.shortName),
    shortName: team.shortName,
    fullName: team.fullName,
    detail: team.detail || {}
  }));
}

function extractCurrentBowler(mini = null, inningsInfo = null, kind = "Live") {
  if (!mini || kind === "Upcoming") return null;
  const miniInningsId = Number(mini.inningsId || 0);
  const activeInningsId = Number(inningsInfo?.inningsNumber || 0);
  if (miniInningsId > 0 && activeInningsId > 0 && miniInningsId !== activeInningsId) {
    return null;
  }
  const bowler = mini.bowlerStriker;
  const name = String(bowler?.name || "").trim();
  if (!name) return null;
  return {
    name,
    overs: bowler.overs ?? "—",
    runs: bowler.runs ?? "—",
    wickets: bowler.wickets ?? "—",
    economy: bowler.economy ?? "—"
  };
}

function updateLiveTabUI({ match = {}, data = {}, mini = null, commentaryItems = [], kind = "Live" }) {
  const eventEl = document.getElementById("mcLiveEventPanel");
  const stripEl = document.getElementById("mcLiveScoreStrip");
  const statusEl = document.getElementById("mcLiveStatusBar");
  const overEl = document.getElementById("mcLiveOverProgress");
  const chaseEl = document.getElementById("mcLiveChasePanel");
  const oddsEl = document.getElementById("mcLiveOddsPanel");
  const battingEl = document.getElementById("mcLiveBattingBody");
  const battingFooterEl = document.getElementById("mcLiveBattingFooter");
  const bowlerEl = document.getElementById("mcLiveBowlerBody");

  if (!stripEl) return;

  const inningsInfo = resolveInningsDisplay(match, data, mini, kind);
  const chase = extractChaseMetrics(mini, data, inningsInfo, kind);
  const effectiveKind = chase.isEffectivelyCompleted ? "Completed" : kind;
  const powerplay = extractPowerplayInfo(match, data, mini, inningsInfo, effectiveKind);
  const statusText = String(
    mini?.customStatus ||
    mini?.matchScoreDetails?.customStatus ||
    mini?.status ||
    data.status ||
    (effectiveKind === "Upcoming" ? formatUpcomingTiming(match) : "")
  ).trim();
  const activeInningsId = Number(inningsInfo.inningsNumber || mini?.inningsId || 0);
  const latestBall = getLatestEventBall(commentaryItems, mini, activeInningsId, currentOpenMatchId);

  // 1. Live Ball Event Display + Attached White Scoreboard Strip (with inline PP badge) + Status
  updateLiveEventScreen(eventEl, latestBall, effectiveKind);

  stripEl.innerHTML = `
    ${renderScoreStripTeamSide(inningsInfo.leftTeam, "left", powerplay)}
    <div class="tv-strip-vs" aria-hidden="true">vs</div>
    ${renderScoreStripTeamSide(inningsInfo.rightTeam, "right", null)}
  `;

  if (statusEl) {
    const hasStatus = Boolean(statusText);
    statusEl.hidden = !hasStatus;
    statusEl.textContent = statusText;
    statusEl.classList.toggle("is-chase", chase.isChaseInnings && !chase.isEffectivelyCompleted && chase.runsNeeded !== null && chase.runsNeeded > 0);
  }

  // 2. Compact Current Over Ribbon + All Overs Expand Control
  if (overEl) {
    const ribbon = resolveRibbonState({
      matchId: currentOpenMatchId,
      inningsInfo,
      mini,
      commentaryItems
    });
    const hasAnyOvers = ribbon.allOversGroups.length > 0;
    const expandIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`;
    const allOversBtn = hasAnyOvers
      ? `<button type="button" class="mc-all-overs-btn" id="mcAllOversBtn" aria-label="View all overs"><span>All Overs</span>${expandIcon}</button>`
      : "";

    if (ribbon.currentOverGroup) {
      const group = ribbon.currentOverGroup;
      const latestDelivery = group.deliveries[group.deliveries.length - 1];
      const ribbonKey = `${currentOpenMatchId || ""}:${ribbon.activeInningsId}:${group.overIdx}:${getCommentaryBallKey(latestDelivery)}`;

      overEl.hidden = false;
      overEl.innerHTML = `
        <div class="mc-over-ribbon-row">
          <div class="mc-over-ribbon-track" id="mcLiveOverTrack" aria-label="Current over ball by ball">
            <div class="mc-ribbon-over-group is-current">
              <span class="mc-ribbon-over-label is-current">${escapeHTML(group.overLabel)}</span>
              <div class="mc-ribbon-balls">
                ${group.deliveries.map(ball => {
                  const res = String(ball.result || "?");
                  return `<span class="tv-ball-chip ${getBallClass(res)}" title="Ball ${escapeHTML(String(ball.ball || ""))}">${escapeHTML(res)}</span>`;
                }).join("")}
              </div>
              <span class="mc-ribbon-over-total" aria-label="Over total">${escapeHTML(String(group.totalRuns))} ${group.totalRuns === 1 ? "run" : "runs"}</span>
            </div>
          </div>
          ${allOversBtn}
        </div>`;

      const trackEl = document.getElementById("mcLiveOverTrack");
      if (trackEl && ribbonKey !== lastLiveRibbonScrollKey) {
        lastLiveRibbonScrollKey = ribbonKey;
        trackEl.scrollLeft = trackEl.scrollWidth;
      }
    } else if (effectiveKind === "Live" && ribbon.isSyncingCurrentOver) {
      overEl.hidden = false;
      overEl.innerHTML = `
        <div class="mc-over-ribbon-row">
          <div class="mc-ribbon-neutral-wrap">
            <span class="mc-ribbon-over-label is-current">Ov ${escapeHTML(String(ribbon.currentOverNumber))}</span>
            <span class="mc-ribbon-neutral">Deliveries updating…</span>
          </div>
          ${allOversBtn}
        </div>`;
    } else if (effectiveKind === "Live") {
      overEl.hidden = false;
      overEl.innerHTML = `
        <div class="mc-over-ribbon-row">
          <span class="mc-ribbon-neutral">Waiting for delivery progression</span>
          ${allOversBtn}
        </div>`;
    } else {
      overEl.hidden = true;
      overEl.innerHTML = "";
    }

    const btn = document.getElementById("mcAllOversBtn");
    if (btn) {
      btn.addEventListener("click", () => {
        openAllOversPage(ribbon.activeInningsId);
      });
    }
  }

  // 3. Run Rate and Balls Remaining — ONE horizontal white row
  if (chaseEl) {
    const rawCrr = chase.crr;
    const hasCrr = rawCrr !== null && rawCrr !== undefined && rawCrr !== "" && !Number.isNaN(Number(rawCrr));
    const formattedCrr = hasCrr
      ? Number(rawCrr).toFixed(2)
      : (rawCrr !== null && rawCrr !== undefined && rawCrr !== "" ? String(rawCrr) : "");
    const hasBallsRem = chase.ballsRemaining !== null && chase.ballsRemaining !== undefined;

    if (formattedCrr || hasBallsRem) {
      chaseEl.hidden = false;
      chaseEl.innerHTML = `
        ${formattedCrr ? `<span class="mc-metric-pair mc-metric-left">Run Rate: <strong>${escapeHTML(formattedCrr)}</strong></span>` : "<span></span>"}
        ${hasBallsRem ? `<span class="mc-metric-pair mc-metric-right">Balls Rem: <strong>${escapeHTML(String(chase.ballsRemaining))}</strong></span>` : ""}`;
    } else {
      chaseEl.hidden = true;
      chaseEl.innerHTML = "";
    }
  }

  // 4. Win Probability & Predictions (strictly hidden when unavailable)
  if (oddsEl) {
    const oddsEntries = extractReliableOdds(data, mini);
    if (oddsEntries) {
      oddsEl.hidden = false;
      oddsEl.innerHTML = `
        <div class="mc-pred-grid">
          ${oddsEntries.map(([k, v]) => `
            <div class="mc-pred-item">
              <span class="mc-pred-label">${escapeHTML(String(k))}</span>
              <strong class="mc-pred-val">${escapeHTML(String(v))}</strong>
            </div>`).join("")}
        </div>`;
    } else {
      oddsEl.hidden = true;
      oddsEl.innerHTML = "";
    }
  }

  // 5 & 6. Batting Table + Unified Partnership & Last Wicket Footer Row (Batter Name + Runs(Balls) ONLY)
  const activeBatters = extractActiveBatters(mini, data, effectiveKind);
  if (battingEl) {
    if (activeBatters.length) {
      const batSvg = `<svg class="striker-bat-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(42 12 12)"><rect x="10.85" y="1.6" width="2.3" height="6.4" rx="1.1" fill="currentColor" opacity="0.88"/><path d="M10.85 7.7L9.05 9.65v10.85c0 1.05 1.32 1.85 2.95 1.85s2.95-.8 2.95-1.85V9.65L13.15 7.7h-2.3z" fill="currentColor"/><path d="M12 9.4v11.1" stroke="#ffffff" stroke-width="1.05" stroke-linecap="round" opacity="0.48"/></g></svg>`;
      battingEl.innerHTML = `
        <div class="mc-table-scroll mc-table-flush">
          <table class="score-table mc-live-table mc-live-batting-table">
            <thead>
              <tr>
                <th>Batter</th>
                <th>R</th>
                <th>B</th>
                <th>4s</th>
                <th>6s</th>
                <th>SR</th>
              </tr>
            </thead>
            <tbody>
              ${activeBatters.map(b => `
                <tr class="${b.isStriker ? "mc-striker-row" : "mc-nonstriker-row"}">
                  <td>
                    <span class="mc-batter-name">
                      <span class="mc-batter-text">${escapeHTML(b.name)}</span>
                      ${b.isStriker ? `<span class="striker-badge" aria-label="Striker" title="Striker">${batSvg}</span>` : ""}
                    </span>
                  </td>
                  <td><strong>${escapeHTML(String(b.runs))}</strong></td>
                  <td>${escapeHTML(String(b.balls))}</td>
                  <td>${escapeHTML(String(b.fours))}</td>
                  <td>${escapeHTML(String(b.sixes))}</td>
                  <td>${escapeHTML(String(b.sr))}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`;
    } else {
      battingEl.innerHTML = `<p class="mc-live-muted-msg">${effectiveKind === "Upcoming" ? "Active batters will appear once play begins." : "Active batter data is not available."}</p>`;
    }
  }

  if (battingFooterEl) {
    const partnership = mini?.partnerShip;
    const hasPartnership = effectiveKind === "Live" && activeBatters.length > 0 && partnership &&
      partnership.runs !== undefined && partnership.runs !== null &&
      partnership.balls !== undefined && partnership.balls !== null;
    const lastWkt = effectiveKind !== "Upcoming"
      ? parseLastWicketInfo(mini, data, inningsInfo.inningsNumber, activeBatters)
      : null;

    if (hasPartnership || lastWkt) {
      const pshipMarkup = hasPartnership
        ? `<span class="mc-bf-item mc-bf-pship">P'ship: <strong>${escapeHTML(String(partnership.runs))}(${escapeHTML(String(partnership.balls))})</strong></span>`
        : "";
      let lwMarkup = "";
      if (lastWkt) {
        const hasScore = lastWkt.runs !== null && lastWkt.runs !== undefined && lastWkt.balls !== null && lastWkt.balls !== undefined;
        const scorePart = hasScore ? ` ${escapeHTML(String(lastWkt.runs))}(${escapeHTML(String(lastWkt.balls))})` : "";
        lwMarkup = `<span class="mc-bf-item mc-bf-lw">L' Wkt: <strong>${escapeHTML(lastWkt.name)}</strong>${scorePart}</span>`;
      }

      battingFooterEl.hidden = false;
      battingFooterEl.innerHTML = `${pshipMarkup}${lwMarkup}`;
    } else {
      battingFooterEl.hidden = true;
      battingFooterEl.innerHTML = "";
    }
  }

  // 7. Compact Single-Row Current Bowler Table (Bowler | O | R | Wkt | Econ)
  const bowlerCard = document.getElementById("mcLiveBowlerCard");
  if (bowlerCard && bowlerEl) {
    const bowler = extractCurrentBowler(mini, inningsInfo, effectiveKind);
    if (bowler) {
      bowlerCard.hidden = false;
      bowlerEl.innerHTML = `
        <div class="mc-table-scroll mc-table-flush">
          <table class="score-table mc-live-table mc-bowling-table">
            <thead>
              <tr>
                <th>Bowler</th>
                <th>O</th>
                <th>R</th>
                <th>Wkt</th>
                <th>Econ</th>
              </tr>
            </thead>
            <tbody>
              <tr class="mc-bowler-current-row">
                <td>
                  <span class="mc-bowler-name-wrap">
                    <strong class="mc-bowler-name">${escapeHTML(bowler.name)}</strong>
                    <span class="mc-bowler-dot" aria-label="Current bowler" title="Current bowler"></span>
                  </span>
                </td>
                <td>${escapeHTML(String(bowler.overs))}</td>
                <td>${escapeHTML(String(bowler.runs))}</td>
                <td><strong>${escapeHTML(String(bowler.wickets))}</strong></td>
                <td>${escapeHTML(String(bowler.economy))}</td>
              </tr>
            </tbody>
          </table>
        </div>`;
    } else {
      bowlerCard.hidden = true;
      bowlerEl.innerHTML = "";
    }
  }

  // 8. Yet to Bat (directly below Current Bowler, above Who Will Win?)
  const yetToBatCard = document.getElementById("mcLiveYetToBatCard");
  const yetToBatEl = document.getElementById("mcLiveYetToBatBody");
  const yetToBatTeamTag = document.getElementById("mcLiveYetToBatTeam");
  if (yetToBatCard && yetToBatEl) {
    const ytb = extractYetToBatData({
      match,
      data,
      mini,
      inningsInfo,
      activeBatters,
      kind: effectiveKind
    });

    if (ytb.visible) {
      yetToBatCard.hidden = false;
      if (yetToBatTeamTag) {
        const teamShort = inningsInfo?.leftTeam?.short || "";
        yetToBatTeamTag.textContent = teamShort;
        yetToBatTeamTag.hidden = !teamShort;
      }

      if (ytb.players.length) {
        if (ytb.hasReliableNext) {
          const nextBatter = ytb.players[0];
          const remaining = ytb.players.slice(1);
          yetToBatEl.innerHTML = `
            <div class="mc-ytb-next">
              <span class="mc-ytb-next-badge">Next Batter</span>
              <strong class="mc-ytb-next-name">${escapeHTML(nextBatter.name)}${nextBatter.role ? ` <span class="mc-ytb-role">(${escapeHTML(nextBatter.role)})</span>` : ""}</strong>
            </div>
            ${remaining.length ? `
              <div class="mc-ytb-lineup" aria-label="Remaining batting lineup">
                ${remaining.map(p => `<span class="mc-ytb-player">${escapeHTML(p.name)}${p.role ? ` <span class="mc-ytb-role">(${escapeHTML(p.role)})</span>` : ""}</span>`).join('<span class="mc-ytb-sep" aria-hidden="true">, </span>')}
              </div>` : ""}`;
        } else {
          yetToBatEl.innerHTML = `
            <div class="mc-ytb-lineup" aria-label="Remaining batting lineup">
              ${ytb.players.map(p => `<span class="mc-ytb-player">${escapeHTML(p.name)}${p.role ? ` <span class="mc-ytb-role">(${escapeHTML(p.role)})</span>` : ""}</span>`).join('<span class="mc-ytb-sep" aria-hidden="true">, </span>')}
            </div>`;
        }
      } else {
        yetToBatEl.innerHTML = `<p class="mc-ytb-unavailable">${escapeHTML(ytb.missingReason)}</p>`;
      }
    } else {
      yetToBatCard.hidden = true;
      yetToBatEl.innerHTML = "";
    }
  }

  // 9. Who Will Win? — Two-Team Poll (directly below Yet to Bat)
  const pollCard = document.getElementById("mcLivePollCard");
  const pollEl = document.getElementById("mcLivePollBody");
  const pollModeNote = document.getElementById("mcLivePollMode");
  if (pollCard && pollEl) {
    const serverPoll = extractGenuinePoll(data, mini);
    if (serverPoll) {
      pollCard.hidden = false;
      if (pollModeNote) {
        pollModeNote.textContent = "";
        pollModeNote.hidden = true;
      }
      pollEl.innerHTML = `
        <div class="mc-poll-list">
          ${serverPoll.options.map(opt => `
            <div class="mc-poll-option">
              <span>${escapeHTML(String(opt.label || opt.team))}</span>
              ${opt.percentage !== undefined ? `<strong>${escapeHTML(String(opt.percentage))}%</strong>` : ""}
            </div>`).join("")}
        </div>`;
    } else {
      const pollTeams = buildMatchPollTeams(match, data);
      if (pollTeams.length === 2) {
        const matchKey = String(currentOpenMatchId || data?.match_id || data?.id || match?.id || "");
        const renderLocalPoll = () => {
          const savedVote = getLocalMatchVote(matchKey);
          pollCard.hidden = false;
          if (pollModeNote) {
            pollModeNote.textContent = "Local pick";
            pollModeNote.hidden = false;
          }
          pollEl.innerHTML = `
            <div class="mc-poll-grid" role="radiogroup" aria-label="Who Will Win?">
              ${pollTeams.map(team => {
                const isSelected = Boolean(savedVote && savedVote.teamKey === team.teamKey);
                return `
                  <button type="button" class="mc-poll-team-btn${isSelected ? " is-selected" : ""}" role="radio" aria-checked="${String(isSelected)}" data-poll-team-key="${escapeHTML(team.teamKey)}">
                    ${renderTeamLogoMarkup(team.fullName, team.detail, { size: "md", decorative: true })}
                    <span class="mc-poll-team-copy">
                      <span class="mc-poll-team-top">
                        <strong class="mc-poll-short">${escapeHTML(team.shortName)}</strong>
                        ${isSelected ? '<span class="mc-poll-your-vote">Your Vote</span>' : ""}
                      </span>
                      <span class="mc-poll-full">${escapeHTML(team.fullName)}</span>
                    </span>
                  </button>`;
              }).join("")}
            </div>
            <p class="mc-poll-status" aria-live="polite">
              ${savedVote
                ? `Your Vote: <strong>${escapeHTML(savedVote.fullName)} (${escapeHTML(savedVote.shortName)})</strong> · Saved locally on this device (community totals unavailable)`
                : "Tap a team to record your local pick — saved only on this device (no server vote tally)."}
            </p>`;

          pollEl.querySelectorAll("[data-poll-team-key]").forEach(btn => {
            btn.addEventListener("click", () => {
              const targetKey = btn.dataset.pollTeamKey;
              const currentVote = getLocalMatchVote(matchKey);
              if (currentVote && currentVote.teamKey === targetKey) {
                return;
              }
              const chosenTeam = pollTeams.find(t => t.teamKey === targetKey);
              if (!chosenTeam) return;
              saveLocalMatchVote(matchKey, chosenTeam);
              renderLocalPoll();
            });
          });
        };
        renderLocalPoll();
      } else {
        pollCard.hidden = true;
        pollEl.innerHTML = "";
      }
    }
  }
}

function updateInfoTabSchedule(match = {}, data = {}, mini = null) {
  const dateEl = document.getElementById("mcInfoDate");
  const timeEl = document.getElementById("mcInfoStartTime");
  const tzEl = document.getElementById("mcInfoTimezone");
  if (!dateEl || !timeEl) return;

  const schedule = formatLocalSchedule(match, data, mini);
  dateEl.textContent = schedule.localDateText;
  timeEl.textContent = schedule.localTimeText;
  if (tzEl) {
    tzEl.textContent = schedule.timeZoneLabel;
    tzEl.hidden = !schedule.timeZoneLabel;
  }
}

function syncMcTabsScrollCue() {
  const tabsWrap = document.querySelector(".mc-tabs");
  if (!tabsWrap) return;
  const overflows = tabsWrap.scrollWidth > tabsWrap.clientWidth + 2;
  const atEnd = tabsWrap.scrollLeft + tabsWrap.clientWidth >= tabsWrap.scrollWidth - 2;
  tabsWrap.classList.toggle("is-scrollable", overflows && !atEnd);
}

function setMatchCentreTab(tabKey) {
  currentMatchCentreTab = tabKey;
  const tabsWrap = document.querySelector(".mc-tabs");
  if (!tabsWrap) return;

  tabsWrap.querySelectorAll("[data-mc-tab]").forEach(btn => {
    const isActive = btn.dataset.mcTab === tabKey;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });

  document.querySelectorAll("[data-mc-panel]").forEach(panel => {
    panel.hidden = panel.dataset.mcPanel !== tabKey;
  });

  syncMcTabsScrollCue();
}

function renderDetailInningsSummary(data = {}, mini = null, match = {}) {
  const innings = getSynchronizedInningsList(match, data, mini);
  if (!innings.length) return "";

  return `
    <div class="detail-innings-list">
      ${innings.map(inn => {
        const scoreVal = inn.wickets !== undefined && inn.wickets !== null
          ? `${inn.runs ?? "—"}/${inn.wickets}`
          : `${inn.runs ?? "—"}`;
        const oversVal = inn.overs !== undefined && inn.overs !== null ? `(${inn.overs} ov)` : "";
        return `
          <div class="detail-innings-chip">
            ${renderTeamLogoMarkup(inn.fullName || inn.short, inn.detail || {}, { size: "xs", decorative: true })}
            <span class="detail-innings-team">${escapeHTML(inn.short)}</span>
            <strong class="detail-innings-score">${escapeHTML(scoreVal)}</strong>
            ${oversVal ? `<span class="detail-innings-overs">${escapeHTML(oversVal)}</span>` : ""}
          </div>`;
      }).join("")}
    </div>`;
}

async function openMatch(id) {
  const key = String(id);
  const requestToken = ++activeMatchRequestToken;
  const liveUrl = `${API}/matches/${encodeURIComponent(id)}/live`;

  stopCommentaryUpdates();
  prioritizeForegroundRequests(liveUrl);

  if (detailView.hidden) {
    previousPage = currentPage || "home";
  }
  currentOpenMatchId = key;
  currentMatchCentreTab = "live";
  currentOpenMatchSnapshot = null;
  lastLiveEventDeliveryId = null;
  lastLiveRibbonScrollKey = null;
  isAllOversOpen = false;
  allOversSelectedInningsId = null;

  const backButton = document.getElementById("backButton");
  if (backButton) {
    const labelMap = {
      home: "home",
      matches: "matches",
      series: "series",
      rankings: "rankings",
      teams: "teams",
      points: "points table",
      channels: "channels"
    };
    backButton.textContent = `← Back to ${labelMap[previousPage] || "matches"}`;
  }

  const listMatchPreview = allMatches.find(item => String(item.id) === key) || {};
  const previewMatchup = buildMatchupHeaderData(listMatchPreview, {}, listMatchPreview.title || "Match Centre");

  document.body.classList.add("is-match-centre");
  homeView.hidden = true;
  matchesView.hidden = true;
  if (seriesView) seriesView.hidden = true;
  if (rankingsView) rankingsView.hidden = true;
  if (teamsView) teamsView.hidden = true;
  if (pointsView) pointsView.hidden = true;
  if (channelsView) channelsView.hidden = true;
  if (allOversView) allOversView.hidden = true;
  if (mobileSubnav) mobileSubnav.hidden = true;
  detailView.hidden = false;
  detailView.classList.remove("view-enter");
  void detailView.offsetWidth;
  detailView.classList.add("view-enter");

  matchDetails.innerHTML = `
    <div class="mc-chrome">
      ${renderMcTopbar(previewMatchup)}
    </div>
    <div class="detail-panel detail-skeleton">
      <div class="skeleton-line skeleton-sm"></div>
      <div class="skeleton-line skeleton-lg"></div>
      <div class="skeleton-line skeleton-md"></div>
    </div>`;

  const skeletonBackBtn = document.getElementById("mcTopBackBtn");
  if (skeletonBackBtn) {
    skeletonBackBtn.addEventListener("click", closeMatchCentre);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });

  try {
    const cachedDetail = matchDetailCache.get(key);
    let data = cachedDetail && (Date.now() - cachedDetail.timestamp < DETAIL_CACHE_TTL_MS)
      ? cachedDetail.data
      : null;

    if (!data) {
      const result = await enqueueJsonFetch(liveUrl, { priority: "high" });
      data = result.data;
      if (data) {
        matchDetailCache.set(key, { data, timestamp: Date.now() });
      }
    }

    if (requestToken !== activeMatchRequestToken || detailView.hidden || currentOpenMatchId !== key) {
      return;
    }

    if (!data) throw new Error("Match details unavailable");

    const listMatch = allMatches.find(item => String(item.id) === key) || {};
    const kind = getMatchKind(listMatch?.status || data.status, listMatch?.title || data.title);
    currentOpenMatchKind = kind;

    const cachedCommEntry = matchCommentaryCache.get(key);
    const cachedCommData = cachedCommEntry && (Date.now() - cachedCommEntry.timestamp < DETAIL_CACHE_TTL_MS)
      ? cachedCommEntry.data
      : null;

    const mergedInit = mergeMatchCommentaryProgression(
      key,
      cachedCommData?.miniscore || null,
      cachedCommData?.commentary || []
    );

    currentOpenMatchSnapshot = {
      match: listMatch,
      data,
      mini: mergedInit.mini,
      commentaryItems: mergedInit.commentaryItems,
      kind
    };

    const parsedScore = buildInningsScoreData(listMatch || data, data);
    if (parsedScore) {
      if (kind === "Live") {
        matchCardScoreCache.set(key, parsedScore);
      } else if (kind === "Completed") {
        completedCardCache.set(key, parsedScore);
      }
    }

    const batting = Array.isArray(data.batting) ? data.batting : [];
    const bowling = Array.isArray(data.bowling) ? data.bowling : [];
    const title = data.title || listMatch?.title || "Match Details";
    const badgeClass = kind === "Live" ? "live-label" : kind === "Completed" ? "completed-label" : "upcoming-label";
    const badgeLabel = kind === "Completed" ? "Finished" : kind;
    const seriesValue = String(data.series || data.series_name || listMatch.series || listMatch.series_name || "").trim();
    const venueValue = String(data.venue || data.stadium || data.ground || listMatch.venue || listMatch.stadium || "").trim();
    const schedule = formatLocalSchedule(listMatch, data, currentOpenMatchSnapshot.mini);
    const shortMatchupData = buildMatchupHeaderData(listMatch, data, title);

    matchDetails.innerHTML = `
      <div class="mc-chrome">
        ${renderMcTopbar(shortMatchupData, badgeLabel, badgeClass)}
        <div class="mc-tabs" role="tablist" aria-label="Match centre sections">
          <button type="button" class="mc-tab-btn" role="tab" aria-selected="false" data-mc-tab="info">Info</button>
          <button type="button" class="mc-tab-btn active" role="tab" aria-selected="true" data-mc-tab="live">Live</button>
          <button type="button" class="mc-tab-btn" role="tab" aria-selected="false" data-mc-tab="scorecard">Scorecard</button>
          <button type="button" class="mc-tab-btn" role="tab" aria-selected="false" data-mc-tab="commentary">Commentary</button>
          <button type="button" class="mc-tab-btn" role="tab" aria-selected="false" data-mc-tab="points">Points Table</button>
        </div>
      </div>

      <!-- 1. INFO TAB -->
      <section class="mc-panel" data-mc-panel="info" role="tabpanel" hidden>
        <div class="detail-panel">
          <h3>Match Info</h3>
          <dl class="mc-info-list">
            <div class="mc-info-row">
              <dt>Series</dt>
              <dd>${escapeHTML(seriesValue || "Series name not provided in current feed")}</dd>
            </div>
            <div class="mc-info-row">
              <dt>Match</dt>
              <dd>${escapeHTML(title)}</dd>
            </div>
            <div class="mc-info-row">
              <dt>Date</dt>
              <dd id="mcInfoDate">${escapeHTML(schedule.localDateText)}</dd>
            </div>
            <div class="mc-info-row">
              <dt>Start Time</dt>
              <dd>
                <span id="mcInfoStartTime">${escapeHTML(schedule.localTimeText)}</span>
                <span class="mc-info-tz" id="mcInfoTimezone"${schedule.timeZoneLabel ? "" : " hidden"}>${escapeHTML(schedule.timeZoneLabel)}</span>
              </dd>
            </div>
            <div class="mc-info-row">
              <dt>Venue</dt>
              <dd>${escapeHTML(venueValue || "Venue information not provided in current feed")}</dd>
            </div>
            <div class="mc-info-row">
              <dt>Status</dt>
              <dd id="mcInfoStatus">${escapeHTML(data.status || listMatch.status || "—")}</dd>
            </div>
          </dl>
        </div>
      </section>

      <!-- 2. LIVE TAB (DEFAULT) -->
      <section class="mc-panel" data-mc-panel="live" role="tabpanel">
        <!-- 1. Composite Live Ball Event Display + Attached White Scoreboard Strip + Inline PP Badge -->
        <div class="mc-live-hero-composite" id="mcLiveHeroComposite">
          <div class="mc-live-event-panel" id="mcLiveEventPanel" aria-live="polite">
            <div class="mc-live-event-bar">
              <span class="mc-live-event-meta">
                <svg class="mc-muted-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                  <line x1="22" y1="9" x2="16" y2="15"/>
                  <line x1="16" y1="9" x2="22" y2="15"/>
                </svg>
                <span class="mc-live-event-context"></span>
              </span>
              <span class="mc-live-event-tag" hidden></span>
            </div>
            <div class="mc-live-event-center" data-tone="idle">
              <strong class="mc-live-event-headline">Waiting for Delivery</strong>
              <span class="mc-live-event-sub">Ball-by-ball updates sync automatically</span>
            </div>
          </div>

          <div class="tv-score-strip" id="mcLiveScoreStrip"></div>
          <p class="tv-status-bar" id="mcLiveStatusBar" hidden></p>
        </div>

        <!-- 2. Over-by-over Delivery Ribbon -->
        <div class="mc-over-ribbon-card" id="mcLiveOverProgress" hidden></div>

        <!-- 3. Run Rate & Balls Remaining — ONE horizontal row -->
        <div class="mc-metrics-row" id="mcLiveChasePanel" hidden></div>

        <!-- 4. Win Probability & Predictions (hidden unless API provides real data) -->
        <div class="mc-odds-card" id="mcLiveOddsPanel" hidden></div>

        <!-- 5 & 6. Batting Table + Unified Partnership / Last Wicket Footer Row -->
        <div class="detail-panel mc-batting-card" id="mcLiveBattingCard">
          <div id="mcLiveBattingBody"></div>
          <div class="mc-batting-footer" id="mcLiveBattingFooter" hidden></div>
        </div>

        <!-- 7. Compact Bowler Table (Bowler | O | R | Wkt | Eco) -->
        <div class="detail-panel mc-bowler-card" id="mcLiveBowlerCard" hidden>
          <div id="mcLiveBowlerBody"></div>
        </div>

        <!-- 8. Yet to Bat (directly below Current Bowler, above Who Will Win?) -->
        <div class="detail-panel mc-ytb-card" id="mcLiveYetToBatCard" hidden>
          <div class="mc-ytb-header-row">
            <h3 class="mc-ytb-head">Yet to Bat</h3>
            <span class="mc-ytb-team-tag" id="mcLiveYetToBatTeam" hidden></span>
          </div>
          <div id="mcLiveYetToBatBody"></div>
        </div>

        <!-- 9. Who Will Win? Two-Team Poll -->
        <div class="detail-panel mc-section-card mc-poll-card" id="mcLivePollCard" hidden>
          <div class="mc-poll-header-row">
            <h3>Who Will Win?</h3>
            <span class="mc-poll-mode-note" id="mcLivePollMode" hidden></span>
          </div>
          <div id="mcLivePollBody"></div>
        </div>
      </section>

      <!-- 3. SCORECARD TAB -->
      <section class="mc-panel" data-mc-panel="scorecard" role="tabpanel" hidden>
        <div class="sc-innings-tabs" id="mcScorecardInningsTabs" role="tablist" aria-label="Select innings" hidden></div>
        <div class="detail-scorecard-group" id="scorecardSection">
          <div class="detail-panel">
            <h3 id="scBattingHeading">Batting</h3>
            <div id="battingTable">${renderTable(
              ["Batter", "R", "B", "4s", "6s", "SR"],
              batting.map(player => [
                { name: player.name, dismissal: player.dismissal || "" },
                player.runs,
                player.balls,
                player.fours,
                player.sixes,
                player.sr ?? "—"
              ]),
              "mc-scorecard-batting-table"
            )}</div>
            <div id="scExtrasRow" hidden></div>
            <div id="scDidNotBat" hidden></div>
          </div>

          <div class="detail-panel">
            <h3 id="scBowlingHeading">Bowling</h3>
            <div id="bowlingTable">${renderTable(
              ["Bowler", "O", "R", "W", "Econ"],
              bowling.map(player => [
                player.name, player.overs, player.runs,
                player.wickets, player.econ
              ]),
              "mc-bowling-table"
            )}</div>
          </div>
        </div>
        <div class="detail-panel" id="scNotStartedPanel" hidden>
          <p class="sc-not-started-msg">Inning has not started yet.</p>
          <p class="sc-not-started-sub">The full scorecard will appear here once play begins.</p>
        </div>
      </section>

      <!-- 4. COMMENTARY TAB -->
      <section class="mc-panel" data-mc-panel="commentary" role="tabpanel" hidden>
        <div class="commentary-panel" id="commentarySection">
          <div class="commentary-heading">
            <h3>Commentary</h3>
            ${kind === "Live"
              ? '<span class="commentary-live">● LIVE</span>'
              : `<span class="commentary-state-label">${escapeHTML(badgeLabel.toUpperCase())}</span>`}
          </div>
          ${kind === "Live" ? `
            <div id="liveBallIndicator" class="live-ball-indicator">
              <span class="live-ball-label">LAST BALL</span>
              <span id="liveBallResult" class="live-ball-result">—</span>
              <span id="liveBallDescription" class="live-ball-description">Waiting for delivery</span>
            </div>` : ""}
          <p id="commentaryScore" class="detail-muted">${kind === "Live" ? "Loading live score..." : ""}</p>
          <div id="recentOvers"></div>
          <div id="commentaryContent">
            <p class="commentary-empty">Loading commentary...</p>
          </div>
        </div>
      </section>

      <!-- 5. POINTS TABLE TAB -->
      <section class="mc-panel" data-mc-panel="points" role="tabpanel" hidden>
        <div class="detail-panel">
          <h3>Points Table</h3>
          <p class="detail-muted">Tournament points table data is not provided in the current match feed.</p>
        </div>
      </section>`;

    const mcTopBackBtn = document.getElementById("mcTopBackBtn");
    if (mcTopBackBtn) {
      mcTopBackBtn.addEventListener("click", closeMatchCentre);
    }

    matchDetails.querySelectorAll("[data-mc-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        setMatchCentreTab(btn.dataset.mcTab);
      });
    });

    const mcTabsWrap = matchDetails.querySelector(".mc-tabs");
    if (mcTabsWrap) {
      mcTabsWrap.addEventListener("scroll", syncMcTabsScrollCue, { passive: true });
    }

    setMatchCentreTab("live");
    updateLiveTabUI(currentOpenMatchSnapshot);
    scorecardSelectedInningsId = null;
    scorecardRenderSignatures.clear();
    renderScorecardTab(currentOpenMatchSnapshot);
    startCommentaryUpdates(id, kind === "Live");
  } catch (error) {
    if (error?.name === "AbortError" || requestToken !== activeMatchRequestToken) return;
    console.error("Scorecard error:", error);
    matchDetails.innerHTML = `
      <div class="mc-chrome">
        ${renderMcTopbar(previewMatchup)}
      </div>
      <div class="message-card">
        <p>Could not load this match right now.</p>
        <button type="button" class="retry-button" id="retryMatchButton">Retry</button>
      </div>`;
    const errBackBtn = document.getElementById("mcTopBackBtn");
    if (errBackBtn) errBackBtn.addEventListener("click", closeMatchCentre);
    const retryBtn = document.getElementById("retryMatchButton");
    if (retryBtn) retryBtn.addEventListener("click", () => openMatch(id));
  }
}

function getScorecardStartedInnings(match = {}, data = {}, mini = null) {
  const inningsList = getSynchronizedInningsList(match, data, mini);
  return inningsList.filter(inn =>
    inn.runs !== null && inn.runs !== undefined && oversToBallCount(inn.overs) >= 0
  );
}

function getScorecardExtrasData(data = {}, mini = null) {
  const candidates = [
    mini?.matchScoreDetails?.inningsScoreList?.find(inn => inn && (inn.extras !== undefined || inn.extrasDetail)),
    mini?.matchScoreDetails || {}
  ];
  for (const source of candidates) {
    const total = Number(source?.extras);
    if (Number.isFinite(total) && total >= 0) {
      const detail = source?.extrasDetail || {};
      const breakdown = [
        { label: "NB", value: detail.noBalls ?? source?.no_balls ?? source?.noballs },
        { label: "WD", value: detail.wides ?? source?.wides ?? source?.wide },
        { label: "B", value: detail.byes ?? source?.byes ?? source?.bye },
        { label: "LB", value: detail.legByes ?? source?.legByes ?? source?.legbyes ?? source?.leg_byes },
        { label: "P", value: detail.penalty ?? source?.penalty }
      ].filter(item => Number(item.value) > 0)
        .map(item => `${item.label} ${Number(item.value)}`)
        .join(", ");
      return { total, breakdown };
    }
  }
  return null;
}

function getScorecardDidNotBat(data = {}) {
  const raw = data.did_not_bat || data.didNotBat || data.dnb;
  if (!Array.isArray(raw)) return [];
  return raw.map(item => {
    if (typeof item === "string") return { name: item, dismissal: "" };
    const name = String(item?.name || "").trim();
    if (!name) return null;
    const dismissal = String(item?.dismissal || "").trim();
    return { name, dismissal };
  }).filter(Boolean);
}

function renderScorecardBattingRows(batters = []) {
  return batters.map(player => {
    const name = String(player.name || "").trim();
    if (!name) return "";
    const dismissalRaw = String(player.dismissal || "").trim().toLowerCase();
    const isNotOut = dismissalRaw === "batting" || dismissalRaw === "not out" || dismissalRaw === "notout";
    const dismissalText = isNotOut ? "not out" : String(player.dismissal || "").trim();
    return [
      { name, dismissal: dismissalText },
      player.runs ?? 0,
      player.balls ?? 0,
      player.fours ?? 0,
      player.sixes ?? 0,
      player.sr ?? "—"
    ];
  }).filter(Boolean);
}

function renderScorecardInningsSelector(innings = [], selectedId = null) {
  if (innings.length <= 1) return "";
  return innings.map(inn => {
    const isSel = Number(inn.inningsId) === Number(selectedId);
    const wicketsPart = inn.wickets !== null && inn.wickets !== undefined ? `-${inn.wickets}` : "";
    const oversPart = inn.overs !== null && inn.overs !== undefined ? ` (${inn.overs})` : "";
    return `
      <button type="button" class="sc-inn-tab${isSel ? " active" : ""}" role="tab"
        aria-selected="${String(isSel)}" data-sc-innings="${escapeHTML(String(inn.inningsId))}">
        ${escapeHTML(inn.short)}${escapeHTML(String(inn.runs ?? 0))}${escapeHTML(wicketsPart)}${escapeHTML(oversPart)}
      </button>`;
  }).join("");
}

function renderScorecardTab(snapshot = currentOpenMatchSnapshot) {
  if (!snapshot) return;
  const { match = {}, data = {}, mini = null } = snapshot;

  const started = getScorecardStartedInnings(match, data, mini);
  const inningsList = getSynchronizedInningsList(match, data, mini);

  const tabsHost = document.getElementById("mcScorecardInningsTabs");
  const battingHost = document.getElementById("battingTable");
  const bowlingHost = document.getElementById("bowlingTable");
  const battingHeading = document.getElementById("scBattingHeading");
  const extrasHost = document.getElementById("scExtrasRow");
  const dnbHost = document.getElementById("scDidNotBat");
  const notStartedPanel = document.getElementById("scNotStartedPanel");
  const groupHost = document.getElementById("scorecardSection");

  if (!tabsHost || !battingHost || !groupHost) return;

  const notStartedSignature = started.length ? "started" : JSON.stringify(inningsList);
  if (scorecardRenderSignatures.get("notStarted") !== notStartedSignature) {
    scorecardRenderSignatures.set("notStarted", notStartedSignature);
    if (!started.length) {
      tabsHost.hidden = true;
      groupHost.hidden = true;
      if (notStartedPanel) notStartedPanel.hidden = false;
      return;
    }
    tabsHost.hidden = false;
    groupHost.hidden = false;
    if (notStartedPanel) notStartedPanel.hidden = true;
  } else if (!started.length) {
    return;
  }

  if (scorecardSelectedInningsId === null ||
      !started.some(inn => Number(inn.inningsId) === Number(scorecardSelectedInningsId))) {
    scorecardSelectedInningsId = Number(started[started.length - 1].inningsId);
  }
  const selectedId = Number(scorecardSelectedInningsId);
  const selectedInn = started.find(inn => Number(inn.inningsId) === selectedId) || started[started.length - 1];

  // The feed exposes a single batting/bowling array covering only the latest
  // started innings; earlier innings have no player-level data available.
  const dataInningsId = Number(mini?.inningsId || started[started.length - 1].inningsId || 1);
  const selectedHasPlayerData = selectedId === dataInningsId;

  const teams = Array.isArray(data.teams) ? data.teams : (Array.isArray(match.teams) ? match.teams : []);
  const teamDetails = Array.isArray(data.team_details) ? data.team_details : (Array.isArray(match.team_details) ? match.team_details : []);
  const bowlingTeamName = teams.find(name => String(name || "").trim() &&
    String(name).toLowerCase() !== String(selectedInn.fullName || "").toLowerCase()) || "";
  const bowlingTeamShort = getTeamShortName(bowlingTeamName, teamDetails[teams.indexOf(bowlingTeamName)] || {});

  const tabsSignature = `${selectedId}|${started.map(inn => `${inn.inningsId}:${inn.short}:${inn.runs}:${inn.wickets}:${inn.overs}`).join(",")}`;
  if (scorecardRenderSignatures.get("tabs") !== tabsSignature) {
    scorecardRenderSignatures.set("tabs", tabsSignature);
    const markup = renderScorecardInningsSelector(started, selectedId);
    tabsHost.innerHTML = markup;
    tabsHost.hidden = !markup;
    tabsHost.querySelectorAll("[data-sc-innings]").forEach(btn => {
      btn.addEventListener("click", () => {
        scorecardSelectedInningsId = Number(btn.dataset.scInnings);
        renderScorecardTab();
      });
    });
  }

  const batting = selectedHasPlayerData && Array.isArray(data.batting) ? data.batting : [];
  const bowling = selectedHasPlayerData && Array.isArray(data.bowling) ? data.bowling : [];
  const rows = renderScorecardBattingRows(batting);
  const extras = selectedHasPlayerData ? getScorecardExtrasData(data, mini) : null;
  const dnbList = selectedHasPlayerData ? getScorecardDidNotBat(data) : [];

  const battingSignature = JSON.stringify([selectedId, selectedInn.short || "", rows, selectedHasPlayerData]);
  if (scorecardRenderSignatures.get("batting") !== battingSignature) {
    scorecardRenderSignatures.set("batting", battingSignature);
    if (battingHeading) {
      battingHeading.textContent = `${selectedInn.short || "Batting"} — Batting`;
    }
    battingHost.innerHTML = rows.length
      ? renderTable(["Batter", "R", "B", "4s", "6s", "SR"], rows, "mc-scorecard-batting-table")
      : '<p class="detail-muted">Player-by-player batting detail for this innings is not available in the current feed.</p>';
  }

  const extrasSignature = JSON.stringify([selectedId, extras]);
  if (extrasHost && scorecardRenderSignatures.get("extras") !== extrasSignature) {
    scorecardRenderSignatures.set("extras", extrasSignature);
    if (extras) {
      extrasHost.hidden = false;
      extrasHost.innerHTML = `
        <div class="sc-extras-row">
          <span class="sc-extras-label">Extras</span>
          <span class="sc-extras-detail">${escapeHTML(extras.breakdown || "")}</span>
          <span class="sc-extras-total">${escapeHTML(String(extras.total))}</span>
        </div>`;
    } else {
      extrasHost.hidden = true;
      extrasHost.innerHTML = "";
    }
  }

  const dnbSignature = JSON.stringify([selectedId, dnbList]);
  if (dnbHost && scorecardRenderSignatures.get("dnb") !== dnbSignature) {
    scorecardRenderSignatures.set("dnb", dnbSignature);
    if (dnbList.length) {
      dnbHost.hidden = false;
      dnbHost.innerHTML = `
        <div class="sc-dnb">
          <span class="sc-dnb-label">Did Not Bat:</span>
          <span class="sc-dnb-names">${escapeHTML(dnbList.map(p => p.name).join(", "))}</span>
        </div>`;
    } else {
      dnbHost.hidden = true;
      dnbHost.innerHTML = "";
    }
  }

  const bowlingSignature = JSON.stringify([selectedId, bowling, selectedHasPlayerData]);
  if (bowlingHost && scorecardRenderSignatures.get("bowling") !== bowlingSignature) {
    scorecardRenderSignatures.set("bowling", bowlingSignature);
    const bowlingHeading = document.getElementById("scBowlingHeading");
    if (bowlingHeading) {
      bowlingHeading.textContent = `${bowlingTeamShort || "Bowling"} — Bowling`;
    }
    bowlingHost.innerHTML = bowling.length
      ? renderTable(
          ["Bowler", "O", "M", "R", "W", "Econ"],
          bowling.map(player => [
            player.name, player.overs, player.maidens ?? 0,
            player.runs, player.wickets, player.econ
          ]),
          "mc-bowling-table"
        )
      : '<p class="detail-muted">Bowling figures for this innings are not available in the current feed.</p>';
  }
}

function renderTable(headers, rows, tableClass = "") {
  if (!rows.length) {
    return '<p class="detail-muted">Player information is not available.</p>';
  }

  return `
    <div style="overflow-x:auto">
      <table class="score-table${tableClass ? ` ${tableClass}` : ""}">
        <thead><tr>${headers.map(item =>
          `<th>${escapeHTML(item)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(row =>
          `<tr>${row.map((item, idx) => {
            if (idx === 0 && item && typeof item === "object") {
              const playerName = String(item.name || "—");
              const dismissal = String(item.dismissal || "").trim();
              return `<td title="${escapeHTML(playerName)}"><span class="score-player-name">${escapeHTML(playerName)}</span>${dismissal ? `<span class="score-player-dismissal">${escapeHTML(dismissal)}</span>` : ""}</td>`;
            }
            return `<td${idx === 0 && item ? ` title="${escapeHTML(String(item))}"` : ""}>${escapeHTML(item ?? "—")}</td>`;
          }).join("")}</tr>`
        ).join("")}</tbody>
      </table>
    </div>`;
}

document.querySelectorAll(".match-tabs [data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    updateMatchTabsUI(activeFilter);
    renderMatches();
  });
});

refreshButton.addEventListener("click", loadMatches);

function openAllOversPage(preferredInningsId = null) {
  if (!currentOpenMatchId || !currentOpenMatchSnapshot || !allOversView) return;
  const { match, data, mini, kind } = currentOpenMatchSnapshot;
  const inningsInfo = resolveInningsDisplay(match, data, mini, kind);
  const defaultInningsId = Number(preferredInningsId || inningsInfo.inningsNumber || mini?.inningsId || 1);

  isAllOversOpen = true;
  allOversSelectedInningsId = defaultInningsId;

  detailView.hidden = true;
  allOversView.hidden = false;
  allOversView.classList.remove("view-enter");
  void allOversView.offsetWidth;
  allOversView.classList.add("view-enter");

  renderAllOversPage();
  window.scrollTo({ top: 0, behavior: "auto" });
}

function closeAllOversPage() {
  isAllOversOpen = false;
  if (allOversView) {
    allOversView.hidden = true;
  }
  if (currentOpenMatchId) {
    detailView.hidden = false;
    document.body.classList.add("is-match-centre");
    if (currentOpenMatchSnapshot) {
      updateLiveTabUI(currentOpenMatchSnapshot);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}

function renderAllOversPage() {
  if (!allOversView || !currentOpenMatchId || !currentOpenMatchSnapshot) return;
  const { match = {}, data = {}, mini = null, commentaryItems = [], kind = "Live" } = currentOpenMatchSnapshot;
  const inningsList = getSynchronizedInningsList(match, data, mini);
  const inningsInfo = resolveInningsDisplay(match, data, mini, kind);
  const activeInningsId = Number(inningsInfo.inningsNumber || mini?.inningsId || 1);

  // Discover innings with deliveries in progression cache or commentary payload
  const storedInnings = matchLiveProgressionCache.get(String(currentOpenMatchId))?.ballsByInnings;
  const inningsWithBalls = new Set();
  if (storedInnings) {
    storedInnings.forEach((map, id) => {
      if (map && map.size) inningsWithBalls.add(Number(id));
    });
  }
  (Array.isArray(commentaryItems) ? commentaryItems : []).forEach(item => {
    if (item && item.type === "ball") {
      inningsWithBalls.add(Number(item.innings_id || activeInningsId || 1));
    }
  });

  if (!allOversSelectedInningsId || (inningsWithBalls.size && !inningsWithBalls.has(allOversSelectedInningsId))) {
    allOversSelectedInningsId = inningsWithBalls.has(activeInningsId)
      ? activeInningsId
      : ([...inningsWithBalls].sort((a, b) => b - a)[0] || activeInningsId || 1);
  }

  const selectedInnId = Number(allOversSelectedInningsId || activeInningsId || 1);
  const selectedInnMeta = inningsList.find(inn => Number(inn.inningsId) === selectedInnId) || null;
  const selectedInnBalls = getActiveInningsBalls(commentaryItems, mini, selectedInnId, currentOpenMatchId);
  const isSelectedActiveInnings = selectedInnId === activeInningsId;
  const scoreOvBalls = selectedInnMeta
    ? oversToBallCount(selectedInnMeta.overs)
    : (isSelectedActiveInnings ? oversToBallCount(mini?.overs) : -1);
  const grouped = groupBallsIntoOvers(selectedInnBalls, scoreOvBalls);
  const oversDescending = [...grouped.allOversGroups].reverse();

  const title = data.title || match?.title || "Match Centre";
  const matchupData = buildMatchupHeaderData(match, data, title);
  const inningsLabel = selectedInnMeta
    ? `${selectedInnMeta.short} · ${formatOrdinalInnings(selectedInnId)} Innings`
    : `${formatOrdinalInnings(selectedInnId)} Innings`;

  const availableInningsIds = [...inningsWithBalls].sort((a, b) => a - b);
  const earliestOverNum = grouped.allOversGroups.length ? grouped.allOversGroups[0].displayOverNumber : 0;
  const earliestIsPartial = grouped.allOversGroups.length ? grouped.allOversGroups[0].legalBallCount < 6 && !grouped.allOversGroups[0].isCurrent : false;
  const hasMissingOlderOvers = earliestOverNum > 1 || earliestIsPartial;

  allOversView.innerHTML = `
    <div class="mc-chrome ao-chrome">
      <div class="mc-topbar">
        <button type="button" class="mc-top-back-btn" id="allOversBackBtn" aria-label="Back to Live Match Centre">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 12H5"/>
            <path d="m12 19-7-7 7-7"/>
          </svg>
        </button>
        <div class="mc-top-title-wrap">
          <span class="mc-top-matchup">Over-by-Over</span>
        </div>
        <span class="mc-top-status ao-matchup-pill">${escapeHTML(matchupData.label)}</span>
      </div>
      <div class="ao-subheader">
        <span class="ao-innings-label">${escapeHTML(inningsLabel)}</span>
        ${selectedInnMeta && selectedInnMeta.runs !== null && selectedInnMeta.runs !== undefined
          ? `<span class="ao-innings-score">${escapeHTML(String(selectedInnMeta.runs))}${selectedInnMeta.wickets !== null && selectedInnMeta.wickets !== undefined ? `/${escapeHTML(String(selectedInnMeta.wickets))}` : ""} (${escapeHTML(String(selectedInnMeta.overs ?? "—"))} ov)</span>`
          : ""}
      </div>
      ${availableInningsIds.length > 1 ? `
        <div class="ao-innings-tabs" role="tablist" aria-label="Select innings">
          ${availableInningsIds.map(innId => {
            const innObj = inningsList.find(item => Number(item.inningsId) === innId);
            const label = innObj ? `${innObj.short} (${formatOrdinalInnings(innId)})` : `${formatOrdinalInnings(innId)} Innings`;
            const isSel = innId === selectedInnId;
            return `<button type="button" class="ao-inn-tab${isSel ? " active" : ""}" role="tab" aria-selected="${String(isSel)}" data-ao-innings="${escapeHTML(String(innId))}">${escapeHTML(label)}</button>`;
          }).join("")}
        </div>` : ""}
    </div>

    <div class="ao-list">
      ${oversDescending.length ? oversDescending.map(group => {
        const isCurrent = isSelectedActiveInnings && group.isCurrent && kind !== "Completed";
        const statusTag = isCurrent
          ? '<span class="ao-over-badge is-current">Current Over</span>'
          : (group.isPartialOlder
            ? '<span class="ao-over-badge is-partial">Partial Feed</span>'
            : '<span class="ao-over-badge">Completed</span>');
        const totalLabel = group.isPartialOlder
          ? `${group.totalRuns} ${group.totalRuns === 1 ? "run" : "runs"} (${group.legalBallCount}/6 balls)`
          : `${group.totalRuns} ${group.totalRuns === 1 ? "run" : "runs"}`;

        return `
          <div class="detail-panel ao-over-card${isCurrent ? " is-current" : ""}">
            <div class="ao-over-head">
              <div class="ao-over-title-group">
                <strong class="ao-over-title">Over ${escapeHTML(String(group.displayOverNumber))}</strong>
                ${statusTag}
              </div>
              <span class="ao-over-total">${escapeHTML(totalLabel)}</span>
            </div>
            <div class="ao-over-balls">
              ${group.deliveries.map(ball => {
                const res = String(ball.result || "?");
                return `<span class="tv-ball-chip ${getBallClass(res)}" title="Ball ${escapeHTML(String(ball.ball || ""))}">${escapeHTML(res)}</span>`;
              }).join("")}
            </div>
          </div>`;
      }).join("") : `
        <div class="detail-panel ao-empty-card">
          <p>Over-by-over deliveries for this innings are not available yet.</p>
        </div>`}

      ${hasMissingOlderOvers ? `
        <div class="ao-notice">
          ${earliestOverNum > 1
            ? `Older ball-by-ball deliveries (Overs 1–${escapeHTML(String(earliestOverNum - 1))}) are unavailable in the live commentary feed.`
            : "Earlier deliveries in this over are unavailable in the live commentary feed."}
        </div>` : ""}
    </div>`;

  const backBtn = document.getElementById("allOversBackBtn");
  if (backBtn) {
    backBtn.addEventListener("click", closeAllOversPage);
  }

  allOversView.querySelectorAll("[data-ao-innings]").forEach(btn => {
    btn.addEventListener("click", () => {
      allOversSelectedInningsId = Number(btn.dataset.aoInnings);
      renderAllOversPage();
    });
  });
}

function closeMatchCentre() {
  stopCommentaryUpdates();
  isAllOversOpen = false;
  allOversSelectedInningsId = null;
  scorecardSelectedInningsId = null;
  scorecardRenderSignatures.clear();
  if (allOversView) allOversView.hidden = true;
  currentOpenMatchId = null;
  currentOpenMatchSnapshot = null;
  activeMatchRequestToken += 1;
  document.body.classList.remove("is-match-centre");
  navigateToPage(previousPage || "matches", { preserveFilter: true });
}

document.getElementById("backButton").addEventListener("click", closeMatchCentre);

document.getElementById("homeLink").addEventListener("click", event => {
  event.preventDefault();
  navigateToPage("home");
});

loadMatches();

// Ball-by-ball commentary
let commentaryTimer = null;
let scoreRefreshTimer = null;
let previousDeliveryId = null;
let currentCommentaryMatchId = null;

function getBallClass(result) {
  const raw = String(result ?? "").trim().toUpperCase();
  if (raw === "W" || raw.startsWith("W+") || raw.startsWith("W ")) return "wicket";
  if (raw === "4") return "boundary boundary-four";
  if (raw === "6") return "boundary boundary-six";
  if (raw.startsWith("WD")) return "extra extra-wd";
  if (raw.startsWith("NB")) return "extra extra-nb";
  if (raw === "B" || raw.startsWith("B+")) return "extra extra-b";
  if (raw === "LB" || raw.startsWith("LB+") || /^L\d+$/.test(raw)) return "extra extra-lb";
  if (raw === "0") return "dot";
  if (/^\d+$/.test(raw)) return "run";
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

  if (scoreBox) {
    if (mini && mini.batTeam) {
      const team = mini.batTeam || {};
      scoreBox.textContent =
        `${team.teamScore ?? "—"}/${team.teamWkts ?? "—"} · ${mini.overs ?? "—"} overs`;
    } else {
      scoreBox.textContent = "";
    }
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

    oversBox.innerHTML = recentOvers.map(({ over, deliveries }) => {
      const numericOver = Number(over);
      const displayOverLabel = Number.isFinite(numericOver) ? `Over ${numericOver + 1}` : `${over} ov`;
      return `
        <div class="recent-over-row">
          <span class="recent-over-label">${escapeHTML(displayOverLabel)}</span>
          <div class="recent-over-balls">
            ${deliveries.map(item => {
              const result = item.result || "?";
              return `<span class="recent-over-ball ${getBallClass(result)}">${escapeHTML(result)}</span>`;
            }).join("")}
          </div>
        </div>
      `;
    }).join("");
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


function normalizePlayerName(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/\((c|wk|vc)\)/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function updateLivePlayerTable(tableId, headers, livePlayers, mapPlayer, tableClass = "", isRowFresher = null) {
  const box = document.getElementById(tableId);
  if (!box || !livePlayers.length) return;

  const rows = [...box.querySelectorAll("tbody tr")].map(row =>
    [...row.cells].map((cell, idx) => {
      if (idx === 0) {
        const nameEl = cell.querySelector(".score-player-name");
        if (nameEl) {
          const disEl = cell.querySelector(".score-player-dismissal");
          return {
            name: nameEl.textContent.trim(),
            dismissal: disEl ? disEl.textContent.trim() : ""
          };
        }
      }
      return cell.textContent.trim();
    })
  );

  livePlayers.forEach(player => {
    const newRow = mapPlayer(player);
    const nextName = typeof newRow[0] === "object" ? newRow[0].name : newRow[0];
    const normName = normalizePlayerName(nextName);
    if (!normName) return;

    const existingIndex = rows.findIndex(row => {
      const existingName = typeof row[0] === "object" ? row[0].name : row[0];
      const existingNorm = normalizePlayerName(existingName);
      return existingNorm === normName ||
        (existingNorm.length >= 4 && normName.length >= 4 &&
          (existingNorm.includes(normName) || normName.includes(existingNorm)));
    });

    if (existingIndex >= 0) {
      if (!isRowFresher || isRowFresher(newRow, rows[existingIndex])) {
        const existingRow = rows[existingIndex];
        if (typeof newRow[0] === "object" && typeof existingRow[0] === "object" && existingRow[0].dismissal && !newRow[0].dismissal) {
          newRow[0].dismissal = existingRow[0].dismissal;
        }
        rows[existingIndex] = newRow;
      }
    } else {
      rows.push(newRow);
    }
  });

  box.innerHTML = renderTable(headers, rows, tableClass);
}

function syncMiniPlayersToScorecard(mini) {
  if (!mini) return;
  const liveBatters = [
    mini.batsmanStriker,
    mini.batsmanNonStriker
  ].filter(p => p && String(p.name || "").trim());

  const battingSignature = JSON.stringify(liveBatters.map(p =>
    [p.name, p.runs, p.balls, p.fours, p.sixes, p.strikeRate]
  ));
  if (scorecardRenderSignatures.get("miniBatting") === battingSignature) {
    return;
  }
  scorecardRenderSignatures.set("miniBatting", battingSignature);

  updateLivePlayerTable(
    "battingTable",
    ["Batter", "R", "B", "4s", "6s", "SR"],
    liveBatters,
    player => [
      { name: player.name, dismissal: "not out" },
      player.runs,
      player.balls,
      player.fours,
      player.sixes,
      player.strikeRate ?? "—"
    ],
    "mc-scorecard-batting-table",
    (nextRow, prevRow) => {
      const nextBalls = Number(nextRow[2] ?? -1);
      const prevBalls = Number(prevRow[2] ?? -1);
      if (Number.isFinite(nextBalls) && Number.isFinite(prevBalls) && nextBalls !== prevBalls) {
        return nextBalls >= prevBalls;
      }
      return Number(nextRow[1] ?? -1) >= Number(prevRow[1] ?? -1);
    }
  );

  const liveBowlers = [
    mini.bowlerStriker,
    mini.bowlerNonStriker
  ].filter(p => p && String(p.name || "").trim());

  updateLivePlayerTable(
    "bowlingTable",
    ["Bowler", "O", "R", "W", "Econ"],
    liveBowlers,
    player => [
      player.name, player.overs, player.runs,
      player.wickets, player.economy
    ],
    "mc-bowling-table",
    (nextRow, prevRow) => {
      const nextBalls = oversToBallCount(nextRow[1]);
      const prevBalls = oversToBallCount(prevRow[1]);
      if (nextBalls >= 0 && prevBalls >= 0 && nextBalls !== prevBalls) {
        return nextBalls >= prevBalls;
      }
      return Number(nextRow[2] ?? -1) >= Number(prevRow[2] ?? -1);
    }
  );
}

async function loadCommentary(matchId) {
  const targetId = String(matchId);
  try {
    const result = await enqueueJsonFetch(
      `${API}/matches/${encodeURIComponent(matchId)}/commentary`,
      { priority: "high" }
    );

    const isStillActiveView = !detailView.hidden || (allOversView && !allOversView.hidden);
    if (currentCommentaryMatchId !== targetId || currentOpenMatchId !== targetId || !isStillActiveView) {
      return;
    }

    const data = result.data || {};
    matchCommentaryCache.set(targetId, { data, timestamp: Date.now() });

    const rawMini = data.miniscore || null;
    const rawItems = Array.isArray(data.commentary) ? data.commentary : [];
    const merged = mergeMatchCommentaryProgression(targetId, rawMini, rawItems);
    const mini = merged.mini;
    const commentaryItems = merged.commentaryItems;

    if (currentOpenMatchSnapshot) {
      currentOpenMatchSnapshot = {
        ...currentOpenMatchSnapshot,
        mini,
        commentaryItems
      };
      if (!detailView.hidden) {
        updateLiveTabUI(currentOpenMatchSnapshot);
        updateInfoTabSchedule(currentOpenMatchSnapshot.match, currentOpenMatchSnapshot.data, mini);

        const scorecardInningsHost = document.getElementById("mcScorecardInnings");
        if (scorecardInningsHost) {
          scorecardInningsHost.innerHTML = renderDetailInningsSummary(
            currentOpenMatchSnapshot.data,
            mini,
            currentOpenMatchSnapshot.match
          );
        }
      }
      if (isAllOversOpen && allOversView && !allOversView.hidden) {
        renderAllOversPage();
      }
    }

    if (currentOpenMatchKind === "Live" && mini && !detailView.hidden) {
      syncMiniPlayersToScorecard(mini);
    }
    renderScorecardTab();

    const balls = commentaryItems.filter(item => item.type === "ball");

    if (balls.length) {
      const latest = balls[0];
      const latestId = latest.delivery_id || `${latest.innings_id}-${latest.ball}-${latest.timestamp}`;

      const isNewDelivery = Boolean(
        previousDeliveryId && latestId !== previousDeliveryId
      );

      previousDeliveryId = latestId;
      renderCommentary(commentaryItems, currentOpenMatchKind === "Live" ? mini : null);
      if (currentOpenMatchKind === "Live") {
        updateLiveBallIndicator(latest, isNewDelivery);
      }

      if (!isNewDelivery) {
        document.querySelectorAll(".ball-new").forEach(item =>
          item.classList.remove("ball-new")
        );
      }
    } else {
      renderCommentary(commentaryItems, currentOpenMatchKind === "Live" ? mini : null);
    }
  } catch (error) {
    if (error?.name === "AbortError" || currentCommentaryMatchId !== targetId) return;
    console.error("Commentary loading error:", error);
    const box = document.getElementById("commentaryContent");
    const scoreBox = document.getElementById("commentaryScore");
    if (scoreBox) scoreBox.textContent = "";
    if (box) box.innerHTML =
      '<p class="commentary-empty">Commentary temporarily unavailable.</p>';
  }
}

async function refreshMatchScore(matchId) {
  const targetId = String(matchId);
  try {
    const result = await enqueueJsonFetch(
      `${API}/matches/${encodeURIComponent(matchId)}/live`,
      { priority: "high" }
    );
    const isStillActiveView = !detailView.hidden || (allOversView && !allOversView.hidden);
    if (currentOpenMatchId !== targetId || !isStillActiveView) return;
    const data = result.data;
    if (!data) return;

    matchDetailCache.set(targetId, { data, timestamp: Date.now() });
    const listMatch = allMatches.find(item => String(item.id) === targetId) || {};
    const parsedScore = buildInningsScoreData(listMatch || data, data);
    if (parsedScore && currentOpenMatchKind === "Live") {
      matchCardScoreCache.set(targetId, parsedScore);
    }

    if (currentOpenMatchSnapshot) {
      currentOpenMatchSnapshot = {
        ...currentOpenMatchSnapshot,
        match: listMatch,
        data
      };
      if (!detailView.hidden) {
        updateLiveTabUI(currentOpenMatchSnapshot);
      }
      if (isAllOversOpen && allOversView && !allOversView.hidden) {
        renderAllOversPage();
      }
    }

    const battingBox = document.getElementById("battingTable");
    const bowlingBox = document.getElementById("bowlingTable");
    const scorecardInningsHost = document.getElementById("mcScorecardInnings");
    const infoStatus = document.getElementById("mcInfoStatus");

    if (infoStatus && data.status) {
      infoStatus.textContent = data.status;
    }

    if (scorecardInningsHost) {
      scorecardInningsHost.innerHTML = renderDetailInningsSummary(
        data,
        currentOpenMatchSnapshot?.mini || null,
        listMatch
      );
    }

    const batting = Array.isArray(data.batting) ? data.batting : [];
    const bowling = Array.isArray(data.bowling) ? data.bowling : [];

    if (battingBox) {
      battingBox.innerHTML = renderTable(
        ["Batter", "R", "B", "4s", "6s", "SR"],
        batting.map(player => [
          { name: player.name, dismissal: player.dismissal || "" },
          player.runs,
          player.balls,
          player.fours,
          player.sixes,
          player.sr ?? "—"
        ]),
        "mc-scorecard-batting-table"
      );
    }

    if (bowlingBox) {
      bowlingBox.innerHTML = renderTable(
        ["Bowler", "O", "R", "W", "Econ"],
        bowling.map(player => [
          player.name, player.overs, player.runs,
          player.wickets, player.econ
        ]),
        "mc-bowling-table"
      );
    }

    if (currentOpenMatchKind === "Live" && currentOpenMatchSnapshot?.mini && !detailView.hidden) {
      syncMiniPlayersToScorecard(currentOpenMatchSnapshot.mini);
    }
    renderScorecardTab();
  } catch (error) {
    if (error?.name === "AbortError") return;
    console.error("Live score refresh error:", error);
  }
}

function startCommentaryUpdates(matchId, shouldPoll = true) {
  clearInterval(commentaryTimer);
  clearInterval(scoreRefreshTimer);
  commentaryTimer = null;
  scoreRefreshTimer = null;
  previousDeliveryId = null;
  currentCommentaryMatchId = String(matchId);

  loadCommentary(matchId);

  if (shouldPoll) {
    commentaryTimer = setInterval(() => {
      const isStillActiveView = !detailView.hidden || (allOversView && !allOversView.hidden);
      if (currentCommentaryMatchId === String(matchId) && isStillActiveView) {
        loadCommentary(matchId);
      }
    }, 5000);

    scoreRefreshTimer = setInterval(() => {
      const isStillActiveView = !detailView.hidden || (allOversView && !allOversView.hidden);
      if (currentOpenMatchId === String(matchId) && isStillActiveView) {
        refreshMatchScore(matchId);
      }
    }, 15000);
  }
}

function stopCommentaryUpdates() {
  clearInterval(commentaryTimer);
  clearInterval(scoreRefreshTimer);
  commentaryTimer = null;
  scoreRefreshTimer = null;
  currentCommentaryMatchId = null;
  lastLiveEventDeliveryId = null;
  lastLiveRibbonScrollKey = null;
}

// Main app navigation
function navigateToPage(page, options = {}) {
  const { preserveFilter = false } = options;
  const allowedPages = ["home", "matches", "series", "rankings", "teams", "points", "channels"];
  const targetPage = allowedPages.includes(page) ? page : "home";
  stopCommentaryUpdates();
  isAllOversOpen = false;
  allOversSelectedInningsId = null;
  currentOpenMatchId = null;
  currentOpenMatchSnapshot = null;
  activeMatchRequestToken += 1;
  detailView.hidden = true;
  if (allOversView) allOversView.hidden = true;
  document.body.classList.remove("is-match-centre");
  currentPage = targetPage;

  if (mobileSubnav) {
    mobileSubnav.hidden = targetPage === "matches";
  }

  document.querySelectorAll(".nav-item, .desktop-nav-link, .mobile-subnav-link").forEach(button => {
    const isActive = button.dataset.page === targetPage;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-current", isActive ? "page" : "false");
  });

  homeView.hidden = targetPage !== "home";
  matchesView.hidden = targetPage !== "matches";
  if (seriesView) seriesView.hidden = targetPage !== "series";
  if (rankingsView) rankingsView.hidden = targetPage !== "rankings";
  if (teamsView) teamsView.hidden = targetPage !== "teams";
  if (pointsView) pointsView.hidden = targetPage !== "points";
  if (channelsView) channelsView.hidden = targetPage !== "channels";

  if (targetPage === "matches") {
    if (!preserveFilter) {
      activeFilter = "Live";
    }
    updateMatchTabsUI(activeFilter);
  }

  renderActiveListView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    navigateToPage(button.dataset.page);
  });
});

// Open Home dashboard by default when the app starts.
navigateToPage("home");
