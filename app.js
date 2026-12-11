// CreasePulse Application — Live Cricket Scores, Series, Match Centre & Discovery
// Wicketly Android uses the hosted Express API proxy.
const API_BASE = "https://cricket-api-worker.royalesports56.workers.dev";

const appRoot = document.getElementById("app");
const modalRoot = document.getElementById("modalRoot");

// ===== STORAGE KEYS =====
const STORAGE_KEYS = {
  POLL: "cp_match_poll_v1",
  FAVOURITES: "cp_favourites_v1",
  SETTINGS: "cp_settings_v1",
  PROFILE: "cp_profile_v1",
  ALERTS_READ: "cp_alerts_read_v1"
};

// ===== DEFAULT STATE =====
let allMatches = [];
let isLoadingMatches = true;
let matchesLoadError = "";
let currentView = "home"; // home | matches | series | news | more | matchCentre | morePlayers | morePlayerProfile | moreTeams | moreTeamProfile | moreRankings | moreRecords | moreFavourites | moreSettings
let viewHistory = [];

let homeTab = "live"; // live | forYou | upcoming | finished
let matchesTab = "live"; // live | forYou | upcoming | finished
let seriesTab = "overview"; // overview | matches | points | teams | stats | venues | news
let seriesMatchesFilter = "all"; // all | live | upcoming | finished
let seriesStatsMode = "batting"; // batting | bowling
let selectedSeriesName = "";
let newsChip = "all"; // all | live | results | previews
let collapsedSeriesGroups = new Set();

let topSearchOpen = false;
let topSearchQuery = "";

let currentOpenMatchId = null;
let currentOpenMatchKind = "Live";
let currentMatchCentreTab = "live"; // info | live | commentary | scorecard | history | points
let currentScorecardInningsIdx = -1;
let currentInfoTeamIdx = 0;
let commentaryFilter = "all"; // all | wickets | boundaries | overs
let commentaryVisibleOversLimit = 6;
let activeMatchRequestToken = 0;
let lastLiveEventDeliveryId = null;

// More Subviews State
let playersRoleChip = "all"; // all | batter | bowler | allrounder | keeper
let playersSearchQuery = "";
let selectedPlayerKey = "";
let playerProfileTab = "overview"; // overview | stats | matches | news
let playerProfileFormat = "T20"; // T20 | ODI | Test

let teamsSegment = "international"; // international | domestic | women
let teamsSearchQuery = "";
let selectedTeamKey = "";
let teamProfileTab = "overview"; // overview | squad | matches | stats | news

let rankingsGender = "men"; // men | women
let rankingsFormat = "T20I"; // T20I | ODI | Test
let rankingsCategory = "teams"; // teams | batters | bowlers | allrounders

let recordsCategory = "batting"; // batting | bowling | team
let recordsFormat = "T20"; // T20 | ODI | Test

let favouritesTab = "teams"; // teams | players | series
let activeModal = null; // null | notifications | profile | matchSwitcher | seriesPicker | matchMore | about | help

// ===== CACHES & REQUEST QUEUE =====
const matchCardScoreCache = new Map();
const matchCardScoreLoading = new Set();
const matchDetailCache = new Map();
const matchCommentaryCache = new Map();
const commentaryRevealState = new Map();
const matchLiveProgressionCache = new Map();
const matchAuthoritativeStore = new Map();
const completedCardCache = new Map();
const localPollVoteMemory = new Map();
const loadedLogoUrlCache = new Set();
const failedLogoUrlCache = new Set();

const MAX_CONCURRENT_REQUESTS = 4;
const DETAIL_CACHE_TTL_MS = 1800;
const LIVE_POLL_INTERVAL_MS = 2000;
const highPriorityQueue = [];
const lowPriorityQueue = [];
const inFlightRequests = new Map();
const livePollInFlight = new Set();
let activeRequests = 0;
let livePollTimer = null;
let livePollTickCount = 0;
let listRefreshTimer = null;
let lastMatchCentreScrollRenderSig = "";

// ===== LOCAL PERSISTENCE HELPERS =====
function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function getFavouritesState() {
  const saved = readJsonStorage(STORAGE_KEYS.FAVOURITES, {});
  return {
    teams: Array.isArray(saved.teams) ? saved.teams : [],
    players: Array.isArray(saved.players) ? saved.players : [],
    series: Array.isArray(saved.series) ? saved.series : [],
    matches: Array.isArray(saved.matches) ? saved.matches : []
  };
}

function saveFavouritesState(next) {
  writeJsonStorage(STORAGE_KEYS.FAVOURITES, next);
}

function getSettingsState() {
  const saved = readJsonStorage(STORAGE_KEYS.SETTINGS, {});
  return {
    theme: ["system", "light", "dark"].includes(saved.theme) ? saved.theme : "light",
    language: ["en", "hi", "gu"].includes(saved.language) ? saved.language : "en",
    notifyLiveScores: saved.notifyLiveScores !== undefined ? Boolean(saved.notifyLiveScores) : true,
    notifyMatchStart: saved.notifyMatchStart !== undefined ? Boolean(saved.notifyMatchStart) : true,
    notifyMilestones: Boolean(saved.notifyMilestones),
    notifyNews: Boolean(saved.notifyNews)
  };
}

function saveSettingsState(next) {
  writeJsonStorage(STORAGE_KEYS.SETTINGS, next);
  applyThemePreference(next.theme);
}

function getProfileState() {
  const saved = readJsonStorage(STORAGE_KEYS.PROFILE, {});
  const name = String(saved.name || "").trim();
  const initials = name
    ? name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase()
    : "AV";
  return {
    signedIn: Boolean(saved.signedIn && name),
    name: name || "Guest",
    initials
  };
}

function saveProfileState(next) {
  writeJsonStorage(STORAGE_KEYS.PROFILE, next);
}

function applyThemePreference(theme) {
  let dark = false;
  if (theme === "dark") {
    dark = true;
  } else if (theme === "system" && window.matchMedia) {
    dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  document.body.classList.toggle("cp-dark", dark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", dark ? "#111C33" : "#ffffff");
  }
}

// ===== HTML ESCAPING & FORMATTING =====
function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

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

function normalizePlayerName(name = "") {
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function getInitials(name = "") {
  const words = String(name)
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "PL";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

// ===== SVG ICONS (EXACT CREASEPULSE SET) =====
const ICONS = {
  search: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  bell: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15z"/><path d="M10 21h4"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  moreDots: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>',
  chevronDownDark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#101B35" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  chevronDownBlue: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#176BFF" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  chevronUpMuted: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5B6B82" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  chevronRightMuted: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5B6B82" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  checkWhite: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  star: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  starFilled: '<svg width="22" height="22" viewBox="0 0 24 24" fill="#176BFF" stroke="#176BFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  navHome: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/></svg>',
  navMatches: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/></svg>',
  navSeries: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 01-10 0zM12 14v5M8 20h8"/></svg>',
  navNews: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h8M8 13h5"/></svg>',
  navMore: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/></svg>',
  playerIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
  teamsIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 14.5c3 0 6 1.5 6 4.5"/></svg>',
  rankingsIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
  settingsIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  helpIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17h.01"/></svg>',
  infoIcon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></svg>',
  closeX: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>'
};

// ===== REQUEST QUEUE =====
function drainRequestQueue() {
  while (activeRequests < MAX_CONCURRENT_REQUESTS) {
    const next = highPriorityQueue.shift() || lowPriorityQueue.shift();
    if (!next) break;
    if (next.aborted) continue;

    activeRequests += 1;

    fetch(`${API_BASE}${next.url}`, next.controller ? { signal: next.controller.signal } : undefined)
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

// ===== TEAM IDENTITY REGISTRY & CIRCULAR BADGES =====
const TEAM_IDENTITY_REGISTRY = [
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
  { canonicalName: "Nepal A", shortCode: "NEPA", aliases: ["Nepal A", "NEP A", "NEPA"], category: "international", countryCode: "np", assetPath: "assets/flags/np.svg", strictShortMatch: true },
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

  // Franchise & Domestic
  { canonicalName: "Abu Dhabi Knight Riders", shortCode: "ADKR", aliases: ["Abu Dhabi Knight Riders"], category: "franchise", countryCode: "", assetPath: "assets/logos/adkr.svg", strictShortMatch: true },
  { canonicalName: "Gulf Giants", shortCode: "GG", aliases: ["Gulf Giants"], category: "franchise", countryCode: "", assetPath: "assets/logos/gulf-giants.svg", strictShortMatch: false },
  { canonicalName: "MI Emirates", shortCode: "MIE", aliases: ["MI Emirates", "Mumbai Indians Emirates"], category: "franchise", countryCode: "", assetPath: "assets/logos/mi-emirates.svg", strictShortMatch: true },
  { canonicalName: "Sharjah Warriorz", shortCode: "SW", aliases: ["Sharjah Warriorz", "Sharjah Wariorz", "Sharjah Warriors"], category: "franchise", countryCode: "", assetPath: "assets/logos/sharjah-warriorz.png", strictShortMatch: true },
  { canonicalName: "Perth Scorchers Women", shortCode: "PRSW", aliases: ["Perth Scorchers Women", "Perth Scorchers W"], category: "franchise", countryCode: "", assetPath: "assets/logos/perth-scorchers.svg", strictShortMatch: true },
  { canonicalName: "Perth Scorchers", shortCode: "PRS", aliases: ["Perth Scorchers"], category: "franchise", countryCode: "", assetPath: "assets/logos/perth-scorchers.svg", strictShortMatch: true },
  { canonicalName: "Brisbane Heat Women", shortCode: "BRHW", aliases: ["Brisbane Heat Women", "Brisbane Heat W"], category: "franchise", countryCode: "", assetPath: "assets/logos/brisbane-heat.svg", strictShortMatch: true },
  { canonicalName: "Brisbane Heat", shortCode: "BRH", aliases: ["Brisbane Heat"], category: "franchise", countryCode: "", assetPath: "assets/logos/brisbane-heat.svg", strictShortMatch: true },
  { canonicalName: "Sydney Sixers Women", shortCode: "SYSW", aliases: ["Sydney Sixers Women", "Sydney Sixers W"], category: "franchise", countryCode: "", assetPath: "assets/logos/sydney-sixers.svg", strictShortMatch: true },
  { canonicalName: "Sydney Sixers", shortCode: "SYS", aliases: ["Sydney Sixers"], category: "franchise", countryCode: "", assetPath: "assets/logos/sydney-sixers.svg", strictShortMatch: true },
  { canonicalName: "New South Wales", shortCode: "NSW", aliases: ["New South Wales", "New South Wales Blues"], category: "domestic", countryCode: "", assetPath: "assets/logos/nsw.png", strictShortMatch: true },
  { canonicalName: "Western Australia", shortCode: "WA", aliases: ["Western Australia", "Western Warriors"], category: "domestic", countryCode: "", assetPath: "assets/logos/western-australia.png", strictShortMatch: true },
  { canonicalName: "Victoria", shortCode: "VIC", aliases: ["Victoria", "Victoria Men"], category: "domestic", countryCode: "", assetPath: "assets/logos/victoria.svg", strictShortMatch: true },
  { canonicalName: "Queensland", shortCode: "QL", aliases: ["Queensland", "Quensland", "Queensland Bulls"], category: "domestic", countryCode: "", assetPath: "assets/logos/queensland.svg", strictShortMatch: true },
  { canonicalName: "South Australia", shortCode: "SAUS", aliases: ["South Australia", "South Australia Redbacks"], category: "domestic", countryCode: "", assetPath: "assets/logos/south-australia.webp", strictShortMatch: true },
  { canonicalName: "Tasmania", shortCode: "TAS", aliases: ["Tasmania", "Tasmanian Tigers"], category: "domestic", countryCode: "", assetPath: "assets/logos/tasmania.png", strictShortMatch: true },
  { canonicalName: "Dolphins", shortCode: "DOL", aliases: ["Dolphins", "Hollywoodbets Dolphins", "KwaZulu-Natal Dolphins"], category: "domestic", countryCode: "", assetPath: "assets/logos/dolphins.svg", strictShortMatch: true },
  { canonicalName: "Warriors", shortCode: "WAR", aliases: ["Warriors", "Wariors", "Eastern Province Warriors"], category: "domestic", countryCode: "", assetPath: "assets/logos/warriors.svg", strictShortMatch: false },
  { canonicalName: "Lions", shortCode: "LIONS", aliases: ["Lions", "DP World Lions", "Highveld Lions"], category: "domestic", countryCode: "", assetPath: "assets/logos/lions-sa.jpg", strictShortMatch: false },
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
  return Boolean(clean && /^(?:https?:\/\/|\/|assets\/)/i.test(clean));
}

function getTeamShortName(name = "", teamDetail = {}) {
  const explicitShort = String(teamDetail?.short_name || "").trim();
  if (explicitShort) return explicitShort.toUpperCase();

  const nameLookup =
    TEAM_BY_NORMALIZED_NAME.get(normalizeTeamLookupKey(name)) ||
    TEAM_BY_NORMALIZED_NAME.get(normalizeTeamToken(name));
  if (nameLookup?.shortCode) return nameLookup.shortCode.toUpperCase();

  const words = String(name)
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "TM";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map(word => word[0]).join("").slice(0, 4).toUpperCase();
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
    const badgeText = shortName.slice(0, 4);
    const localAssetPath = entry?.assetPath || "";
    const localAssetKind = localAssetPath ? (entry?.category === "international" ? "flag" : "logo") : "";

    base = {
      key: normalizeTeamToken(entry?.canonicalName || rawName || shortName) || "team",
      displayName,
      shortName,
      badgeText,
      category: entry?.category || (/women|\bw\b/i.test(displayName) ? "women" : "domestic"),
      isWomen: /\bwomen\b|\bw\b$/i.test(displayName) || /women/i.test(shortName),
      countryCode: entry?.countryCode || "",
      apiLogo,
      localAssetPath,
      localAssetKind
    };
    resolvedTeamIdentityCache.set(cacheKey, base);
  }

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

function renderTeamBadgeMarkup(teamName = "", teamDetail = {}, options = {}) {
  const { size = "sm", blue = false, extraClass = "" } = options;
  const identity = resolveTeamIdentity(teamName, teamDetail);
  const sizeCls = size === "l" ? " l" : size === "xl" ? " xl" : size === "mc" ? " mc" : "";
  const blueCls = blue ? " b" : "";
  const extra = extraClass ? ` ${extraClass}` : "";

  if (identity.src) {
    const isFlag = identity.assetKind === "flag";
    const wrapFlagCls = isFlag ? " is-flag-wrap" : "";
    const imgCls = isFlag ? "is-flag" : "is-crest";
    const backupAttrs = identity.localFallback
      ? ` data-local-fallback="${escapeHTML(identity.localFallback)}" data-local-kind="${escapeHTML(identity.localKind)}"`
      : "";
    return `<span class="lg${sizeCls}${blueCls}${extra} has-media${wrapFlagCls}" title="${escapeHTML(identity.displayName)}"><img class="lg-img ${imgCls}" src="${escapeHTML(identity.src)}" alt="${escapeHTML(identity.displayName)}" loading="eager" decoding="async" referrerpolicy="no-referrer" data-fallback="${escapeHTML(identity.badgeText)}"${backupAttrs}></span>`;
  }

  return `<span class="lg${sizeCls}${blueCls}${extra}" title="${escapeHTML(identity.displayName)}">${escapeHTML(identity.badgeText)}</span>`;
}

document.addEventListener("load", event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains("lg-img")) return;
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
    const isFlag = img.dataset.localKind === "flag";
    img.classList.toggle("is-flag", isFlag);
    img.classList.toggle("is-crest", !isFlag);
    const parent = img.parentElement;
    if (parent) parent.classList.toggle("is-flag-wrap", isFlag);
    img.src = localFallback;
    return;
  }

  const parent = img.parentElement;
  if (parent && parent.classList.contains("lg")) {
    parent.classList.remove("has-media", "is-flag-wrap");
    parent.textContent = img.dataset.fallback || "TM";
  }
}, true);

// ===== MATCH CLASSIFICATION & PARSING HELPERS =====
function getMatchKind(status = "", title = "") {
  const statusText = String(status).toLowerCase().trim();
  const titleText = String(title).toLowerCase();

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

function parseMatchHeaderMeta(match = {}) {
  const title = String(match.title || "").trim();
  const series = String(match.series || match.series_name || "").trim();

  const vsComma = title.match(/^.+?\svs\s.+?,\s*(.+?)(?:\s*[-–|]\s*(.+))?$/i);
  if (vsComma) {
    const matchInfo = vsComma[1].replace(/\s*[-–|]\s*.*$/, "").trim();
    return matchInfo || series || "Cricket Match";
  }

  const fmtMatch = title.match(/^(T20I|T20|ODI|Test)(?=[A-Z])/);
  if (fmtMatch) {
    return series ? `${fmtMatch[1]} · ${series}` : fmtMatch[1];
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
  if (fmtMatch) return `${fmtMatch[1]} Matches`;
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
      overs: singleInnings[2].trim()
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

function getUserLocalTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

function parseClockTimeToMinutes(rawTime = "") {
  const m12 = String(rawTime || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    let h = Number(m12[1]);
    const min = Number(m12[2]);
    const meridiem = m12[3].toUpperCase();
    if (h === 12) h = meridiem === "AM" ? 0 : 12;
    else if (meridiem === "PM") h += 12;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return h * 60 + min;
  }
  const m24 = String(rawTime || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const h = Number(m24[1]);
    const min = Number(m24[2]);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return h * 60 + min;
  }
  return null;
}

function formatYmdInTimeZone(dateObj, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(timeZone ? { timeZone } : {})
    });
    return fmt.format(dateObj);
  } catch {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
}

function formatTime12HourClean(dateObj, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      ...(timeZone ? { timeZone } : {})
    });
    return fmt.format(dateObj).replace(/\b(am|pm)\b/gi, m => m.toUpperCase());
  } catch {
    try {
      return dateObj.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })
        .replace(/\b(am|pm)\b/gi, m => m.toUpperCase());
    } catch {
      return "";
    }
  }
}

function formatUpcomingTiming(match = {}) {
  const dateText = String(match.date || match.match_date || "").trim();
  const startTime = String(match.start_time || "").trim();
  const userTz = getUserLocalTimeZone();

  let utcMinutes = null;
  const gmtMatch = startTime.match(/(\d{1,2}:\d{2}(?:\s*[AP]M)?)\s*(?:GMT|UTC)\b/i);
  if (gmtMatch) {
    utcMinutes = parseClockTimeToMinutes(gmtMatch[1]);
  }
  if (utcMinutes === null) {
    const istMatch = startTime.match(/(\d{1,2}:\d{2}(?:\s*[AP]M)?)\s*IST\b/i);
    if (istMatch) {
      const istMin = parseClockTimeToMinutes(istMatch[1]);
      if (istMin !== null) {
        utcMinutes = (istMin - 330 + 1440) % 1440;
      }
    }
  }

  let utcTimestamp = null;
  const numericTs = Number(match.start_timestamp || match.timestamp || 0);
  if (Number.isFinite(numericTs) && numericTs > 1000000000) {
    utcTimestamp = numericTs > 1e12 ? numericTs : numericTs * 1000;
  } else if (utcMinutes !== null) {
    const now = new Date();
    let y = now.getUTCFullYear();
    let m = now.getUTCMonth();
    let d = now.getUTCDate();
    if (dateText) {
      const parsedDate = Date.parse(dateText);
      if (Number.isFinite(parsedDate)) {
        const ref = new Date(parsedDate);
        y = ref.getUTCFullYear();
        m = ref.getUTCMonth();
        d = ref.getUTCDate();
      }
    }
    const utcHour = Math.floor(utcMinutes / 60);
    const utcMin = utcMinutes % 60;
    utcTimestamp = Date.UTC(y, m, d, utcHour, utcMin, 0, 0);
  }

  if (utcTimestamp !== null) {
    const dt = new Date(utcTimestamp);
    const localTimeStr = formatTime12HourClean(dt, userTz);
    const utcYmd = formatYmdInTimeZone(dt, "UTC");
    const localYmd = formatYmdInTimeZone(dt, userTz);
    let dateShiftLabel = "";
    let formattedLocalDate = dateText;

    if (localYmd !== utcYmd) {
      dateShiftLabel = localYmd > utcYmd ? "Next day" : "Prev day";
    }
    if (dateText && Number.isFinite(Date.parse(dateText))) {
      try {
        formattedLocalDate = new Intl.DateTimeFormat(undefined, {
          weekday: "short",
          day: "numeric",
          month: "short",
          ...(userTz ? { timeZone: userTz } : {})
        }).format(dt);
      } catch {
        formattedLocalDate = dateText;
      }
    }

    const displayDate = formattedLocalDate || dateShiftLabel || "Upcoming";
    const parts = [{ value: localTimeStr || "TBA", zone: "" }];
    const combined = [formattedLocalDate || dateShiftLabel, localTimeStr].filter(Boolean).join(" · ");

    return {
      date: displayDate,
      dateShiftLabel,
      hasExplicitDate: Boolean(formattedLocalDate),
      time: localTimeStr || "TBA",
      combined: combined || localTimeStr || "Schedule to be announced",
      parts
    };
  }

  // Safe fallback if no GMT/IST/timestamp can be parsed
  const localOnlyMatch = startTime.match(/(\d{1,2}:\d{2}(?:\s*[AP]M)?)(?:\s*LOCAL)?/i);
  const fallbackTime = localOnlyMatch
    ? localOnlyMatch[1].trim().replace(/\b(am|pm)\b/gi, m => m.toUpperCase())
    : "";

  if (dateText && fallbackTime) {
    return { date: dateText, dateShiftLabel: "", hasExplicitDate: true, time: fallbackTime, combined: `${dateText} · ${fallbackTime}`, parts: [{ value: fallbackTime, zone: "" }] };
  }
  if (dateText) {
    return { date: dateText, dateShiftLabel: "", hasExplicitDate: true, time: "", combined: dateText, parts: [] };
  }
  if (fallbackTime) {
    return { date: "Upcoming", dateShiftLabel: "", hasExplicitDate: false, time: fallbackTime, combined: fallbackTime, parts: [{ value: fallbackTime, zone: "" }] };
  }
  return { date: "Upcoming", dateShiftLabel: "", hasExplicitDate: false, time: "TBA", combined: "Schedule to be announced", parts: [] };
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
  const orderedInnings = [...innings].sort((a, b) => Number(a.innings || 0) - Number(b.innings || 0));

  const hasCurrentScore = Boolean(
    data.current_score &&
    (data.current_score.runs !== undefined ||
      data.current_score.wickets !== undefined ||
      data.current_score.team)
  );

  if (!orderedInnings.length && !hasCurrentScore) return null;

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
        ? String(inn.overs)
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

  return {
    teamScores,
    currentInningsTeamIndex,
    runRate: latest.run_rate ?? data.run_rate ?? null,
    statusText
  };
}

// ===== LIVE MATCH PROGRESSION & DETAIL SYNCHRONIZATION =====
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
        runRate: inn.run_rate ?? null,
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
        runRate: inn.runRate ?? existing?.runRate ?? null,
        ballNbr: inn.ballNbr ?? null,
        isDeclared: Boolean(inn.isDeclared || existing?.isDeclared),
        isFollowOn: Boolean(inn.isFollowOn || existing?.isFollowOn)
      };

      if (!existing || isFresherInningsScore(candidate, existing)) {
        byInningsId.set(id, candidate);
      } else {
        byInningsId.set(id, {
          ...existing,
          ballNbr: existing.ballNbr ?? candidate.ballNbr,
          teamId: existing.teamId ?? candidate.teamId,
          isDeclared: Boolean(existing.isDeclared || candidate.isDeclared),
          isFollowOn: Boolean(existing.isFollowOn || candidate.isFollowOn)
        });
      }
    });

  const normalizedInnings = [...byInningsId.values()].sort((a, b) => a.inningsId - b.inningsId);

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
          overs: mini.overs ?? normalizedInnings[activeIdx].overs,
          runRate: mini.currentRunRate ?? normalizedInnings[activeIdx].runRate
        };
      }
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
      runRate: cs.run_rate ?? data.run_rate ?? null,
      ballNbr: null
    });
  }

  if (!normalizedInnings.length) {
    return {
      inningsNumber: 0,
      allInnings: [],
      leftTeam: { short: t0Short, fullName: t0Full, detail: t0Detail, runs: null, wickets: null, overs: null, isBatting: false },
      rightTeam: { short: t1Short, fullName: t1Full, detail: t1Detail, runs: null, wickets: null, overs: null, isBatting: false }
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
      allInnings: normalizedInnings,
      leftTeam: { ...first, isBatting: kind === "Live" },
      rightTeam: { short: otherShort, fullName: otherFull, detail: otherDetail, runs: null, wickets: null, overs: null, isBatting: false }
    };
  }

  const firstInnings = normalizedInnings[0];
  const latestInnings = normalizedInnings[normalizedInnings.length - 1];

  return {
    inningsNumber: latestInnings.inningsId || 2,
    allInnings: normalizedInnings,
    leftTeam: { ...latestInnings, isBatting: kind === "Live" },
    rightTeam: { ...firstInnings, isBatting: false }
  };
}

function normalizeCommentaryBall(item) {
  if (!item || typeof item !== "object" || item.type !== "ball") return item;
  const events = Array.isArray(item.event) ? item.event.map(e => String(e || "").toLowerCase()) : [];
  const text = String(item.text || "");
  let result = String(item.result ?? "").trim().toUpperCase();
  let deliveryType = String(item.delivery_type || "").trim().toLowerCase();

  const isTrueWicket =
    events.includes("wicket") ||
    /,\s*(?:out\b|bowled\b|lbw\b|caught\b|stumped\b|run\s*out\b|hit\s*wicket\b)|THATS\s+OUT/i.test(text);

  const isWideOutcome =
    events.includes("wide") || /,\s*wide\b/i.test(text);
  const isNoBallOutcome =
    events.includes("noball") ||
    events.includes("no_ball") ||
    /,\s*no[- ]ball\b|\bno[- ]ball\s+called\b/i.test(text);

  if (!isTrueWicket && isWideOutcome) {
    result = "WD";
    deliveryType = "wide";
  } else if (!isTrueWicket && isNoBallOutcome) {
    result = "NB";
    deliveryType = "no-ball";
  }

  if (result === "W" && !isTrueWicket) {
    if (events.includes("four") || /,\s*FOUR\b/i.test(text)) result = "4";
    else if (events.includes("six") || /,\s*SIX\b/i.test(text)) result = "6";
    else if (events.includes("wide") || /,\s*wide\b/i.test(text)) result = "WD";
    else if (events.includes("noball") || events.includes("no_ball") || /,\s*no\s*ball\b/i.test(text)) result = "NB";
    else if (/,\s*no\s*run\b/i.test(text)) result = "0";
    else if (events.includes("one") || /,\s*1\s*run\b/i.test(text)) result = "1";
    else if (events.includes("two") || /,\s*2\s*runs?\b/i.test(text)) result = "2";
    else if (events.includes("three") || /,\s*3\s*runs?\b/i.test(text)) result = "3";
    else {
      const rMatch = text.match(/,\s*(\d+)\s*runs?\b/i);
      if (rMatch) result = rMatch[1];
    }
    if (deliveryType === "wicket") deliveryType = "runs";
  }

  return {
    ...item,
    result,
    delivery_type: deliveryType || item.delivery_type,
    is_legal_delivery: (isWideOutcome || isNoBallOutcome)
      ? false
      : item.is_legal_delivery,
    is_wicket: isTrueWicket
  };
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

function getCanonicalBallSignature(item) {
  if (!item || typeof item !== "object") return "";
  const inn = Number(item.innings_id || 1);
  const ball = String(item.ball || "").trim();
  const ts = Number(item.timestamp || 0);
  return `${inn}|${ball}|${ts || String(item.text || "").slice(0, 32)}`;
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

function isLegalDelivery(item) {
  if (!item || typeof item !== "object") return false;
  if (typeof item.is_legal_delivery === "boolean") return item.is_legal_delivery;
  const delivType = String(item.delivery_type || "").trim().toLowerCase();
  if (["wide", "noball", "no_ball", "no-ball"].includes(delivType)) return false;
  const res = String(item.result ?? "").trim().toUpperCase();
  return !res.startsWith("WD") && !res.startsWith("NB");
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

function getMiniProgressionRank(mini) {
  if (!mini || typeof mini !== "object") return null;
  const list = Array.isArray(mini.matchScoreDetails?.inningsScoreList) ? mini.matchScoreDetails.inningsScoreList : [];
  const inningsId = Number(mini.inningsId || list[list.length - 1]?.inningsId || 0);
  const ovBalls = oversToBallCount(mini.overs);
  const activeInnEntry = list.find(i => Number(i.inningsId) === inningsId);
  const ballNbr = Number(activeInnEntry?.ballNbr ?? -1);
  const effectiveBalls = Math.max(ovBalls, ballNbr);
  const runs = Number(mini.batTeam?.teamScore ?? activeInnEntry?.score ?? -1);
  const wickets = Number(mini.batTeam?.teamWkts ?? activeInnEntry?.wickets ?? -1);
  const ts = Number(mini.timestamp || 0);
  const updated = Number(mini.responseLastUpdated || 0);
  const state = String(mini.matchScoreDetails?.state || "").toLowerCase();
  const isComplete = state === "complete" || /\b(won by|match tied|no result|abandoned)\b/i.test(String(mini.customStatus || mini.status || ""));
  return { inningsId, effectiveBalls, runs, wickets, ts, updated, isComplete };
}

function mergeMiniPreservingFields(fresher, older) {
  if (!older) return fresher;
  if (!fresher) return older;
  const fresherRank = getMiniProgressionRank(fresher);
  const olderRank = getMiniProgressionRank(older);
  const sameInnings = fresherRank.inningsId === olderRank.inningsId || fresherRank.inningsId === 0;

  const hasName = obj => Boolean(obj && String(obj.name || "").trim());
  const pickPlayer = (a, b) => (hasName(a) ? a : (sameInnings && hasName(b) ? b : a));

  const fresherList = Array.isArray(fresher.matchScoreDetails?.inningsScoreList) ? fresher.matchScoreDetails.inningsScoreList : [];
  const olderList = Array.isArray(older.matchScoreDetails?.inningsScoreList) ? older.matchScoreDetails.inningsScoreList : [];
  const mergedInnMap = new Map();
  [...olderList, ...fresherList].forEach(inn => {
    if (!inn) return;
    const id = Number(inn.inningsId || 1);
    const prev = mergedInnMap.get(id);
    if (!prev || isFresherInningsScore(inn, prev)) mergedInnMap.set(id, inn);
  });

  const mergedScoreDetails = {
    ...(older.matchScoreDetails || {}),
    ...(fresher.matchScoreDetails || {}),
    inningsScoreList: [...mergedInnMap.values()].sort((a, b) => Number(a.inningsId) - Number(b.inningsId))
  };

  return {
    ...older,
    ...fresher,
    batTeam: fresher.batTeam?.teamScore !== undefined ? fresher.batTeam : older.batTeam,
    batsmanStriker: pickPlayer(fresher.batsmanStriker, older.batsmanStriker),
    batsmanNonStriker: pickPlayer(fresher.batsmanNonStriker, older.batsmanNonStriker),
    bowlerStriker: pickPlayer(fresher.bowlerStriker, older.bowlerStriker),
    bowlerNonStriker: pickPlayer(fresher.bowlerNonStriker, older.bowlerNonStriker),
    partnerShip: fresher.partnerShip && fresher.partnerShip.runs !== undefined ? fresher.partnerShip : (sameInnings ? older.partnerShip : fresher.partnerShip),
    lastWicket: fresher.lastWicket || (sameInnings ? older.lastWicket : ""),
    latestPerformance: Array.isArray(fresher.latestPerformance) && fresher.latestPerformance.length ? fresher.latestPerformance : (sameInnings ? (older.latestPerformance || []) : []),
    matchUdrs: fresher.matchUdrs || older.matchUdrs || null,
    recentOvsStats: fresher.recentOvsStats || (sameInnings ? older.recentOvsStats : ""),
    matchScoreDetails: mergedScoreDetails,
    status: fresher.status || older.status || "",
    customStatus: fresher.customStatus || older.customStatus || ""
  };
}

function pickFresherMini(incomingMini, existingMini) {
  if (!incomingMini) return existingMini || null;
  if (!existingMini) return incomingMini;
  const a = getMiniProgressionRank(incomingMini);
  const b = getMiniProgressionRank(existingMini);
  if (a.isComplete && !b.isComplete) return mergeMiniPreservingFields(incomingMini, existingMini);
  if (!a.isComplete && b.isComplete) return existingMini;
  if (a.inningsId !== b.inningsId) {
    return a.inningsId > b.inningsId
      ? mergeMiniPreservingFields(incomingMini, existingMini)
      : existingMini;
  }
  if (a.effectiveBalls >= 0 && b.effectiveBalls >= 0 && a.effectiveBalls !== b.effectiveBalls) {
    return a.effectiveBalls > b.effectiveBalls
      ? mergeMiniPreservingFields(incomingMini, existingMini)
      : existingMini;
  }
  if (a.runs !== b.runs) {
    return a.runs > b.runs
      ? mergeMiniPreservingFields(incomingMini, existingMini)
      : existingMini;
  }
  if (a.wickets !== b.wickets) {
    return a.wickets > b.wickets
      ? mergeMiniPreservingFields(incomingMini, existingMini)
      : existingMini;
  }
  if (a.ts && b.ts && a.ts !== b.ts) {
    return a.ts > b.ts
      ? mergeMiniPreservingFields(incomingMini, existingMini)
      : existingMini;
  }
  if (a.updated && b.updated && a.updated < b.updated) {
    return existingMini;
  }
  return mergeMiniPreservingFields(incomingMini, existingMini);
}

function getOrCreateAuthoritativeStore(matchId) {
  const key = String(matchId || "");
  let store = matchAuthoritativeStore.get(key);
  if (!store) {
    store = {
      matchId: key,
      data: null,
      battingByInnings: new Map(),
      bowlingByInnings: new Map(),
      inningsMap: new Map(),
      activeInningsId: 0,
      version: {
        inningsId: 0,
        ovBalls: -1,
        runs: -1,
        wickets: -1,
        updated: 0,
        completed: false
      }
    };
    matchAuthoritativeStore.set(key, store);
  }
  return store;
}

function mergeAuthoritativeLiveData(matchId, incomingData, matchObj = null) {
  const key = String(matchId || "");
  if (!key || !incomingData || typeof incomingData !== "object") {
    return matchDetailCache.get(key)?.data || null;
  }

  const store = getOrCreateAuthoritativeStore(key);
  const prev = store.data || {};
  const incomingInnings = Array.isArray(incomingData.innings) ? incomingData.innings : [];
  const cs = incomingData.current_score || {};
  const candInnId = Number(cs.innings || (incomingInnings.length ? incomingInnings[incomingInnings.length - 1]?.innings : 0) || 0);
  const candBalls = oversToBallCount(cs.overs ?? (incomingInnings.length ? incomingInnings[incomingInnings.length - 1]?.overs : null));
  const candRuns = Number(cs.runs ?? (incomingInnings.length ? incomingInnings[incomingInnings.length - 1]?.runs : -1));
  const candWkts = Number(cs.wickets ?? (incomingInnings.length ? incomingInnings[incomingInnings.length - 1]?.wickets : -1));
  const candCompleted = /\b(won by|match tied|no result|abandoned|complete)\b/i.test(String(incomingData.status || ""));

  // Always preserve and advance inningsMap monotonically
  incomingInnings.forEach((inn, idx) => {
    const id = Number(inn.innings || idx + 1);
    const existing = store.inningsMap.get(id);
    if (!existing || isFresherInningsScore(inn, existing)) {
      store.inningsMap.set(id, { ...existing, ...inn, innings: id });
    }
  });
  if (cs && (cs.runs !== undefined || cs.wickets !== undefined) && candInnId > 0) {
    const existing = store.inningsMap.get(candInnId);
    if (!existing || isFresherInningsScore(cs, existing)) {
      store.inningsMap.set(candInnId, { ...existing, ...cs, innings: candInnId });
    }
  }

  const v = store.version;
  const isRegressing =
    (v.completed && !candCompleted) ||
    (v.inningsId > 0 && candInnId > 0 && candInnId < v.inningsId) ||
    (candInnId === v.inningsId && candBalls >= 0 && v.ovBalls >= 0 && candBalls < v.ovBalls) ||
    (candInnId === v.inningsId && candBalls === v.ovBalls && candRuns >= 0 && v.runs >= 0 && candRuns < v.runs);

  // Cache batting/bowling tables per innings whenever non-empty & non-regressing
  const targetInn = candInnId || v.inningsId || 1;
  const inBatting = Array.isArray(incomingData.batting) ? incomingData.batting : [];
  const inBowling = Array.isArray(incomingData.bowling) ? incomingData.bowling : [];
  if (!isRegressing || !store.battingByInnings.has(targetInn)) {
    if (inBatting.length >= (store.battingByInnings.get(targetInn)?.length || 0)) {
      store.battingByInnings.set(targetInn, inBatting);
    }
  }
  if (!isRegressing || !store.bowlingByInnings.has(targetInn)) {
    if (inBowling.length >= (store.bowlingByInnings.get(targetInn)?.length || 0)) {
      store.bowlingByInnings.set(targetInn, inBowling);
    }
  }

  if (!isRegressing) {
    v.inningsId = Math.max(v.inningsId, candInnId);
    if (candBalls >= 0) v.ovBalls = Math.max(v.ovBalls, candBalls);
    if (candRuns >= 0) v.runs = Math.max(v.runs, candRuns);
    if (candWkts >= 0) v.wickets = Math.max(v.wickets, candWkts);
    if (candCompleted) v.completed = true;
    store.activeInningsId = v.inningsId || targetInn;
  }

  const mergedInnings = [...store.inningsMap.values()].sort((a, b) => Number(a.innings || 0) - Number(b.innings || 0));
  const latestStoredInn = mergedInnings.length ? mergedInnings[mergedInnings.length - 1] : null;
  const authoritativeCurrentScore = isRegressing
    ? (prev.current_score || latestStoredInn || cs)
    : (cs && (cs.runs !== undefined || cs.wickets !== undefined) ? cs : (latestStoredInn || prev.current_score));

  const mergedData = {
    ...prev,
    ...incomingData,
    title: incomingData.title || prev.title || matchObj?.title || "",
    venue: incomingData.venue || prev.venue || "",
    start_time: incomingData.start_time || prev.start_time || matchObj?.start_time || "",
    teams: Array.isArray(incomingData.teams) && incomingData.teams.length >= 2 ? incomingData.teams : (prev.teams || matchObj?.teams || []),
    team_details: Array.isArray(incomingData.team_details) && incomingData.team_details.length >= 2 ? incomingData.team_details : (prev.team_details || matchObj?.team_details || []),
    status: isRegressing && prev.status ? prev.status : (incomingData.status || prev.status || ""),
    run_rate: isRegressing && prev.run_rate !== undefined ? prev.run_rate : (incomingData.run_rate ?? prev.run_rate),
    innings: mergedInnings.length ? mergedInnings : (prev.innings || []),
    current_score: authoritativeCurrentScore,
    batting: store.battingByInnings.get(store.activeInningsId || targetInn) || (inBatting.length ? inBatting : (prev.batting || [])),
    bowling: store.bowlingByInnings.get(store.activeInningsId || targetInn) || (inBowling.length ? inBowling : (prev.bowling || [])),
    battingByInnings: store.battingByInnings,
    bowlingByInnings: store.bowlingByInnings
  };

  store.data = mergedData;
  return mergedData;
}

function mergeMatchCommentaryProgression(matchId, incomingMini = null, incomingCommentary = []) {
  const key = String(matchId || "");
  if (!key) {
    return {
      mini: incomingMini,
      commentaryItems: (Array.isArray(incomingCommentary) ? incomingCommentary : []).map(normalizeCommentaryBall)
    };
  }

  let entry = matchLiveProgressionCache.get(key);
  if (!entry) {
    entry = { bestMini: null, ballsByInnings: new Map(), canonicalSeen: new Set(), nonBallMap: new Map() };
    matchLiveProgressionCache.set(key, entry);
  }

  entry.bestMini = pickFresherMini(incomingMini, entry.bestMini);

  const items = Array.isArray(incomingCommentary) ? incomingCommentary : [];
  for (let idx = items.length - 1; idx >= 0; idx -= 1) {
    const rawItem = items[idx];
    if (!rawItem || typeof rawItem !== "object") continue;
    if (rawItem.type !== "ball") {
      if (rawItem.type === "info" && String(rawItem.text || "").trim()) {
        const infoKey = `${rawItem.timestamp || 0}|${String(rawItem.text).slice(0, 48)}`;
        entry.nonBallMap.set(infoKey, { ...rawItem, _seq: entry.nonBallMap.size + 1 });
      }
      continue;
    }
    const item = normalizeCommentaryBall(rawItem);
    const innId = Number(item.innings_id || entry.bestMini?.inningsId || 1);
    if (!entry.ballsByInnings.has(innId)) {
      entry.ballsByInnings.set(innId, new Map());
    }
    const innMap = entry.ballsByInnings.get(innId);
    const ballKey = getCommentaryBallKey(item);
    const canonSig = getCanonicalBallSignature(item);
    const existing = innMap.get(ballKey);
    if (!existing && canonSig && entry.canonicalSeen.has(canonSig)) {
      continue;
    }
    if (canonSig) entry.canonicalSeen.add(canonSig);
    innMap.set(ballKey, { ...item, _seq: existing?._seq ?? innMap.size + 1 });
  }

  const combinedBalls = [];
  entry.ballsByInnings.forEach(innMap => innMap.forEach(ball => combinedBalls.push(ball)));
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

  const infoItems = [...entry.nonBallMap.values()].sort((a, b) => {
    const tsDiff = Number(b.timestamp || 0) - Number(a.timestamp || 0);
    if (tsDiff !== 0) return tsDiff;
    return Number(b._seq || 0) - Number(a._seq || 0);
  });

  return {
    mini: entry.bestMini,
    commentaryItems: [...combinedBalls, ...infoItems]
  };
}

function compareCommentaryBallOrder(a, b) {
  const innA = Number(a?.innings_id || 1);
  const innB = Number(b?.innings_id || 1);
  if (innA !== innB) return innA - innB;
  const ca = parseBallCoordinate(a?.ball);
  const cb = parseBallCoordinate(b?.ball);
  if (ca.valid && cb.valid && ca.overIdx !== cb.overIdx) return ca.overIdx - cb.overIdx;
  const tsA = Number(a?.timestamp || 0);
  const tsB = Number(b?.timestamp || 0);
  if (tsA && tsB && tsA !== tsB) return tsA - tsB;
  if (ca.valid && cb.valid && ca.ballPart !== cb.ballPart) return ca.ballPart - cb.ballPart;
  return Number(a?._seq || 0) - Number(b?._seq || 0);
}

function queueNewCommentaryBalls(matchId, commentaryItems = []) {
  const key = String(matchId);
  const allBalls = (Array.isArray(commentaryItems) ? commentaryItems : [])
    .filter(item => item && item.type === "ball");
  let state = commentaryRevealState.get(key);

  if (!state) {
    const initialBalls = [...allBalls].sort((a, b) => compareCommentaryBallOrder(b, a));
    state = {
      visibleBalls: initialBalls,
      visibleKeys: new Set(initialBalls.map(getCommentaryBallKey)),
      queuedKeys: new Set(),
      queue: [],
      timer: null
    };
    commentaryRevealState.set(key, state);
    return;
  }

  const incoming = allBalls
    .filter(item => {
      const k = getCommentaryBallKey(item);
      return k && !state.visibleKeys.has(k) && !state.queuedKeys.has(k);
    })
    .sort(compareCommentaryBallOrder);

  incoming.forEach(item => {
    const k = getCommentaryBallKey(item);
    state.queuedKeys.add(k);
    state.queue.push(item);
  });

  if (state.queue.length && !state.timer) {
    const revealNext = () => {
      state.timer = null;
      const next = state.queue.shift();
      if (!next) return;
      const k = getCommentaryBallKey(next);
      state.queuedKeys.delete(k);

      if (!state.visibleKeys.has(k)) {
        state.visibleKeys.add(k);
        state.visibleBalls.push(next);
        state.visibleBalls.sort((a, b) => compareCommentaryBallOrder(b, a));

        if (currentView === "matchCentre" &&
            String(currentOpenMatchId) === key &&
            currentMatchCentreTab === "commentary") {
          patchMatchCentreLiveDOM();
        }
      }

      if (state.queue.length) state.timer = setTimeout(revealNext, 700);
    };

    state.timer = setTimeout(revealNext, 700);
  }
}
function getActiveInningsBalls(commentaryItems = [], mini = null, explicitInningsId = null, matchId = null) {
  const targetInnings = Number(explicitInningsId || mini?.inningsId || 0);
  const storedMap = matchId
    ? matchLiveProgressionCache.get(String(matchId))?.ballsByInnings.get(targetInnings)
    : null;

  const rawFromList = (Array.isArray(commentaryItems) ? commentaryItems : []).filter(item => item && item.type === "ball");
  const sourcePool = [];
  if (storedMap && storedMap.size) storedMap.forEach(item => sourcePool.push(item));
  rawFromList.forEach(item => sourcePool.push(item));
  if (!sourcePool.length) return [];

  const resolvedInnings = targetInnings > 0 ? targetInnings : Number(rawFromList[0]?.innings_id || sourcePool[0]?.innings_id || 1);
  const filtered = sourcePool.filter(item => Number(item.innings_id || resolvedInnings) === resolvedInnings);
  if (!filtered.length) return [];

  const seen = new Map();
  filtered.forEach(item => {
    const key = getCommentaryBallKey(item);
    if (!seen.has(key)) seen.set(key, item);
  });

  const chronological = [...seen.values()];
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
        deliveries: [],
        legalBallCount: 0,
        totalRuns: 0,
        isCurrent: false,
        isComplete: false
      });
    }
    const group = groups.get(overIdx);
    group.deliveries.push(item);
    if (isLegalDelivery(item)) group.legalBallCount += 1;
    group.totalRuns += parseDeliveryRuns(item);
  });

  const sorted = [...groups.values()].sort((a, b) => a.overIdx - b.overIdx);
  const expectedFromScore = scoreOvBalls > 0
    ? Math.floor(scoreOvBalls / 6) + 1
    : 0;
  const latestBallOver = sorted.length ? sorted[sorted.length - 1].displayOverNumber : 0;
  const currentOverNumber = Math.max(expectedFromScore, latestBallOver);

  sorted.forEach(group => {
    group.isCurrent = currentOverNumber > 0 && group.displayOverNumber === currentOverNumber;
    group.isComplete = group.legalBallCount >= 6 || (scoreOvBalls > 0 && scoreOvBalls >= group.displayOverNumber * 6);
  });

  return {
    allOversGroups: sorted,
    currentOverNumber,
    currentOverGroup: currentOverNumber > 0
      ? (sorted.find(g => g.displayOverNumber === currentOverNumber) || null)
      : null
  };
}

function ballCountToOversDisplay(totalBalls) {
  if (!Number.isFinite(totalBalls) || totalBalls < 0) return null;
  const completed = Math.floor(totalBalls / 6);
  const rem = totalBalls % 6;
  return rem === 0 ? `${completed}.0` : `${completed}.${rem}`;
}

function reconcilePendingDeliveriesDisplay(inningsInfo, activeBalls = [], kind = "Live") {
  if (!inningsInfo || kind !== "Live" || !Array.isArray(activeBalls) || !activeBalls.length) {
    return inningsInfo;
  }
  const left = inningsInfo.leftTeam;
  if (!left || left.runs === null || left.runs === undefined) return inningsInfo;

  const baseBalls = oversToBallCount(left.overs);
  if (baseBalls < 0) return inningsInfo;

  const targetInn = Number(inningsInfo.inningsNumber || 1);
  const aheadLegalBalls = [];
  let maxLegalCoord = baseBalls;

  activeBalls.forEach(item => {
    if (Number(item?.innings_id || targetInn) !== targetInn) return;
    if (!isLegalDelivery(item)) return;
    const coord = parseBallCoordinate(item.ball);
    if (!coord.valid || coord.ballPart < 1 || coord.ballPart > 6) return;
    const seq = coord.overIdx * 6 + coord.ballPart;
    if (seq > baseBalls && seq <= baseBalls + 6) {
      aheadLegalBalls.push(item);
      if (seq > maxLegalCoord) maxLegalCoord = seq;
    }
  });

  if (!aheadLegalBalls.length || maxLegalCoord <= baseBalls) return inningsInfo;

  const deltaRuns = aheadLegalBalls.reduce((sum, item) => sum + parseDeliveryRuns(item), 0);
  const deltaWkts = aheadLegalBalls.reduce((sum, item) => sum + (item.is_wicket ? 1 : 0), 0);
  const updatedLeft = {
    ...left,
    runs: Number(left.runs) + deltaRuns,
    wickets: left.wickets !== null && left.wickets !== undefined ? Math.min(10, Number(left.wickets) + deltaWkts) : left.wickets,
    overs: ballCountToOversDisplay(maxLegalCoord) || left.overs
  };

  return {
    ...inningsInfo,
    leftTeam: updatedLeft
  };
}

function parseRecentOvsStats(raw = "") {
  const txt = String(raw || "").trim();
  if (!txt) return [];
  return txt
    .split("|")
    .map(part => part.replace(/\.\.\./g, "").trim())
    .filter(Boolean)
    .map(seg => seg.split(/\s+/).filter(Boolean))
    .filter(tokens => tokens.length > 0);
}

function formatLocalUpdateClock(rawUpdated) {
  const num = Number(rawUpdated || 0);
  const ts = num > 1e12 ? num : (num > 1e9 ? num * 1000 : Date.now());
  const userTz = getUserLocalTimeZone();
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      ...(userTz ? { timeZone: userTz } : {})
    }).format(new Date(ts)).replace(/\b(am|pm)\b/gi, m => m.toUpperCase());
  } catch {
    return "";
  }
}

function stripDismissalFromText(text = "") {
  return String(text || "")
    .replace(/\s+(?:c\s+.+?\s+b\s+.+|c\s*&\s*b\s+.+|b\s+.+|lbw\s+.+|st\s+.+?\s+b\s+.+|run\s*out\b.*|hit\s*wicket\b.*|retired\s*(?:hurt|out)\b.*|obstructing\b.*|timed\s*out\b.*|handled\s*the\s*ball\b.*)$/i, "")
    .trim();
}

function parseLastWicketInfo(mini, data, inningsNumber, activeBatters = []) {
  const activeWkts = mini?.batTeam?.teamWkts;
  if (activeWkts !== undefined && activeWkts !== null && Number(activeWkts) === 0) return null;

  const activeNames = new Set(
    (Array.isArray(activeBatters) ? activeBatters : []).map(b => normalizePlayerName(b?.name || "")).filter(Boolean)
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
        return { name: cleanName, runs: fullMatch[3], balls: fullMatch[4] };
      }
      return null;
    }
    const simpleMatch = raw.match(/^(.+?)\s+(\d+)\((\d+)\)(?:\s*-\s*(.+))?$/);
    if (simpleMatch) {
      const cleanName = stripDismissalFromText(simpleMatch[1].trim());
      if (isNotActiveBatter(cleanName)) {
        return { name: cleanName, runs: simpleMatch[2], balls: simpleMatch[3] };
      }
      return null;
    }
    const fallbackName = stripDismissalFromText(raw);
    if (isNotActiveBatter(fallbackName)) {
      return { name: fallbackName, runs: null, balls: null };
    }
    return null;
  }

  const batting = Array.isArray(data?.batting) ? data.batting : [];
  if (inningsNumber >= 1) {
    const dismissed = batting.filter(p => {
      const d = String(p.dismissal || "").trim();
      return d && !/^(?:not out|batting|retired hurt)$/i.test(d) && !/\bnot out\b/i.test(d);
    });
    if (dismissed.length) {
      const last = dismissed[dismissed.length - 1];
      if (isNotActiveBatter(last.name)) {
        return { name: last.name, runs: last.runs, balls: last.balls };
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
    batting
      .filter(p => /\b(?:not out|batting)\b/i.test(String(p.dismissal || "")))
      .slice(0, 2)
      .forEach((p, idx) => {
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

function extractCurrentBowlers(mini = null, data = {}, inningsInfo = null, kind = "Live") {
  const result = [];
  const miniInningsId = Number(mini?.inningsId || 0);
  const activeInningsId = Number(inningsInfo?.inningsNumber || 0);
  const miniSameInnings = !(miniInningsId > 0 && activeInningsId > 0 && miniInningsId !== activeInningsId);
  const bowlingList = Array.isArray(data?.bowling) ? data.bowling : [];

  const findFullBowler = name => {
    const norm = normalizePlayerName(name || "");
    if (!norm) return null;
    return bowlingList.find(b => normalizePlayerName(b?.name || "") === norm) || null;
  };

  if (mini && kind !== "Upcoming" && miniSameInnings) {
    if (mini.bowlerStriker && String(mini.bowlerStriker.name || "").trim()) {
      const full = findFullBowler(mini.bowlerStriker.name);
      result.push({
        name: mini.bowlerStriker.name,
        overs: mini.bowlerStriker.overs ?? full?.overs ?? "—",
        maidens: mini.bowlerStriker.maidens ?? full?.maidens ?? 0,
        runs: mini.bowlerStriker.runs ?? full?.runs ?? "—",
        wickets: mini.bowlerStriker.wickets ?? full?.wickets ?? 0,
        eco: mini.bowlerStriker.economy ?? full?.econ ?? full?.eco ?? "—",
        wides: full?.wides ?? 0,
        noBalls: full?.no_balls ?? 0,
        active: true
      });
    }
    if (mini.bowlerNonStriker && String(mini.bowlerNonStriker.name || "").trim()) {
      const full = findFullBowler(mini.bowlerNonStriker.name);
      result.push({
        name: mini.bowlerNonStriker.name,
        overs: mini.bowlerNonStriker.overs ?? full?.overs ?? "—",
        maidens: mini.bowlerNonStriker.maidens ?? full?.maidens ?? 0,
        runs: mini.bowlerNonStriker.runs ?? full?.runs ?? "—",
        wickets: mini.bowlerNonStriker.wickets ?? full?.wickets ?? 0,
        eco: mini.bowlerNonStriker.economy ?? full?.econ ?? full?.eco ?? "—",
        wides: full?.wides ?? 0,
        noBalls: full?.no_balls ?? 0,
        active: false
      });
    }
  }

  if (!result.length && bowlingList.length) {
    bowlingList.slice(0, 2).forEach((b, idx) => {
      if (b && b.name) {
        result.push({
          name: b.name,
          overs: b.overs ?? "—",
          maidens: b.maidens ?? 0,
          runs: b.runs ?? "—",
          wickets: b.wickets ?? 0,
          eco: b.economy ?? b.econ ?? b.eco ?? "—",
          wides: b.wides ?? 0,
          noBalls: b.no_balls ?? 0,
          active: idx === 0
        });
      }
    });
  }
  return result;
}

function extractChaseMetrics(mini, data, inningsInfo, kind) {
  const inningsNumber = Number(inningsInfo?.inningsNumber || 0);
  const state = String(mini?.matchScoreDetails?.state || "").trim().toLowerCase();
  const statusStr = String(
    mini?.customStatus || mini?.matchScoreDetails?.customStatus || mini?.status || data?.status || ""
  );
  const isEffectivelyCompleted =
    kind === "Completed" || state === "complete" || /\b(won by|match tied|no result|abandoned)\b/i.test(statusStr);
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

  let runsNeeded = null;
  let ballsRemaining = null;
  if (isChaseInnings && !isEffectivelyCompleted) {
    const needMatch = statusStr.match(/need\s+(\d+)\s+runs?\s+(?:in|off)\s+(\d+)\s+balls?/i);
    if (needMatch) {
      runsNeeded = Number(needMatch[1]);
      ballsRemaining = Number(needMatch[2]);
    } else {
      const needRunsOnly = statusStr.match(/need\s+(\d+)\s+runs?/i);
      if (needRunsOnly) runsNeeded = Number(needRunsOnly[1]);
      else if (mini?.remRunsToWin !== undefined && mini?.remRunsToWin !== null && Number(mini.remRunsToWin) > 0) {
        runsNeeded = Number(mini.remRunsToWin);
      } else if (target !== null && inningsInfo?.leftTeam?.runs !== null && inningsInfo?.leftTeam?.runs !== undefined) {
        runsNeeded = Math.max(0, target - Number(inningsInfo.leftTeam.runs));
      }
      const maxBalls = (format === "T20" || format === "T20I") ? 120 : (format === "ODI" ? 300 : null);
      const derivedBalls = oversToBallCount(inningsInfo?.leftTeam?.overs);
      if (maxBalls && derivedBalls >= 0) {
        ballsRemaining = Math.max(0, maxBalls - derivedBalls);
      }
    }
  }

  return { inningsNumber, isEffectivelyCompleted, isChaseInnings, runsNeeded, ballsRemaining, crr, rrr, target };
}

function formatLiveEventHeadline(ballItem, kind, statusText) {
  if (!ballItem) {
    if (kind === "Upcoming") return { big: "UPCOMING", sub: statusText || "Scheduled fixture" };
    if (kind === "Completed") return { big: "FINAL", sub: statusText || "Match completed" };
    return { big: "LIVE", sub: statusText || "Ball-by-ball updates syncing" };
  }
  const raw = String(ballItem.result ?? "").trim().toUpperCase();
  let big = raw || "BALL";
  if (raw === "0") big = "DOT";
  else if (raw === "1") big = "1 RUN";
  else if (raw === "2") big = "2 RUNS";
  else if (raw === "3") big = "3 RUNS";
  else if (raw === "4") big = "FOUR";
  else if (raw === "6") big = "SIX";
  else if (raw === "W" || raw.startsWith("W+")) big = "WICKET";
  else if (raw.startsWith("WD")) big = "WIDE";
  else if (raw.startsWith("NB")) big = "NO BALL";
  const subParts = [];
  if (ballItem.ball) subParts.push(`Over ${ballItem.ball}`);
  if (ballItem.bowler) subParts.push(ballItem.bowler);
  return { big, sub: subParts.join(" · ") };
}

// ===== LOCAL MATCH VOTE POLL =====
function getLocalMatchVote(matchId) {
  const key = String(matchId || "").trim();
  if (!key) return null;
  if (localPollVoteMemory.has(key)) return localPollVoteMemory.get(key);
  const all = readJsonStorage(STORAGE_KEYS.POLL, {});
  const entry = all[key] || null;
  if (entry) localPollVoteMemory.set(key, entry);
  return entry;
}

function saveLocalMatchVote(matchId, teamObj) {
  const key = String(matchId || "").trim();
  if (!key || !teamObj) return;
  const record = { teamKey: teamObj.teamKey, shortName: teamObj.shortName, fullName: teamObj.fullName, votedAt: Date.now() };
  localPollVoteMemory.set(key, record);
  const all = readJsonStorage(STORAGE_KEYS.POLL, {});
  all[key] = record;
  writeJsonStorage(STORAGE_KEYS.POLL, all);
}

// ===== FETCHING LIVE MATCHES & MATCH DETAILS =====
let initialMatchRetryCount = 0;

async function fetchAllMatches({ silent = false } = {}) {
  if (!silent) {
    isLoadingMatches = true;
    matchesLoadError = "";
    renderApp();
  }
  try {
    const json = await enqueueJsonFetch("/live-matches", { priority: "high" });
    const list = Array.isArray(json?.data?.matches)
      ? json.data.matches
      : (Array.isArray(json?.matches) ? json.matches : []);
    allMatches = list;
    initialMatchRetryCount = 0;
    isLoadingMatches = false;
    matchesLoadError = "";

    // Default series selection if unset
    const seriesGroups = getSeriesGroups(allMatches);
    if (!selectedSeriesName && seriesGroups.length) {
      selectedSeriesName = seriesGroups[0].label;
    }

    renderApp();
    queueVisibleCardFetches();
  } catch (err) {
    if (err?.name === "AbortError") return;
    if (!allMatches.length && initialMatchRetryCount < 1) {
      initialMatchRetryCount += 1;
      setTimeout(() => {
        fetchAllMatches({ silent: true });
      }, 1200);
      return;
    }
    isLoadingMatches = false;
    if (!allMatches.length) {
      matchesLoadError = err?.message || "Unable to reach live cricket feed.";
    }
    renderApp();
  }
}

function loadMatchCardScore(matchId) {
  const key = String(matchId);
  if (matchCardScoreCache.has(key) || matchCardScoreLoading.has(key)) return;
  matchCardScoreLoading.add(key);

  enqueueJsonFetch(`/matches/${encodeURIComponent(matchId)}/live`, { priority: "low", background: true })
    .then(json => {
      const rawData = json?.data || json;
      const match = allMatches.find(m => String(m.id) === key);
      const merged = rawData ? mergeAuthoritativeLiveData(key, rawData, match) : null;
      const parsed = merged ? buildInningsScoreData(match, merged) : null;
      matchCardScoreCache.set(key, parsed);
      if (merged && (Array.isArray(merged.batting) || Array.isArray(merged.bowling) || merged.innings?.length)) {
        matchDetailCache.set(key, { fetchedAt: Date.now(), data: merged });
      }
      renderApp();
    })
    .catch(err => {
      if (err?.name !== "AbortError") {
        matchCardScoreCache.set(key, { unavailable: true, teamScores: [null, null], currentInningsTeamIndex: -1 });
      }
    })
    .finally(() => {
      matchCardScoreLoading.delete(key);
    });
}

function queueVisibleCardFetches() {
  const liveMatches = allMatches.filter(m => getMatchKind(m.status, m.title) === "Live");
  liveMatches.slice(0, 8).forEach(m => loadMatchCardScore(m.id));
}

async function fetchMatchCentreData(matchId, { forceFresh = false, commentaryOnly = false, background = false } = {}) {
  const key = String(matchId);
  if (background && livePollInFlight.has(key)) return;

  const token = background ? activeMatchRequestToken : ++activeMatchRequestToken;
  const liveUrl = `/matches/${encodeURIComponent(matchId)}/live`;
  const commUrl = `/matches/${encodeURIComponent(matchId)}/commentary`;
  prioritizeForegroundRequests(commUrl);

  const cachedDetail = matchDetailCache.get(key);
  const cachedComm = matchCommentaryCache.get(key);
  const isFresh =
    !forceFresh &&
    cachedDetail &&
    cachedComm &&
    Date.now() - cachedComm.fetchedAt < DETAIL_CACHE_TTL_MS;

  if (isFresh) {
    if (background && currentView === "matchCentre" && String(currentOpenMatchId) === key) {
      patchMatchCentreLiveDOM();
    } else {
      renderApp();
    }
    return;
  }

  livePollInFlight.add(key);
  try {
    const requests = commentaryOnly && cachedDetail
      ? [Promise.resolve({ status: "skipped" }), enqueueJsonFetch(commUrl, { priority: "high" })]
      : [enqueueJsonFetch(liveUrl, { priority: "high" }), enqueueJsonFetch(commUrl, { priority: "high" })];

    const [liveRes, commRes] = await Promise.allSettled(requests);
    if (!background && token !== activeMatchRequestToken) return;
    if (currentView === "matchCentre" && String(currentOpenMatchId) !== key) return;

    const matchObj = allMatches.find(m => String(m.id) === key) || null;
    const prevMiniBalls = getMiniProgressionRank(matchCommentaryCache.get(key)?.data?.miniscore)?.effectiveBalls ?? -1;
    const prevMiniInn = Number(matchCommentaryCache.get(key)?.data?.miniscore?.inningsId || 0);

    if (liveRes.status === "fulfilled" && liveRes.value && liveRes.value.status !== "skipped") {
      const rawData = liveRes.value?.data || liveRes.value;
      const mergedLive = mergeAuthoritativeLiveData(key, rawData, matchObj);
      if (mergedLive) {
        matchDetailCache.set(key, { fetchedAt: Date.now(), data: mergedLive });
        const scoreObj = buildInningsScoreData(matchObj, mergedLive);
        if (scoreObj) matchCardScoreCache.set(key, scoreObj);
      }
    }

    let shouldTriggerLiveCatchup = false;
    if (commRes.status === "fulfilled" && commRes.value) {
      const cData = commRes.value?.data || commRes.value;
      const merged = mergeMatchCommentaryProgression(
        key,
        cData?.miniscore || null,
        Array.isArray(cData?.commentary) ? cData.commentary : []
      );
      matchCommentaryCache.set(key, {
        fetchedAt: Date.now(),
        data: { ...cData, miniscore: merged.mini, commentary: merged.commentaryItems }
      });
      queueNewCommentaryBalls(key, merged.commentaryItems);

      const newRank = getMiniProgressionRank(merged.mini);
      if (commentaryOnly && newRank && (newRank.inningsId !== prevMiniInn || newRank.effectiveBalls !== prevMiniBalls)) {
        shouldTriggerLiveCatchup = true;
      }
    }

    if (background && currentView === "matchCentre" && String(currentOpenMatchId) === key) {
      patchMatchCentreLiveDOM();
    } else {
      renderApp();
    }

    if (shouldTriggerLiveCatchup && currentView === "matchCentre" && String(currentOpenMatchId) === key) {
      enqueueJsonFetch(liveUrl, { priority: "high" })
        .then(json => {
          const rawData = json?.data || json;
          const mergedLive = mergeAuthoritativeLiveData(key, rawData, matchObj);
          if (mergedLive) {
            matchDetailCache.set(key, { fetchedAt: Date.now(), data: mergedLive });
            if (currentView === "matchCentre" && String(currentOpenMatchId) === key) {
              patchMatchCentreLiveDOM();
            }
          }
        })
        .catch(() => {});
    }
  } catch (err) {
    if (err?.name !== "AbortError" && !background) renderApp();
  } finally {
    livePollInFlight.delete(key);
  }
}

// ===== DERIVED DATA BUILDERS (STRICTLY FROM REAL FEED) =====
function matchesFilterQuery(match, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  const teams = Array.isArray(match.teams) ? match.teams : [];
  const shorts = (Array.isArray(match.team_details) ? match.team_details : []).map(d => d?.short_name || "");
  const hay = [
    match.title,
    match.status,
    match.series,
    match.series_name,
    extractSeriesLabel(match),
    ...teams,
    ...shorts
  ].join(" ").toLowerCase();
  return hay.includes(q);
}

function getSeriesGroups(matches = []) {
  const groups = new Map();
  matches.forEach(match => {
    const label = extractSeriesLabel(match);
    if (!groups.has(label)) {
      groups.set(label, { label, matches: [], liveCount: 0, completedCount: 0, upcomingCount: 0, teams: new Map() });
    }
    const g = groups.get(label);
    g.matches.push(match);
    const kind = getMatchKind(match.status, match.title);
    if (kind === "Live") g.liveCount += 1;
    else if (kind === "Completed") g.completedCount += 1;
    else g.upcomingCount += 1;

    const mTeams = Array.isArray(match.teams) ? match.teams : [];
    const mDetails = Array.isArray(match.team_details) ? match.team_details : [];
    for (let i = 0; i < 2; i++) {
      const name = mTeams[i] || mDetails[i]?.name;
      if (name) {
        const id = resolveTeamIdentity(name, mDetails[i] || {});
        if (!g.teams.has(id.key)) g.teams.set(id.key, { ...id, detail: mDetails[i] || {} });
      }
    }
  });

  return [...groups.values()].sort((a, b) => {
    if (b.liveCount !== a.liveCount) return b.liveCount - a.liveCount;
    return b.matches.length - a.matches.length;
  });
}

function getObservedTeamsDirectory() {
  const map = new Map();

  // Add teams from live matches first
  allMatches.forEach(match => {
    const mTeams = Array.isArray(match.teams) ? match.teams : [];
    const mDetails = Array.isArray(match.team_details) ? match.team_details : [];
    const series = extractSeriesLabel(match);
    const kind = getMatchKind(match.status, match.title);
    const completed = kind === "Completed" ? parseCompletedTitle(match) : null;

    for (let i = 0; i < 2; i++) {
      const rawName = mTeams[i] || mDetails[i]?.name;
      if (!rawName) continue;
      const id = resolveTeamIdentity(rawName, mDetails[i] || {});
      if (!map.has(id.key)) {
        map.set(id.key, {
          ...id,
          detail: mDetails[i] || {},
          series,
          matches: [],
          wins: 0,
          losses: 0,
          form: [],
          players: new Map()
        });
      }
      const rec = map.get(id.key);
      rec.matches.push(match);
      if (kind === "Completed" && completed?.resultText) {
        const resLow = completed.resultText.toLowerCase();
        const won = resLow.includes(id.displayName.toLowerCase()) ||
          (id.shortName.length >= 2 && new RegExp(`\\b${id.shortName.toLowerCase()}\\b`).test(resLow));
        if (resLow.includes("won")) {
          if (won) {
            rec.wins += 1;
            rec.form.push("w");
          } else {
            rec.losses += 1;
            rec.form.push("l");
          }
        }
      }
    }
  });

  // Enrich with players observed in cached details
  matchDetailCache.forEach((cached, matchId) => {
    const data = cached?.data;
    const match = allMatches.find(m => String(m.id) === String(matchId));
    if (!data || !match) return;
    const teams = Array.isArray(data.teams) && data.teams.length >= 2 ? data.teams : (match.teams || []);
    const batting = Array.isArray(data.batting) ? data.batting : [];
    const inningsTeam = data.current_score?.team || teams[0] || "";
    const batId = resolveTeamIdentity(inningsTeam, {});
    const rec = map.get(batId.key);
    if (rec) {
      batting.forEach(p => {
        if (p?.name) rec.players.set(normalizePlayerName(p.name), { name: p.name, role: "Batter" });
      });
    }
  });

  // Also include verified registry international teams for browsing
  TEAM_IDENTITY_REGISTRY.forEach(entry => {
    const id = resolveTeamIdentity(entry.canonicalName, { short_name: entry.shortCode });
    if (!map.has(id.key)) {
      map.set(id.key, {
        ...id,
        detail: { name: entry.canonicalName, short_name: entry.shortCode },
        series: entry.category === "international" ? "International Cricket" : "Domestic & Franchise",
        matches: [],
        wins: 0,
        losses: 0,
        form: [],
        players: new Map()
      });
    }
  });

  return [...map.values()];
}

function getObservedPlayersDirectory() {
  const players = new Map();

  const ensurePlayer = (name, teamName, teamDetail, roleHint) => {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const key = normalizePlayerName(clean);
    if (!players.has(key)) {
      const teamId = resolveTeamIdentity(teamName || "", teamDetail || {});
      players.set(key, {
        key,
        name: clean,
        initials: getInitials(clean),
        teamName: teamId.displayName || teamName || "Live Feed",
        teamShort: teamId.shortName || "",
        role: roleHint || "Player",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        wickets: 0,
        oversCount: 0,
        runsConceded: 0,
        highestScore: 0,
        matchIds: new Set(),
        recentScores: []
      });
    }
    return players.get(key);
  };

  matchDetailCache.forEach((cached, matchId) => {
    const data = cached?.data;
    if (!data) return;
    const match = allMatches.find(m => String(m.id) === String(matchId)) || {};
    const batTeamName = data.current_score?.team || data.teams?.[0] || match.teams?.[0] || "Team";
    const bowlTeamName = data.teams?.find(t => normalizeTeamToken(t) !== normalizeTeamToken(batTeamName)) || match.teams?.[1] || "Opponent";

    (Array.isArray(data.batting) ? data.batting : []).forEach(b => {
      const rec = ensurePlayer(b.name, batTeamName, {}, "Batter");
      if (!rec) return;
      rec.matchIds.add(matchId);
      const r = Number(b.runs || 0);
      rec.runs += r;
      rec.balls += Number(b.balls || 0);
      rec.fours += Number(b.fours || 0);
      rec.sixes += Number(b.sixes || 0);
      if (r > rec.highestScore) rec.highestScore = r;
      rec.recentScores.push(String(b.runs ?? 0));
    });

    (Array.isArray(data.bowling) ? data.bowling : []).forEach(bw => {
      const rec = ensurePlayer(bw.name, bowlTeamName, {}, "Bowler");
      if (!rec) return;
      rec.matchIds.add(matchId);
      if (rec.role === "Batter") rec.role = "All-rounder";
      rec.wickets += Number(bw.wickets || 0);
      rec.runsConceded += Number(bw.runs || 0);
    });
  });

  matchCommentaryCache.forEach((cached, matchId) => {
    const mini = cached?.data?.miniscore;
    if (!mini) return;
    const batTeamName = mini.batTeamScoreObj?.teamName || mini.batTeam?.teamShortName || "Batting Team";
    [mini.batsmanStriker, mini.batsmanNonStriker].forEach(bat => {
      if (bat?.name) {
        const rec = ensurePlayer(bat.name, batTeamName, {}, "Batter");
        if (rec) {
          rec.matchIds.add(matchId);
          if (rec.runs === 0 && bat.runs) {
            rec.runs = Number(bat.runs || 0);
            rec.balls = Number(bat.balls || 0);
            rec.fours = Number(bat.fours || 0);
            rec.sixes = Number(bat.sixes || 0);
            rec.highestScore = Math.max(rec.highestScore, rec.runs);
          }
        }
      }
    });
    [mini.bowlerStriker, mini.bowlerNonStriker].forEach(bw => {
      if (bw?.name) {
        const rec = ensurePlayer(bw.name, "Bowling Team", {}, "Bowler");
        if (rec) {
          rec.matchIds.add(matchId);
          if (rec.wickets === 0 && bw.wickets) {
            rec.wickets = Number(bw.wickets || 0);
          }
        }
      }
    });
  });

  return [...players.values()].sort((a, b) => (b.runs + b.wickets * 20) - (a.runs + a.wickets * 20));
}

function getDerivedSeriesStandings(seriesMatches = []) {
  const table = new Map();
  seriesMatches.forEach(match => {
    const kind = getMatchKind(match.status, match.title);
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const details = Array.isArray(match.team_details) ? match.team_details : [];
    const parsed = kind === "Completed" ? parseCompletedTitle(match) : null;

    for (let i = 0; i < 2; i++) {
      const name = teams[i] || details[i]?.name;
      if (!name) continue;
      const id = resolveTeamIdentity(name, details[i] || {});
      if (!table.has(id.key)) {
        table.set(id.key, { ...id, detail: details[i] || {}, played: 0, won: 0, lost: 0, pts: 0 });
      }
      if (kind === "Completed" && parsed?.resultText) {
        const row = table.get(id.key);
        const resLow = parsed.resultText.toLowerCase();
        if (resLow.includes("won")) {
          row.played += 1;
          const isWinner = resLow.includes(id.displayName.toLowerCase()) ||
            (id.shortName.length >= 2 && new RegExp(`\\b${id.shortName.toLowerCase()}\\b`).test(resLow));
          if (isWinner) {
            row.won += 1;
            row.pts += 2;
          } else {
            row.lost += 1;
          }
        }
      }
    }
  });

  return [...table.values()].sort((a, b) => b.pts - a.pts || b.won - a.won || a.lost - b.lost);
}

function isMatchFollowed(match, favs) {
  const series = extractSeriesLabel(match);
  if (favs.series.includes(series)) return true;
  const mTeams = Array.isArray(match.teams) ? match.teams : [];
  const mDetails = Array.isArray(match.team_details) ? match.team_details : [];
  for (let i = 0; i < 2; i++) {
    const name = mTeams[i] || mDetails[i]?.name;
    if (!name) continue;
    const id = resolveTeamIdentity(name, mDetails[i] || {});
    if (favs.teams.includes(id.key)) return true;
  }
  return false;
}

// ===== SHARED UI COMPONENT RENDERERS (EXACT CREASEPULSE HTML/CSS) =====
function renderTopBar({ isBrand = false, title = "", showSearch = true, showNotif = true, showProfile = true, backAction = false } = {}) {
  const profile = getProfileState();
  const alertsRead = readJsonStorage(STORAGE_KEYS.ALERTS_READ, { readAt: 0 });
  const hasUnread = !alertsRead.readAt && allMatches.some(m => getMatchKind(m.status, m.title) === "Live");

  if (backAction) {
    return `
      <div class="tb">
        <button class="ib" data-action="back" aria-label="Back">${ICONS.back}</button>
        <b>${escapeHTML(title)}</b>
        ${showSearch ? `<button class="ib ${topSearchOpen ? "is-active" : ""}" data-action="toggle-top-search" aria-label="Search">${ICONS.search}</button>` : ""}
      </div>`;
  }

  return `
    <div class="top ${title === "Matches" ? "matches-top" : ""}">
      ${isBrand
        ? `<span class="logo" data-nav="home">Crease<b>Pulse</b></span>`
        : `<span class="ttl">${escapeHTML(title)}</span>`}
      <span style="display:flex;align-items:center">
        ${showSearch ? `<button class="ib ${topSearchOpen ? "is-active" : ""}" data-action="toggle-top-search" aria-label="Search">${ICONS.search}</button>` : ""}
        ${showNotif ? `<button class="ib" data-action="open-notifications" aria-label="Notifications">${ICONS.bell}${hasUnread ? '<i class="dot"></i>' : ""}</button>` : ""}
        ${showProfile ? `<button class="ib" data-action="open-profile" aria-label="Profile"><span class="av">${escapeHTML(profile.initials)}</span></button>` : ""}
      </span>
    </div>
    ${topSearchOpen ? `
      <div class="cp-top-search">
        <div class="srch">
          ${ICONS.search}
          <input id="cpTopSearchInput" type="search" value="${escapeHTML(topSearchQuery)}" placeholder="Search teams, series or matches" autocomplete="off">
          ${topSearchQuery ? `<button class="h-link" data-action="clear-top-search" type="button">Clear</button>` : ""}
        </div>
      </div>` : ""}`;
}

function renderBottomNav(activeRoot) {
  const items = [
    { id: "home", label: "Home", icon: ICONS.navHome },
    { id: "matches", label: "Matches", icon: ICONS.navMatches },
    { id: "series", label: "Series", icon: ICONS.navSeries },
    { id: "news", label: "News", icon: ICONS.navNews },
    { id: "more", label: "More", icon: ICONS.navMore }
  ];
  return `
    <nav class="nav" aria-label="Main navigation">
      ${items.map(it => `
        <button type="button" class="${activeRoot === it.id ? "on" : ""}" data-nav="${it.id}">
          ${it.icon}
          <span>${it.label}</span>
        </button>`).join("")}
    </nav>`;
}

function getCardTeamsAndScores(match) {
  const key = String(match.id);
  const kind = getMatchKind(match.status, match.title);
  const teams = Array.isArray(match.teams) ? match.teams : [];
  const details = Array.isArray(match.team_details) ? match.team_details : [];
  const t0Name = teams[0] || details[0]?.name || "Team 1";
  const t1Name = teams[1] || details[1]?.name || "Team 2";
  const id0 = resolveTeamIdentity(t0Name, details[0] || {});
  const id1 = resolveTeamIdentity(t1Name, details[1] || {});

  let score0 = null;
  let score1 = null;
  let statusText = "";
  let statusColor = "#5B6B82";
  let rightNote = "";

  if (kind === "Live") {
    const liveData = matchCardScoreCache.get(key);
    score0 = liveData?.teamScores?.[0] || null;
    score1 = liveData?.teamScores?.[1] || null;
    statusText = liveData?.statusText || match.status || "Match in progress";
    statusColor = "#D93442";
    if (liveData?.runRate) rightNote = `CRR ${liveData.runRate}`;
  } else if (kind === "Completed") {
    const parsed = parseCompletedTitle(match);
    const s0Tok = normalizeTeamToken(details[0]?.short_name || id0.shortName);
    const s1Tok = normalizeTeamToken(details[1]?.short_name || id1.shortName);
    score0 = (parsed.scoreByShort && s0Tok ? parsed.scoreByShort[s0Tok] : null);
    score1 = (parsed.scoreByShort && s1Tok ? parsed.scoreByShort[s1Tok] : null);
    statusText = parsed.resultText || "Match completed";
    statusColor = "#159B72";
    rightNote = match.date || "Final";
  } else {
    const timing = formatUpcomingTiming(match);
    statusText = match.status || "Upcoming";
    statusColor = "#5B6B82";
    rightNote = timing.date && timing.date !== "Upcoming" ? timing.date : "";
  }

  return { kind, id0, id1, details, score0, score1, statusText, statusColor, rightNote };
}

function renderStandardMatchCard(match, { showTopMeta = true, showRightStatus = true } = {}) {
  const { kind, id0, id1, details, score0, score1, statusText, statusColor, rightNote } = getCardTeamsAndScores(match);
  const meta = parseMatchHeaderMeta(match);
  const timing = formatUpcomingTiming(match);

  if (kind === "Upcoming") {
    const hasRealDate = Boolean(timing.date && timing.date !== "Upcoming");
    const timingMarkup = timing.parts.length
      ? timing.parts.map(p => `<span class="fixture-time-item"><span class="fixture-time-val">${escapeHTML(p.value)}</span>${timing.dateShiftLabel && !timing.hasExplicitDate ? `<span class="fixture-time-zone">${escapeHTML(timing.dateShiftLabel)}</span>` : ""}</span>`).join("")
      : `<span class="fixture-time-item"><span class="fixture-time-val">${escapeHTML(timing.time || "TBA")}</span></span>`;

    return `
      <div class="card is-clickable" data-open-match="${Number(match.id)}">
        ${showTopMeta ? `
          <div class="mt">
            <span class="o">${escapeHTML(meta)}</span>
            ${hasRealDate ? `<span class="mt-date o">${escapeHTML(timing.date)}</span>` : ""}
          </div>` : ""}
        <div class="row row-upcoming">
          ${renderTeamBadgeMarkup(id0.displayName, details[0] || {}, { size: "sm" })}
          <span class="t">${escapeHTML(id0.displayName)}</span>
        </div>
        <div class="row row-upcoming">
          ${renderTeamBadgeMarkup(id1.displayName, details[1] || {}, { size: "sm", blue: true })}
          <span class="t">${escapeHTML(id1.displayName)}</span>
        </div>
        <div class="fixture-times" aria-label="Match start time">${timingMarkup}</div>
        <div class="st" style="color:${statusColor}">
          <span class="st-main">${escapeHTML(statusText)}</span>
          ${showRightStatus && !showTopMeta && rightNote ? `<span class="o">${escapeHTML(rightNote)}</span>` : ""}
        </div>
      </div>`;
  }

  const renderScoreCol = scoreObj => {
    if (scoreObj) {
      return `<span class="n">${escapeHTML(scoreObj.score)}${scoreObj.overs ? ` <span class="o">(${escapeHTML(scoreObj.overs)})</span>` : ""}</span>`;
    }
    return `<span class="o">${kind === "Live" ? "Yet to bat" : ""}</span>`;
  };

  return `
    <div class="card is-clickable" data-open-match="${Number(match.id)}">
      ${showTopMeta ? `
        <div class="mt">
          <span class="o">${escapeHTML(meta)}</span>
          ${kind === "Live" ? '<span class="live">LIVE</span>' : `<span class="mt-date o">${escapeHTML(kind === "Completed" ? "Final" : "Upcoming")}</span>`}
        </div>` : ""}
      <div class="row">
        ${renderTeamBadgeMarkup(id0.displayName, details[0] || {}, { size: "sm" })}
        <span class="t">${escapeHTML(id0.displayName)}</span>
        ${renderScoreCol(score0)}
      </div>
      <div class="row">
        ${renderTeamBadgeMarkup(id1.displayName, details[1] || {}, { size: "sm", blue: true })}
        <span class="t">${escapeHTML(id1.displayName)}</span>
        ${renderScoreCol(score1)}
      </div>
      <div class="st" style="color:${statusColor}">
        <span class="st-main">${escapeHTML(statusText)}</span>
        ${showRightStatus && rightNote ? `<span class="o">${escapeHTML(rightNote)}</span>` : ""}
      </div>
    </div>`;
}

function renderLiveCarouselCard(match) {
  const { id0, id1, details, score0, score1, statusText } = getCardTeamsAndScores(match);
  const meta = parseMatchHeaderMeta(match);
  const liveData = matchCardScoreCache.get(String(match.id));
  const subInfo = [
    liveData?.runRate ? `CRR ${liveData.runRate}` : "",
    extractSeriesLabel(match)
  ].filter(Boolean).join(" · ");

  return `
    <div class="lc" data-open-match="${Number(match.id)}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span class="o" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(meta)}</span>
        <span class="live">LIVE</span>
      </div>
      <div class="row" style="margin-top:8px">
        ${renderTeamBadgeMarkup(id0.displayName, details[0] || {}, { size: "sm" })}
        <span class="t">${escapeHTML(id0.displayName)}</span>
        ${score0 ? `<span class="n">${escapeHTML(score0.score)}${score0.overs ? ` <span class="o">(${escapeHTML(score0.overs)})</span>` : ""}</span>` : '<span class="o">Yet to bat</span>'}
      </div>
      <div class="row">
        ${renderTeamBadgeMarkup(id1.displayName, details[1] || {}, { size: "sm", blue: true })}
        <span class="t">${escapeHTML(id1.displayName)}</span>
        ${score1 ? `<span class="n">${escapeHTML(score1.score)}${score1.overs ? ` <span class="o">(${escapeHTML(score1.overs)})</span>` : ""}</span>` : '<span class="o">Yet to bat</span>'}
      </div>
      <div class="lc-foot">${escapeHTML(statusText)}</div>
      ${subInfo ? `<div class="o" style="margin-top:4px">${escapeHTML(subInfo)}</div>` : ""}
    </div>`;
}

function buildMatchDigestStories(matches = []) {
  const pool = [...matches].sort((a, b) => {
    const order = { Live: 0, Completed: 1, Upcoming: 2 };
    return (order[getMatchKind(a.status, a.title)] ?? 3) - (order[getMatchKind(b.status, b.title)] ?? 3);
  });

  return pool.slice(0, 8).map(match => {
    const kind = getMatchKind(match.status, match.title);
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const t0 = teams[0] || "Team 1";
    const t1 = teams[1] || "Team 2";
    const parsed = kind === "Completed" ? parseCompletedTitle(match) : null;
    const headline = kind === "Completed"
      ? `${t0} vs ${t1}: ${parsed?.resultText || "Match completed"}`
      : kind === "Live"
        ? `${t0} vs ${t1} live — ${match.status || "In progress"}`
        : `${t0} vs ${t1} preview — ${extractSeriesLabel(match)}`;
    const tag = kind === "Live" ? "Live update" : kind === "Completed" ? "Match result" : "Fixture preview";
    const badge = getTeamShortName(t0, match.team_details?.[0]);
    return { matchId: match.id, kind, headline, tag, badge, series: extractSeriesLabel(match) };
  });
}

// ===== HOME VIEWS =====
function renderHomeScreen() {
  const filtered = allMatches.filter(m => matchesFilterQuery(m, topSearchQuery));
  const liveList = filtered.filter(m => getMatchKind(m.status, m.title) === "Live");
  const upcomingList = filtered.filter(m => getMatchKind(m.status, m.title) === "Upcoming");
  const completedList = filtered.filter(m => getMatchKind(m.status, m.title) === "Completed");
  const favs = getFavouritesState();
  const forYouList = filtered.filter(m => isMatchFollowed(m, favs));
  const effectiveForYou = forYouList.length ? forYouList : filtered.slice(0, 6);

  let bodyHtml = "";

  if (isLoadingMatches && !allMatches.length) {
    bodyHtml = `
      <div style="padding-top:16px">
        <div class="cp-skeleton"></div>
        <div class="cp-skeleton"></div>
        <div class="cp-skeleton"></div>
      </div>`;
  } else if (matchesLoadError && !allMatches.length) {
    bodyHtml = `
      <div class="card" style="margin-top:16px">
        <div class="cp-empty-card">
          <b>Unable to load matches</b>
          <div>${escapeHTML(matchesLoadError)}</div>
          <button class="btn" style="margin-top:12px" data-action="retry-matches">Retry</button>
        </div>
      </div>`;
  } else if (homeTab === "live") {
    const stories = buildMatchDigestStories(filtered).slice(0, 3);
    const todayItems = [...upcomingList.slice(0, 2), ...completedList.slice(0, 2)];

    bodyHtml = `
      <div class="h"><span>Live now</span><button class="h-link" data-jump-matches="live">All matches</button></div>
      ${liveList.length
        ? `<div class="hs">${liveList.slice(0, 6).map(renderLiveCarouselCard).join("")}</div>`
        : `<div class="card"><div class="cp-empty-card"><b>No live matches right now</b>Check Upcoming or Finished fixtures.</div></div>`}

      <div class="h"><span>Today's matches</span><button class="h-link" data-jump-matches="upcoming">See all</button></div>
      ${todayItems.length
        ? todayItems.map(m => `
            <div class="th muted">${escapeHTML(extractSeriesLabel(m))}${getMatchKind(m.status, m.title) === "Completed" ? " · Finished" : ""}</div>
            ${renderStandardMatchCard(m, { showTopMeta: false, showRightStatus: false })}
          `).join("")
        : `<div class="card"><div class="cp-empty-card">No additional fixtures found.</div></div>`}

      <div class="h"><span>Top stories</span><button class="h-link" data-nav="news">See all</button></div>
      ${stories.map(st => `
        <div class="card is-clickable" data-open-match="${Number(st.matchId)}">
          <div class="nw">
            <div class="nt">${escapeHTML(st.badge)}</div>
            <div>
              <b>${escapeHTML(st.headline)}</b>
              <div class="o" style="margin-top:4px">${escapeHTML(st.tag)} · ${escapeHTML(st.series)}</div>
            </div>
          </div>
        </div>`).join("")}
    `;
  } else if (homeTab === "forYou") {
    const stories = buildMatchDigestStories(effectiveForYou).slice(0, 3);
    bodyHtml = `
      <div class="h">
        <span>${forYouList.length ? "Recommended for you" : "Featured for you"}</span>
        <button class="h-link" data-nav="moreFavourites">${forYouList.length ? "Edit follows" : "Follow teams"}</button>
      </div>
      ${effectiveForYou.slice(0, 4).map(m => `
        <div class="th muted">${escapeHTML(extractSeriesLabel(m))}</div>
        ${renderStandardMatchCard(m, { showTopMeta: false, showRightStatus: false })}
      `).join("")}
      <div class="h"><span>Top stories</span><button class="h-link" data-nav="news">See all</button></div>
      ${stories.map(st => `
        <div class="card is-clickable" data-open-match="${Number(st.matchId)}">
          <div class="nw">
            <div class="nt">${escapeHTML(st.badge)}</div>
            <div>
              <b>${escapeHTML(st.headline)}</b>
              <div class="o" style="margin-top:4px">${escapeHTML(st.tag)} · ${escapeHTML(st.series)}</div>
            </div>
          </div>
        </div>`).join("")}
    `;
  } else if (homeTab === "upcoming") {
    const groups = getSeriesGroups(upcomingList);
    bodyHtml = groups.length
      ? groups.map(g => `
          <div class="th muted">${escapeHTML(g.matches[0]?.date || "Upcoming")} · ${escapeHTML(g.label)}</div>
          ${g.matches.slice(0, 3).map(m => renderStandardMatchCard(m, { showTopMeta: false, showRightStatus: false })).join("")}
        `).join("")
      : `<div class="card" style="margin-top:16px"><div class="cp-empty-card"><b>No upcoming matches</b>Check Live or Finished tabs.</div></div>`;
  } else {
    const groups = getSeriesGroups(completedList);
    bodyHtml = groups.length
      ? groups.map(g => `
          <div class="th muted">${escapeHTML(g.label)}</div>
          ${g.matches.slice(0, 4).map(m => renderStandardMatchCard(m, { showTopMeta: false, showRightStatus: false })).join("")}
        `).join("")
      : `<div class="card" style="margin-top:16px"><div class="cp-empty-card"><b>No finished matches</b>Check Live or Upcoming tabs.</div></div>`;
  }

  return `
    ${renderTopBar({ isBrand: true })}
    <div class="tabs wide-gap">
      <button type="button" class="tab ${homeTab === "live" ? "on" : ""}" data-home-tab="live">Live</button>
      <button type="button" class="tab ${homeTab === "forYou" ? "on" : ""}" data-home-tab="forYou">For You</button>
      <button type="button" class="tab ${homeTab === "upcoming" ? "on" : ""}" data-home-tab="upcoming">Upcoming</button>
      <button type="button" class="tab ${homeTab === "finished" ? "on" : ""}" data-home-tab="finished">Finished</button>
    </div>
    <div class="cp-main-scroll">${bodyHtml}</div>
    ${renderBottomNav("home")}
  `;
}

// ===== MATCHES VIEW =====
function renderMatchesScreen() {
  const filtered = allMatches.filter(m => matchesFilterQuery(m, topSearchQuery));
  const favs = getFavouritesState();

  let list = [];
  if (matchesTab === "live") list = filtered.filter(m => getMatchKind(m.status, m.title) === "Live");
  else if (matchesTab === "upcoming") list = filtered.filter(m => getMatchKind(m.status, m.title) === "Upcoming");
  else if (matchesTab === "finished") list = filtered.filter(m => getMatchKind(m.status, m.title) === "Completed");
  else {
    const followed = filtered.filter(m => isMatchFollowed(m, favs));
    list = followed.length ? followed : filtered;
  }

  const groups = getSeriesGroups(list);

  let bodyHtml = "";
  if (isLoadingMatches && !allMatches.length) {
    bodyHtml = `<div style="padding-top:16px"><div class="cp-skeleton"></div><div class="cp-skeleton"></div></div>`;
  } else if (!groups.length) {
    bodyHtml = `
      <div class="card" style="margin-top:16px">
        <div class="cp-empty-card">
          <b>No matches in ${escapeHTML(matchesTab === "forYou" ? "For You" : matchesTab)}</b>
          ${topSearchQuery ? "Try clearing your search filter." : "Check another match category above."}
        </div>
      </div>`;
  } else {
    bodyHtml = groups.map(g => {
      const collapsed = collapsedSeriesGroups.has(`${matchesTab}:${g.label}`);
      return `
        <div class="th">
          <button type="button" class="th-toggle ${collapsed ? "is-collapsed" : ""}" data-toggle-series="${escapeHTML(`${matchesTab}:${g.label}`)}">
            <span>${escapeHTML(g.label)}</span>
            ${ICONS.chevronUpMuted}
          </button>
        </div>
        ${collapsed ? "" : g.matches.map(m => renderStandardMatchCard(m, { showTopMeta: true, showRightStatus: true })).join("")}
      `;
    }).join("");
  }

  return `
    ${renderTopBar({ title: "Matches" })}
    <div class="tabs wide-gap">
      <button type="button" class="tab ${matchesTab === "live" ? "on" : ""}" data-matches-tab="live">Live</button>
      <button type="button" class="tab ${matchesTab === "forYou" ? "on" : ""}" data-matches-tab="forYou">For You</button>
      <button type="button" class="tab ${matchesTab === "upcoming" ? "on" : ""}" data-matches-tab="upcoming">Upcoming</button>
      <button type="button" class="tab ${matchesTab === "finished" ? "on" : ""}" data-matches-tab="finished">Finished</button>
    </div>
    <div class="cp-main-scroll">${bodyHtml}</div>
    ${renderBottomNav("matches")}
  `;
}

// ===== SERIES HUB (OVERVIEW, MATCHES, POINTS, TEAMS, STATS, VENUES, NEWS) =====
function renderSeriesScreen() {
  const groups = getSeriesGroups(allMatches);
  if (!groups.length) {
    return `
      ${renderTopBar({ title: "Series" })}
      <div class="cp-main-scroll">
        <div class="card" style="margin-top:16px">
          <div class="cp-empty-card"><b>No series loaded yet</b>Pull or refresh when matches are available.</div>
        </div>
      </div>
      ${renderBottomNav("series")}`;
  }

  const activeGroup = groups.find(g => g.label === selectedSeriesName) || groups[0];
  selectedSeriesName = activeGroup.label;
  const sMatches = activeGroup.matches;
  const teamCount = activeGroup.teams.size;

  const headerCarousel = seriesTab === "overview" ? `
    <div class="car">
      ${groups.slice(0, 8).map((g, idx) => {
        const isOn = g.label === activeGroup.label;
        return `
          <button type="button" class="sc ${idx % 2 === 1 ? "b" : ""} ${isOn ? "on" : ""}" data-select-series="${escapeHTML(g.label)}">
            ${escapeHTML(g.label)}
            ${isOn ? `<i>${ICONS.checkWhite}</i>` : ""}
          </button>`;
      }).join("")}
    </div>` : "";

  let tabBody = "";

  if (seriesTab === "overview") {
    const featured = sMatches.slice(0, 4);
    const derivedPlayers = getObservedPlayersDirectory().filter(p =>
      sMatches.some(m => p.matchIds.has(String(m.id)))
    );
    tabBody = `
      <div class="h"><span>Featured matches</span><button class="h-link" data-series-tab="matches">All matches</button></div>
      <div class="card">
        ${featured.map(m => {
          const { kind, id0, id1, details, statusText } = getCardTeamsAndScores(m);
          return `
            <div class="fm is-clickable" data-open-match="${Number(m.id)}">
              <span class="t">${renderTeamBadgeMarkup(id0.displayName, details[0] || {}, { size: "sm" })}${escapeHTML(id0.shortName)}</span>
              <span class="r">${escapeHTML(statusText)}<span>${escapeHTML(kind)} · ${escapeHTML(parseMatchHeaderMeta(m))}</span></span>
              <span class="t" style="justify-content:flex-end">${escapeHTML(id1.shortName)}${renderTeamBadgeMarkup(id1.displayName, details[1] || {}, { size: "sm", blue: true })}</span>
            </div>`;
        }).join("")}
      </div>

      <div class="h"><span>Series stats</span><button class="h-link" data-series-tab="stats">See all</button></div>
      <div class="seg">
        <button type="button" class="sg ${seriesStatsMode === "batting" ? "on" : ""}" data-series-stats-mode="batting">Batting</button>
        <button type="button" class="sg ${seriesStatsMode === "bowling" ? "on" : ""}" data-series-stats-mode="bowling">Bowling</button>
      </div>
      <div class="card">
        ${derivedPlayers.length ? `
          <table>
            <tr><th>${seriesStatsMode === "batting" ? "Most runs" : "Most wickets"}</th><th>Mat</th><th>${seriesStatsMode === "batting" ? "Runs" : "Wkts"}</th><th>${seriesStatsMode === "batting" ? "4s/6s" : "Runs"}</th></tr>
            ${derivedPlayers
              .slice()
              .sort((a, b) => seriesStatsMode === "batting" ? b.runs - a.runs : b.wickets - a.wickets)
              .slice(0, 4)
              .map(p => `
                <tr class="is-clickable" data-open-player="${escapeHTML(p.key)}">
                  <td><b>${escapeHTML(p.name)}</b> <span class="o">${escapeHTML(p.teamShort)}</span></td>
                  <td>${p.matchIds.size}</td>
                  <td><b>${seriesStatsMode === "batting" ? p.runs : p.wickets}</b></td>
                  <td>${seriesStatsMode === "batting" ? `${p.fours}/${p.sixes}` : p.runsConceded}</td>
                </tr>`).join("")}
          </table>`
          : `<div class="cp-empty-card">Open any match in this series to load live batting and bowling leaders.</div>`}
      </div>

      <div class="h"><span>Series info</span></div>
      <div class="card">
        <div class="kv"><span>Series</span><span>${escapeHTML(activeGroup.label)}</span></div>
        <div class="kv"><span>Matches</span><span>${sMatches.length} in current feed (${activeGroup.liveCount} live)</span></div>
        <div class="kv"><span>Teams</span><span>${teamCount}</span></div>
        <div class="kv"><span>Status</span><span>${activeGroup.liveCount ? "In progress" : (activeGroup.upcomingCount ? "Scheduled" : "Completed")}</span></div>
      </div>`;
  } else if (seriesTab === "matches") {
    const filtered = sMatches.filter(m => {
      if (seriesMatchesFilter === "all") return true;
      const k = getMatchKind(m.status, m.title);
      if (seriesMatchesFilter === "live") return k === "Live";
      if (seriesMatchesFilter === "upcoming") return k === "Upcoming";
      return k === "Completed";
    });
    tabBody = `
      <div class="seg" style="padding-top:12px">
        <button type="button" class="sg ${seriesMatchesFilter === "all" ? "on" : ""}" data-series-match-filter="all">All</button>
        <button type="button" class="sg ${seriesMatchesFilter === "live" ? "on" : ""}" data-series-match-filter="live">Live</button>
        <button type="button" class="sg ${seriesMatchesFilter === "upcoming" ? "on" : ""}" data-series-match-filter="upcoming">Upcoming</button>
        <button type="button" class="sg ${seriesMatchesFilter === "finished" ? "on" : ""}" data-series-match-filter="finished">Finished</button>
      </div>
      ${filtered.length
        ? filtered.map(m => renderStandardMatchCard(m, { showTopMeta: true, showRightStatus: true })).join("")
        : `<div class="card"><div class="cp-empty-card">No matches in this filter.</div></div>`}`;
  } else if (seriesTab === "points") {
    const standings = getDerivedSeriesStandings(sMatches);
    tabBody = `
      <div class="h"><span>Points table</span></div>
      <div class="card">
        ${standings.length ? `
          <table>
            <tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th></tr>
            ${standings.map((row, idx) => `
              <tr class="${idx < 4 ? "q" : ""} is-clickable" data-open-team="${escapeHTML(row.key)}">
                <td>${idx + 1} &nbsp; <b>${escapeHTML(row.displayName)}</b></td>
                <td>${row.played}</td>
                <td>${row.won}</td>
                <td>${row.lost}</td>
                <td><b>${row.pts}</b></td>
              </tr>`).join("")}
          </table>
          <div class="kv"><span class="o" style="flex:1;color:var(--cp-muted)">Derived from completed fixtures in this feed · Official NRR requires standings API</span></div>`
          : `<div class="cp-empty-card">Standings unavailable for this series.</div>`}
      </div>`;
  } else if (seriesTab === "teams") {
    const teamList = [...activeGroup.teams.values()];
    tabBody = `
      <div class="h"><span>Teams</span><span class="o">${teamList.length} teams</span></div>
      <div class="grid">
        ${teamList.map((t, idx) => `
          <button type="button" class="tc" data-open-team="${escapeHTML(t.key)}">
            ${renderTeamBadgeMarkup(t.displayName, t.detail || {}, { size: "l", blue: idx % 2 === 1 })}
            <span>${escapeHTML(t.displayName)}</span>
            <span class="o">${escapeHTML(t.shortName)}</span>
          </button>`).join("")}
      </div>`;
  } else if (seriesTab === "stats") {
    const derivedPlayers = getObservedPlayersDirectory().filter(p =>
      sMatches.some(m => p.matchIds.has(String(m.id)))
    );
    tabBody = `
      <div class="seg" style="padding-top:12px">
        <button type="button" class="sg ${seriesStatsMode === "batting" ? "on" : ""}" data-series-stats-mode="batting">Batting</button>
        <button type="button" class="sg ${seriesStatsMode === "bowling" ? "on" : ""}" data-series-stats-mode="bowling">Bowling</button>
      </div>
      ${derivedPlayers.length ? `
        <div class="card">
          <table>
            <tr><th>${seriesStatsMode === "batting" ? "Most runs" : "Most wickets"}</th><th>Mat</th><th>${seriesStatsMode === "batting" ? "Runs" : "Wkts"}</th></tr>
            ${derivedPlayers
              .slice()
              .sort((a, b) => seriesStatsMode === "batting" ? b.runs - a.runs : b.wickets - a.wickets)
              .slice(0, 10)
              .map((p, idx) => `
                <tr class="is-clickable" data-open-player="${escapeHTML(p.key)}">
                  <td>${idx + 1} &nbsp; <b>${escapeHTML(p.name)}</b> <span class="o">${escapeHTML(p.teamShort)}</span></td>
                  <td>${p.matchIds.size}</td>
                  <td><b>${seriesStatsMode === "batting" ? p.runs : p.wickets}</b></td>
                </tr>`).join("")}
          </table>
        </div>`
        : `<div class="card"><div class="cp-empty-card"><b>No series stats loaded yet</b>Open a live match in this series to populate player stats from the scorecard feed.</div></div>`}`;
  } else if (seriesTab === "venues") {
    const venues = new Set();
    sMatches.forEach(m => {
      const detail = matchDetailCache.get(String(m.id))?.data;
      if (detail?.venue) venues.add(String(detail.venue).trim());
    });
    const venueList = [...venues];
    tabBody = `
      <div class="h"><span>Venues</span><span class="o">${venueList.length} venues</span></div>
      ${venueList.length
        ? venueList.map(v => `
            <div class="card vc">
              <b>${escapeHTML(v)}</b>
              <div class="o">${escapeHTML(activeGroup.label)}</div>
            </div>`).join("")
        : `<div class="card"><div class="cp-empty-card"><b>Venue breakdown unavailable</b>The current upstream match feed does not publish venue averages or stadium records for ${escapeHTML(activeGroup.label)}.</div></div>`}`;
  } else {
    const stories = buildMatchDigestStories(sMatches);
    tabBody = `
      <div class="h"><span>Series updates</span></div>
      ${stories.map(st => `
        <div class="card is-clickable" data-open-match="${Number(st.matchId)}">
          <div class="nw">
            <div class="nt">${escapeHTML(st.badge)}</div>
            <div>
              <b>${escapeHTML(st.headline)}</b>
              <div class="o" style="margin-top:4px">${escapeHTML(st.tag)} · ${escapeHTML(st.series)}</div>
            </div>
          </div>
        </div>`).join("")}`;
  }

  return `
    <div class="hd">
      ${headerCarousel}
      <button type="button" class="ttl-btn" data-action="open-series-picker">
        <span>${escapeHTML(activeGroup.label)}</span>
        ${ICONS.chevronDownBlue}
      </button>
      <div class="o" style="padding:2px 0 8px">${sMatches.length} matches · ${teamCount} teams${activeGroup.liveCount ? ` · ${activeGroup.liveCount} live` : ""}</div>
    </div>
    <div class="tabs">
      <button type="button" class="tab ${seriesTab === "overview" ? "on" : ""}" data-series-tab="overview">Overview</button>
      <button type="button" class="tab ${seriesTab === "matches" ? "on" : ""}" data-series-tab="matches">Matches</button>
      <button type="button" class="tab ${seriesTab === "points" ? "on" : ""}" data-series-tab="points">Points Table</button>
      <button type="button" class="tab ${seriesTab === "teams" ? "on" : ""}" data-series-tab="teams">Teams</button>
      <button type="button" class="tab ${seriesTab === "stats" ? "on" : ""}" data-series-tab="stats">Stats</button>
      <button type="button" class="tab ${seriesTab === "venues" ? "on" : ""}" data-series-tab="venues">Venues</button>
      <button type="button" class="tab ${seriesTab === "news" ? "on" : ""}" data-series-tab="news">News</button>
    </div>
    <div class="cp-main-scroll">${tabBody}</div>
    ${renderBottomNav("series")}
  `;
}

// ===== NEWS VIEW =====
function renderNewsScreen() {
  const filtered = allMatches.filter(m => matchesFilterQuery(m, topSearchQuery));
  const stories = buildMatchDigestStories(filtered).filter(st => {
    if (newsChip === "all") return true;
    if (newsChip === "live") return st.kind === "Live";
    if (newsChip === "results") return st.kind === "Completed";
    return st.kind === "Upcoming";
  });

  return `
    ${renderTopBar({ title: "News" })}
    <div class="chips top-chips">
      <button type="button" class="chip sm ${newsChip === "all" ? "on" : ""}" data-news-chip="all">All</button>
      <button type="button" class="chip sm ${newsChip === "live" ? "on" : ""}" data-news-chip="live">Live updates</button>
      <button type="button" class="chip sm ${newsChip === "results" ? "on" : ""}" data-news-chip="results">Results</button>
      <button type="button" class="chip sm ${newsChip === "previews" ? "on" : ""}" data-news-chip="previews">Previews</button>
    </div>
    <div class="cp-main-scroll">
      <div class="h"><span>Match digests</span><span class="o">Live feed</span></div>
      ${stories.length
        ? stories.map(st => `
            <div class="card is-clickable" data-open-match="${Number(st.matchId)}">
              <div class="nw">
                <div class="nt">${escapeHTML(st.badge)}</div>
                <div>
                  <b>${escapeHTML(st.headline)}</b>
                  <div class="o" style="margin-top:4px">${escapeHTML(st.tag)} · ${escapeHTML(st.series)}</div>
                </div>
              </div>
            </div>`).join("")
        : `<div class="card"><div class="cp-empty-card">No match digests available in this filter.</div></div>`}
      <div class="o" style="padding:8px 20px">Editorial articles and video highlights are unavailable from the current scores API; showing real-time match digests from active fixtures.</div>
    </div>
    ${renderBottomNav("news")}
  `;
}

// ===== MATCH CENTRE (INFO, LIVE, COMMENTARY, SCORECARD, HISTORY, POINTS TABLE) =====
function formatUdrsSummary(udrs, t0Id, t1Id, teamDetails) {
  if (!udrs || typeof udrs !== "object") return "";
  const id0 = Number(teamDetails?.[0]?.id || 0);
  const id1 = Number(teamDetails?.[1]?.id || 0);
  const u1Id = Number(udrs.team1Id || 0);
  const u2Id = Number(udrs.team2Id || 0);
  const labelFor = (uId, fallbackIdx) => {
    if (uId && id0 && uId === id0) return t0Id.shortName;
    if (uId && id1 && uId === id1) return t1Id.shortName;
    return fallbackIdx === 1 ? t0Id.shortName : t1Id.shortName;
  };
  const parts = [];
  if (udrs.team1Remaining !== undefined && udrs.team1Remaining !== null) {
    parts.push(`${labelFor(u1Id, 1)} ${udrs.team1Remaining} left`);
  }
  if (udrs.team2Remaining !== undefined && udrs.team2Remaining !== null) {
    parts.push(`${labelFor(u2Id, 2)} ${udrs.team2Remaining} left`);
  }
  return parts.join(" · ");
}

function renderMatchCentreTabContent(key) {
  const match = allMatches.find(m => String(m.id) === key) || { id: key, title: "Match Centre" };
  const store = matchAuthoritativeStore.get(key);
  const detail = store?.data || matchDetailCache.get(key)?.data || {};
  const commEntry = matchCommentaryCache.get(key);
  const comm = commEntry?.data || {};
  const mini = comm?.miniscore || null;

  const teams = Array.isArray(detail.teams) && detail.teams.length >= 2
    ? detail.teams
    : (Array.isArray(match.teams) ? match.teams : []);
  const teamDetails = Array.isArray(detail.team_details) && detail.team_details.length >= 2
    ? detail.team_details
    : (Array.isArray(match.team_details) ? match.team_details : []);
  const t0Id = resolveTeamIdentity(teams[0] || teamDetails[0]?.name || "Team 1", teamDetails[0] || {});
  const t1Id = resolveTeamIdentity(teams[1] || teamDetails[1]?.name || "Team 2", teamDetails[1] || {});

  const kind = getMatchKind(mini?.customStatus || mini?.status || detail.status || match.status, detail.title || match.title);
  currentOpenMatchKind = kind;
  const headerTitle = teams.length >= 2 ? `${t0Id.displayName} v ${t1Id.displayName}` : (detail.title || match.title || "Match Centre");
  const headerSub = `${parseMatchHeaderMeta(match)} · ${extractSeriesLabel(match)}`;
  const rawInningsInfo = resolveInningsDisplay(match, detail, mini, kind);
  const activeBallsForInnings = getActiveInningsBalls(comm.commentary || [], mini, rawInningsInfo.inningsNumber, key);
  const inningsInfo = reconcilePendingDeliveriesDisplay(rawInningsInfo, activeBallsForInnings, kind);
  const favs = getFavouritesState();
  const isNotifOn = favs.matches.includes(key);
  const matchFormat = String(mini?.matchScoreDetails?.matchFormat || detail?.matchFormat || "").trim();
  const matchState = String(mini?.matchScoreDetails?.state || "").trim();
  const udrsSummary = formatUdrsSummary(mini?.matchUdrs, t0Id, t1Id, teamDetails);
  const localSchedule = formatUpcomingTiming(match);

  let tabContent = "";

  if (currentMatchCentreTab === "live") {
    const activeBatters = extractActiveBatters(mini, detail, kind);
    const activeBowlers = extractCurrentBowlers(mini, detail, inningsInfo, kind);
    const chase = extractChaseMetrics(mini, detail, inningsInfo, kind);
    const activeBalls = activeBallsForInnings;
    const latestBall = activeBalls.length ? activeBalls[activeBalls.length - 1] : null;
    const statusBannerText = String(mini?.customStatus || mini?.status || detail.status || match.status || "").trim();
    const evDisplay = formatLiveEventHeadline(latestBall, kind, statusBannerText);

    const leftSuffix = [
      inningsInfo.leftTeam.isDeclared ? "d" : "",
      inningsInfo.leftTeam.isFollowOn ? "f/o" : ""
    ].filter(Boolean).join(" ");
    const rightSuffix = [
      inningsInfo.rightTeam.isDeclared ? "d" : "",
      inningsInfo.rightTeam.isFollowOn ? "f/o" : ""
    ].filter(Boolean).join(" ");

    const leftScore = inningsInfo.leftTeam.runs !== null && inningsInfo.leftTeam.runs !== undefined
      ? `${inningsInfo.leftTeam.runs}-${inningsInfo.leftTeam.wickets ?? 0}${leftSuffix ? leftSuffix : ""}`
      : (kind === "Upcoming" ? localSchedule.time : "—");
    const leftOv = inningsInfo.leftTeam.overs !== null && inningsInfo.leftTeam.overs !== undefined
      ? `(${inningsInfo.leftTeam.overs})`
      : "";

    const rightHasScore = inningsInfo.rightTeam.runs !== null && inningsInfo.rightTeam.runs !== undefined;
    const rightScore = rightHasScore
      ? `${inningsInfo.rightTeam.runs}-${inningsInfo.rightTeam.wickets ?? 0}${rightSuffix ? rightSuffix : ""}`
      : (kind === "Upcoming" ? "Scheduled" : "Yet to bat");
    const rightOv = rightHasScore && inningsInfo.rightTeam.overs !== null && inningsInfo.rightTeam.overs !== undefined
      ? `(${inningsInfo.rightTeam.overs})`
      : "";

    // Over ribbon (commentary overs with recentOvsStats fallback)
    const scoreOvBalls = oversToBallCount(inningsInfo.leftTeam.overs);
    const groupedOvers = groupBallsIntoOvers(activeBalls, scoreOvBalls);
    const curGroup = groupedOvers.currentOverGroup || (
      groupedOvers.currentOverNumber > 0
        ? {
            displayOverNumber: groupedOvers.currentOverNumber,
            deliveries: [],
            legalBallCount: 0,
            totalRuns: 0,
            isCurrent: true,
            isComplete: false
          }
        : null
    );
    const curGroupIndex = groupedOvers.allOversGroups.findIndex(
      group => group.displayOverNumber === groupedOvers.currentOverNumber
    );
    const prevGroup = curGroupIndex >= 0
      ? (groupedOvers.allOversGroups[curGroupIndex - 1] || null)
      : (groupedOvers.allOversGroups[groupedOvers.allOversGroups.length - 1] || null);
    const recentSegments = (!curGroup && !prevGroup) ? parseRecentOvsStats(mini?.recentOvsStats) : [];

    const renderBallToken = rawVal => {
      const res = String(rawVal ?? "").trim().toUpperCase();
      let cls = "d";
      let txt = res || "·";
      if (res === "0") txt = "·";
      else if (res === "4") cls = "d f";
      else if (res === "6") cls = "d s";
      else if (res === "W" || res.startsWith("W+")) cls = "d w";
      else if (res.startsWith("WD") || res.startsWith("NB")) cls = "d e";
      else if (/^[123]$/.test(res)) cls = "d r";
      return `<span class="${cls}">${escapeHTML(txt)}</span>`;
    };

    const emptySlotsCount = curGroup ? Math.max(0, 6 - curGroup.legalBallCount) : 0;

    // Partnership & Last Wicket (batter name + runs + balls only)
    const pRuns = mini?.partnerShip?.runs;
    const pBalls = mini?.partnerShip?.balls;
    const pshipText = pRuns !== undefined && pRuns !== null
      ? `${pRuns}${pBalls !== undefined && pBalls !== null ? ` (${pBalls})` : ""}`
      : "—";
    const lw = parseLastWicketInfo(mini, detail, inningsInfo.inningsNumber, activeBatters);
    const lwText = lw
      ? `${lw.name}${lw.runs !== null ? ` ${lw.runs}(${lw.balls ?? 0})` : ""}`
      : "—";

    // Latest performance (Last 5/10 overs)
    const latestPerf = Array.isArray(mini?.latestPerformance) ? mini.latestPerformance : [];

    // Yet to Bat
    const yetToBat = Array.isArray(mini?.yetToBat) ? mini.yetToBat
      : Array.isArray(detail?.yetToBat) ? detail.yetToBat : [];

    // Sync timestamp
    const updatedClock = formatLocalUpdateClock(mini?.responseLastUpdated || commEntry?.fetchedAt);

    // Interactive Poll
    const savedVote = getLocalMatchVote(key);
    const voteLeftPct = savedVote ? (savedVote.teamKey === t0Id.key ? 100 : 0) : 50;
    const voteRightPct = savedVote ? (savedVote.teamKey === t1Id.key ? 100 : 0) : 50;

    tabContent = `
      <div class="hero-mc">
        <div class="ev">
          <span>${escapeHTML(evDisplay.big)}</span>
          ${evDisplay.sub ? `<span class="ev-sub">${escapeHTML(evDisplay.sub)}</span>` : ""}
          ${kind === "Live" ? '<span class="live">LIVE</span>' : ""}
        </div>
        <div class="sc">
          <span class="sc-bat">
            ${escapeHTML(inningsInfo.leftTeam.fullName)}
            <span class="n" style="font-size:18px"> ${escapeHTML(leftScore)}</span>
            ${leftOv ? `<span class="o">${escapeHTML(leftOv)}</span>` : ""}
          </span>
          <span class="sc-opp">
            ${escapeHTML(inningsInfo.rightTeam.fullName)}
            ${rightHasScore ? `<b class="n"> ${escapeHTML(rightScore)}</b> ${escapeHTML(rightOv)}` : (kind === "Upcoming" ? ` · ${escapeHTML(localSchedule.date !== "Upcoming" ? localSchedule.date : "Upcoming")}` : " · Yet to bat")}
          </span>
        </div>
      </div>

      ${(curGroup || prevGroup) ? `
        <div class="card">
          <div class="ov">
            ${prevGroup ? `<span style="font-weight:600;white-space:nowrap">Over ${prevGroup.displayOverNumber}</span><span class="d r">${prevGroup.totalRuns}</span><span class="sep"></span>` : ""}
            ${curGroup ? `
              <span style="font-weight:600;white-space:nowrap">Over ${curGroup.displayOverNumber}</span>
              ${curGroup.deliveries.map(d => renderBallToken(d?.result)).join("")}
              ${Array.from({ length: emptySlotsCount }, () => '<span class="d"></span>').join("")}
              <span style="font-weight:700;white-space:nowrap">= ${curGroup.totalRuns}</span>
            ` : ""}
          </div>
        </div>` : recentSegments.length ? `
        <div class="card">
          <div class="ov">
            <span style="font-weight:600;white-space:nowrap">Recent</span>
            ${recentSegments.map((seg, sIdx) => `
              ${sIdx > 0 ? '<span class="sep"></span>' : ""}
              ${seg.map(renderBallToken).join("")}
            `).join("")}
          </div>
        </div>` : ""}

      <div class="card">
        ${kind === "Upcoming" ? `
          <div class="g">
            <span>Start time <b>${escapeHTML(localSchedule.combined)}</b></span>
            ${matchFormat ? `<span>Format <b>${escapeHTML(matchFormat)}</b></span>` : ""}
          </div>
          <div class="g">
            <span>Status <b>${escapeHTML(statusBannerText || "Upcoming")}</b></span>
            ${detail.venue ? `<span>Venue <b>${escapeHTML(detail.venue)}</b></span>` : ""}
          </div>
        ` : `
          ${chase.isChaseInnings && !chase.isEffectivelyCompleted ? `
            <div class="g">
              <span>Runs needed <b>${chase.runsNeeded ?? "—"}</b></span>
              <span>Balls rem <b>${chase.ballsRemaining ?? "—"}</b></span>
            </div>` : ""}
          <div class="g">
            <span>CRR <b>${chase.crr ?? "—"}</b></span>
            ${chase.rrr ? `<span>RRR <b>${chase.rrr}</b></span>` : ""}
            ${chase.target ? `<span>Target <b>${chase.target}</b></span>` : `<span>Status <b>${escapeHTML(matchState || kind)}</b></span>`}
          </div>
          ${(latestPerf.length || udrsSummary) ? `
            <div class="perf-row">
              ${latestPerf.map(p => `<span>${escapeHTML(p.label)}: <b>${escapeHTML(p.runs ?? 0)}/${escapeHTML(p.wkts ?? 0)}</b></span>`).join("")}
              ${udrsSummary ? `<span>DRS: <b>${escapeHTML(udrsSummary)}</b></span>` : ""}
            </div>` : ""}
          ${(matchFormat || updatedClock) ? `
            <div class="live-sync-note">
              <span>${escapeHTML([matchFormat, matchState].filter(Boolean).join(" · ") || kind)}</span>
              ${updatedClock ? `<span>Synced ${escapeHTML(updatedClock)}</span>` : ""}
            </div>` : ""}
        `}
      </div>

      ${activeBatters.length ? `
        <div class="card">
          <table>
            <tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>
            ${activeBatters.map(b => `
              <tr>
                <td><b>${escapeHTML(b.name)}</b>${b.isStriker ? " *" : ""}</td>
                <td><b>${escapeHTML(b.runs)}</b></td>
                <td>${escapeHTML(b.balls)}</td>
                <td>${escapeHTML(b.fours)}</td>
                <td>${escapeHTML(b.sixes)}</td>
                <td>${escapeHTML(b.sr)}</td>
              </tr>`).join("")}
          </table>
          <div class="ft">
            <span>P'ship <b>${escapeHTML(pshipText)}</b></span>
            <span>L' Wkt <b>${escapeHTML(lwText)}</b></span>
          </div>
        </div>` : ""}

      ${activeBowlers.length ? `
        <div class="card">
          <table>
            <tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Eco</th></tr>
            ${activeBowlers.map(bw => `
              <tr>
                <td><b>${escapeHTML(bw.name)}</b>${bw.active ? " *" : ""}</td>
                <td>${escapeHTML(bw.overs)}</td>
                <td>${escapeHTML(bw.maidens ?? 0)}</td>
                <td>${escapeHTML(bw.runs)}</td>
                <td><b>${escapeHTML(bw.wickets)}</b></td>
                <td>${escapeHTML(bw.eco)}</td>
              </tr>`).join("")}
          </table>
        </div>` : ""}

      ${kind === "Live" ? `
        <div class="card">
          <div class="ch">Yet to bat</div>
          <div style="padding:8px 12px 12px;line-height:1.6;font-weight:600">
            ${yetToBat.length
              ? escapeHTML(yetToBat.map(p => typeof p === "string" ? p : (p.name || p.batName || "")).filter(Boolean).join(", "))
              : `<span class="o" style="font-size:12px">Remaining batting order is not provided by the current live feed.</span>`}
          </div>
        </div>` : ""}

      <div class="card">
        <div class="ch">Who will win?</div>
        <div class="o" style="padding:2px 12px 10px">${savedVote ? `You picked ${escapeHTML(savedVote.shortName)} · saved on this device` : "Tap a team to cast your prediction"}</div>
        <button type="button" class="pl ${savedVote?.teamKey === t0Id.key ? "is-voted" : ""}" data-vote-team="0">
          <i style="width:${savedVote ? voteLeftPct : 0}%"></i>
          ${renderTeamBadgeMarkup(t0Id.displayName, teamDetails[0] || {}, { size: "mc" })}
          <span style="flex:1">${escapeHTML(t0Id.displayName)}</span>
          <span class="n">${savedVote ? `${voteLeftPct}%` : "Vote"}</span>
        </button>
        <button type="button" class="pl ${savedVote?.teamKey === t1Id.key ? "is-voted" : ""}" data-vote-team="1">
          <i style="width:${savedVote ? voteRightPct : 0}%"></i>
          ${renderTeamBadgeMarkup(t1Id.displayName, teamDetails[1] || {}, { size: "mc", blue: true })}
          <span style="flex:1">${escapeHTML(t1Id.displayName)}</span>
          <span class="n">${savedVote ? `${voteRightPct}%` : "Vote"}</span>
        </button>
        <div style="height:4px"></div>
      </div>`;
  } else if (currentMatchCentreTab === "scorecard") {
    const allInn = inningsInfo.allInnings;
    const pillTeams = allInn.length >= 2
      ? allInn.map((inn, i) => ({
          label: `${inn.short}${inn.runs !== null && inn.runs !== undefined ? ` ${inn.runs}-${inn.wickets ?? 0}${inn.overs !== null && inn.overs !== undefined ? ` (${inn.overs})` : ""}` : ""}`,
          idx: i
        }))
      : [
          { label: t0Id.displayName, idx: 0 },
          { label: t1Id.displayName, idx: 1 }
        ];
    if (currentScorecardInningsIdx < 0 || currentScorecardInningsIdx >= pillTeams.length) {
      currentScorecardInningsIdx = allInn.length ? Math.min(allInn.length - 1, pillTeams.length - 1) : 0;
    }

    const selectedInn = allInn[currentScorecardInningsIdx] || null;
    const latestInnId = allInn.length ? allInn[allInn.length - 1].inningsId : 1;
    const targetInnId = selectedInn?.inningsId || latestInnId;
    const isCurrentDetailedInnings = !selectedInn || selectedInn.inningsId === latestInnId;

    const storedBatters = store?.battingByInnings?.get(targetInnId);
    const storedBowlers = store?.bowlingByInnings?.get(targetInnId);
    const batters = storedBatters?.length ? storedBatters : (isCurrentDetailedInnings && Array.isArray(detail.batting) ? detail.batting : []);
    const bowlers = storedBowlers?.length ? storedBowlers : (isCurrentDetailedInnings && Array.isArray(detail.bowling) ? detail.bowling : []);

    // Derive Fall of Wickets from sanitized commentary wickets in that innings
    const fowItems = [];
    const innBalls = getActiveInningsBalls(comm.commentary || [], mini, targetInnId, key);
    let wktCounter = 0;
    innBalls.forEach(b => {
      const r = String(b.result || "").toUpperCase();
      if (b.is_wicket || r === "W" || r.startsWith("W+")) {
        wktCounter += 1;
        fowItems.push(`<b>${wktCounter}</b> (${escapeHTML(b.ball || "—")})`);
      }
    });
    if (!fowItems.length && selectedInn && Number(selectedInn.wickets || 0) > 0 && isCurrentDetailedInnings) {
      const lwFallback = parseLastWicketInfo(mini, detail, targetInnId, []);
      if (lwFallback?.name) {
        fowItems.push(`<b>Last Wkt:</b> ${escapeHTML(lwFallback.name)}${lwFallback.runs !== null ? ` ${lwFallback.runs}(${lwFallback.balls ?? 0})` : ""}`);
      }
    }

    const totalWides = bowlers.reduce((sum, bw) => sum + Number(bw.wides || 0), 0);
    const totalNoBalls = bowlers.reduce((sum, bw) => sum + Number(bw.no_balls || 0), 0);

    const headTitle = selectedInn?.fullName || pillTeams[currentScorecardInningsIdx]?.label || "Innings";
    const headSuffix = [
      selectedInn?.isDeclared ? "d" : "",
      selectedInn?.isFollowOn ? "f/o" : ""
    ].filter(Boolean).join(" ");
    const headScore = selectedInn && selectedInn.runs !== undefined && selectedInn.runs !== null
      ? `${selectedInn.runs}-${selectedInn.wickets ?? 0}${headSuffix ? headSuffix : ""}`
      : "—";
    const headOvers = selectedInn && selectedInn.overs !== undefined && selectedInn.overs !== null
      ? `(${selectedInn.overs} ov)`
      : "";

    tabContent = `
      <div class="pills pills-scroll">
        ${pillTeams.map((pt, i) => `
          <button type="button" class="pill ${currentScorecardInningsIdx === i ? "on" : ""}" data-sc-innings="${i}">${escapeHTML(pt.label)}</button>`).join("")}
      </div>
      <div class="card">
        <div class="sm innings-head">
          <span style="font-weight:700">${escapeHTML(headTitle)}</span>
          <b>${escapeHTML(headScore)} <span style="font-weight:400;color:var(--cp-hero-dim)">${escapeHTML(headOvers)}</span></b>
        </div>
        ${batters.length ? `
          <table>
            <tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>
            ${batters.map(b => `
              <tr>
                <td><b>${escapeHTML(b.name || "Batter")}</b><span class="o">${escapeHTML(b.dismissal || "not out")}</span></td>
                <td><b>${escapeHTML(b.runs ?? 0)}</b></td>
                <td>${escapeHTML(b.balls ?? 0)}</td>
                <td>${escapeHTML(b.fours ?? 0)}</td>
                <td>${escapeHTML(b.sixes ?? 0)}</td>
                <td>${escapeHTML(b.sr ?? "—")}</td>
              </tr>`).join("")}
          </table>
          ${(totalWides > 0 || totalNoBalls > 0) ? `
            <div class="sm">
              <span>Bowling extras</span>
              <span><b>${totalWides + totalNoBalls}</b> <span class="o">(wd ${totalWides}, nb ${totalNoBalls})</span></span>
            </div>` : ""}
          <div class="sm"><span><b>Total</b></span><b>${escapeHTML(headScore)} <span style="font-weight:400;color:var(--cp-muted)">${escapeHTML(headOvers)}</span></b></div>`
          : `<div class="cp-empty-card">${selectedInn ? "Full batter-by-batter scorecard for earlier innings is not provided by this live endpoint." : "Batting scorecard will appear once play starts."}</div>`}
      </div>
      ${fowItems.length ? `
        <div class="card">
          <div class="ch bordered">Fall of wickets</div>
          <div style="padding:12px;line-height:1.7;font-variant-numeric:tabular-nums">${fowItems.join(" · ")}</div>
        </div>` : ""}
      ${bowlers.length ? `
        <div class="card">
          <table>
            <tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Eco</th></tr>
            ${bowlers.map(bw => {
              const extrasNote = [
                Number(bw.wides || 0) > 0 ? `wd ${bw.wides}` : "",
                Number(bw.no_balls || 0) > 0 ? `nb ${bw.no_balls}` : ""
              ].filter(Boolean).join(", ");
              return `
                <tr>
                  <td><b>${escapeHTML(bw.name || "Bowler")}</b>${extrasNote ? `<span class="o">${escapeHTML(extrasNote)}</span>` : ""}</td>
                  <td>${escapeHTML(bw.overs ?? "—")}</td>
                  <td>${escapeHTML(bw.maidens ?? 0)}</td>
                  <td>${escapeHTML(bw.runs ?? "—")}</td>
                  <td><b>${escapeHTML(bw.wickets ?? 0)}</b></td>
                  <td>${escapeHTML(bw.economy ?? bw.econ ?? bw.eco ?? "—")}</td>
                </tr>`;
            }).join("")}
          </table>
        </div>` : ""}`;
  } else if (currentMatchCentreTab === "commentary") {
    const allCommItems = Array.isArray(comm.commentary) ? comm.commentary : [];
    const revealState = commentaryRevealState.get(String(key));
    const balls = revealState
      ? revealState.visibleBalls
      : allCommItems.filter(item => item && item.type === "ball");
    const infoItems = allCommItems.filter(item => item && item.type === "info" && String(item.text || "").trim());

    const filteredBalls = balls.filter(item => {
      if (commentaryFilter === "info") return false;
      const res = String(item.result || "").trim().toUpperCase();
      if (commentaryFilter === "wickets") return item.is_wicket || res === "W" || res.startsWith("W+");
      if (commentaryFilter === "boundaries") return res === "4" || res === "6";
      return true;
    });

    // Group balls by over (newest first)
    const oversMap = new Map();
    filteredBalls.forEach(item => {
      const coord = parseBallCoordinate(item.ball);
      const ovKey = coord.valid ? `${item.innings_id || 1}:${coord.overIdx}` : `other:${item.ball || ""}`;
      if (!oversMap.has(ovKey)) {
        oversMap.set(ovKey, {
          overNum: coord.valid ? coord.overIdx + 1 : null,
          inningsId: item.innings_id || 1,
          balls: [],
          totalRuns: 0
        });
      }
      const g = oversMap.get(ovKey);
      g.balls.push(item);
      g.totalRuns += parseDeliveryRuns(item);
    });

    const overGroups = [...oversMap.values()];
    const visibleGroups = overGroups.slice(0, commentaryVisibleOversLimit);
    const hasMore = overGroups.length > commentaryVisibleOversLimit;

    const headScore = inningsInfo.leftTeam.runs !== null && inningsInfo.leftTeam.runs !== undefined
      ? `${inningsInfo.leftTeam.runs}-${inningsInfo.leftTeam.wickets ?? 0}`
      : "—";
    const headOv = inningsInfo.leftTeam.overs !== null && inningsInfo.leftTeam.overs !== undefined
      ? `(${inningsInfo.leftTeam.overs})`
      : "";
    const latestPerfText = Array.isArray(mini?.latestPerformance) && mini.latestPerformance.length
      ? mini.latestPerformance.map(p => `${p.label}: ${p.runs ?? 0}/${p.wkts ?? 0}`).join(" · ")
      : "";

    tabContent = `
      <div class="pills pills-scroll">
        <button type="button" class="pill ${commentaryFilter === "all" ? "on" : ""}" data-comm-filter="all">All</button>
        <button type="button" class="pill ${commentaryFilter === "wickets" ? "on" : ""}" data-comm-filter="wickets">Wickets</button>
        <button type="button" class="pill ${commentaryFilter === "boundaries" ? "on" : ""}" data-comm-filter="boundaries">Boundaries</button>
        <button type="button" class="pill ${commentaryFilter === "overs" ? "on" : ""}" data-comm-filter="overs">Overs</button>
        ${infoItems.length ? `<button type="button" class="pill ${commentaryFilter === "info" ? "on" : ""}" data-comm-filter="info">Updates</button>` : ""}
      </div>
      <div class="os">
        <div style="display:flex;justify-content:space-between">
          <span style="font-weight:700">${escapeHTML(inningsInfo.leftTeam.fullName)} <b>${escapeHTML(headScore)}</b> <span class="o">${escapeHTML(headOv)}</span></span>
          <span class="o">${mini?.currentRunRate ? `CRR ${mini.currentRunRate}` : escapeHTML(kind)}</span>
        </div>
        <div style="margin-top:6px;font-weight:600">${escapeHTML(mini?.customStatus || mini?.status || detail.status || match.status || "Live commentary")}</div>
        ${latestPerfText ? `<div class="o" style="margin-top:4px">${escapeHTML(latestPerfText)}</div>` : ""}
      </div>
      ${(commentaryFilter === "all" || commentaryFilter === "info") && infoItems.length ? `
        <div class="card">
          ${infoItems.slice(0, commentaryFilter === "info" ? 25 : 4).map(inf => `
            <div class="rw rw-info">
              <span class="rw-info-tag">Update</span>
              <span>${escapeHTML(inf.text)}</span>
            </div>`).join("")}
        </div>` : ""}
      ${commentaryFilter !== "info" ? `
        ${visibleGroups.length ? visibleGroups.map((g, idx) => `
          ${idx > 0 || commentaryFilter === "overs" ? `
            <div class="os">
              <div style="display:flex;justify-content:space-between">
                <span style="font-weight:700">${g.overNum ? `Over ${g.overNum}` : "Recent"}</span>
                <b>${g.totalRuns} ${g.totalRuns === 1 ? "run" : "runs"}</b>
              </div>
            </div>` : ""}
          ${commentaryFilter !== "overs" ? `
            <div class="card">
              ${g.balls.map(b => {
                const res = String(b.result || "").trim().toUpperCase();
                const rcCls = res === "4" ? "rc f" : res === "6" ? "rc s" : (b.is_wicket || res === "W" || res.startsWith("W+")) ? "rc w" : res === "0" ? "rc d" : "rc";
                const rcText = res === "0" ? "·" : (res || "·");
                const titleText = `${b.bowler ? `${b.bowler} · ` : ""}${res === "4" ? "FOUR" : res === "6" ? "SIX" : (b.is_wicket || res === "W") ? "WICKET" : res === "0" ? "no run" : `${res}`}`;
                return `
                  <div class="rw">
                    <span class="bn">${escapeHTML(b.ball || "—")}</span>
                    <span class="${rcCls}">${escapeHTML(rcText)}</span>
                    <span class="rx"><b>${escapeHTML(titleText)}</b><span>${escapeHTML(b.text || "")}</span></span>
                  </div>`;
              }).join("")}
            </div>` : ""}
        `).join("")
          : `<div class="card"><div class="cp-empty-card">No ball-by-ball commentary entries available in this filter.</div></div>`}
        ${hasMore ? `<div class="pills" style="justify-content:center"><button type="button" class="pill" data-action="load-more-overs">Load earlier overs</button></div>` : ""}
      ` : ""}`;
  } else if (currentMatchCentreTab === "info") {
    const selectedTeamName = currentInfoTeamIdx === 0 ? t0Id.displayName : t1Id.displayName;
    const battingSet = new Map();
    const bowlingSet = new Map();

    const addObserved = (map, name) => {
      const clean = String(name || "").trim();
      const norm = normalizePlayerName(clean);
      if (clean && norm && !map.has(norm)) map.set(norm, clean);
    };

    (Array.isArray(detail.batting) ? detail.batting : []).forEach(b => addObserved(battingSet, b?.name));
    if (mini?.batsmanStriker?.name) addObserved(battingSet, mini.batsmanStriker.name);
    if (mini?.batsmanNonStriker?.name) addObserved(battingSet, mini.batsmanNonStriker.name);

    (Array.isArray(detail.bowling) ? detail.bowling : []).forEach(bw => addObserved(bowlingSet, bw?.name));
    if (mini?.bowlerStriker?.name) addObserved(bowlingSet, mini.bowlerStriker.name);
    if (mini?.bowlerNonStriker?.name) addObserved(bowlingSet, mini.bowlerNonStriker.name);

    const activeCommBalls = activeBallsForInnings;
    activeCommBalls.forEach(b => {
      if (b?.batsman) addObserved(battingSet, b.batsman);
      if (b?.bowler) addObserved(bowlingSet, b.bowler);
    });

    const inningsBatTeam = mini?.batTeamScoreObj?.teamName || detail.current_score?.team || inningsInfo.leftTeam.fullName || teams[0] || "";
    const isBattingSelected = normalizeTeamToken(inningsBatTeam) === normalizeTeamToken(selectedTeamName) ||
      normalizeTeamToken(inningsInfo.leftTeam.short) === normalizeTeamToken(currentInfoTeamIdx === 0 ? t0Id.shortName : t1Id.shortName);
    const observedPlayers = [...(isBattingSelected ? battingSet.values() : bowlingSet.values())];

    tabContent = `
      <div class="card" style="margin-top:12px">
        <div class="ch bordered">Match details</div>
        <div class="kv f"><span>Match</span><span>${escapeHTML(detail.title || match.title || headerTitle)}</span></div>
        <div class="kv"><span>Series</span><span>${escapeHTML(extractSeriesLabel(match))}</span></div>
        ${matchFormat ? `<div class="kv"><span>Format</span><span>${escapeHTML(matchFormat)}</span></div>` : ""}
        <div class="kv"><span>Local time</span><span>${escapeHTML(localSchedule.combined)}</span></div>
        ${matchState ? `<div class="kv"><span>State</span><span>${escapeHTML(matchState)}</span></div>` : ""}
        <div class="kv"><span>Status</span><span>${escapeHTML(mini?.customStatus || mini?.status || detail.status || match.status || kind)}</span></div>
        ${udrsSummary ? `<div class="kv"><span>DRS reviews</span><span>${escapeHTML(udrsSummary)}</span></div>` : ""}
        <div class="kv"><span>Venue</span><span>${escapeHTML(detail.venue || "Not provided by live feed")}</span></div>
      </div>
      <div class="pills" style="padding-bottom:4px">
        <button type="button" class="pill ${currentInfoTeamIdx === 0 ? "on" : ""}" data-info-team="0">${escapeHTML(t0Id.displayName)}</button>
        <button type="button" class="pill ${currentInfoTeamIdx === 1 ? "on" : ""}" data-info-team="1">${escapeHTML(t1Id.displayName)}</button>
      </div>
      <div class="card">
        <div class="ch bordered">Observed players · ${escapeHTML(selectedTeamName)}</div>
        ${observedPlayers.length
          ? `<div class="xi">${observedPlayers.map(p => `<span>${escapeHTML(p)}</span>`).join("")}</div>`
          : `<div class="cp-empty-card">Full Playing XI and officials are not supplied by the current upstream feed.</div>`}
      </div>`;
  } else if (currentMatchCentreTab === "history") {
    const bothFinished = allMatches.filter(m => {
      if (getMatchKind(m.status, m.title) !== "Completed") return false;
      const mTeams = (m.teams || []).map(t => resolveTeamIdentity(t, {}).key);
      return mTeams.includes(t0Id.key) && mTeams.includes(t1Id.key);
    });
    const teamDir = getObservedTeamsDirectory();
    const rec0 = teamDir.find(t => t.key === t0Id.key);
    const rec1 = teamDir.find(t => t.key === t1Id.key);
    let h2h0 = 0;
    let h2h1 = 0;
    bothFinished.forEach(m => {
      const res = parseCompletedTitle(m).resultText.toLowerCase();
      if (res.includes(t0Id.displayName.toLowerCase())) h2h0 += 1;
      else if (res.includes(t1Id.displayName.toLowerCase())) h2h1 += 1;
    });
    const h2hTotal = h2h0 + h2h1;
    const h2hPct = h2hTotal ? Math.round((h2h0 / h2hTotal) * 100) : 50;

    tabContent = `
      <div class="card" style="margin-top:12px">
        <div class="ch bordered">Head to head · feed history</div>
        <div class="h2">
          <span>${escapeHTML(t0Id.displayName)}<br><b class="n">${h2h0}</b></span>
          <span style="text-align:right">${escapeHTML(t1Id.displayName)}<br><b class="n">${h2h1}</b></span>
        </div>
        <div class="trk"><i style="width:${h2hPct}%"></i></div>
      </div>
      <div class="card">
        <div class="ch bordered">Team form · recent feed results</div>
        <div class="fr">
          <span>${escapeHTML(t0Id.displayName)}</span>
          <span class="fm">${rec0?.form?.length ? rec0.form.slice(-5).map(r => `<i class="${r}">${r.toUpperCase()}</i>`).join("") : '<span class="o">No recent results</span>'}</span>
        </div>
        <div class="fr">
          <span>${escapeHTML(t1Id.displayName)}</span>
          <span class="fm">${rec1?.form?.length ? rec1.form.slice(-5).map(r => `<i class="${r}">${r.toUpperCase()}</i>`).join("") : '<span class="o">No recent results</span>'}</span>
        </div>
      </div>
      <div class="card">
        <div class="ch bordered">Previous meetings in feed</div>
        ${bothFinished.length
          ? bothFinished.map(m => `
              <div class="mr" data-open-match="${Number(m.id)}">
                <b>${escapeHTML(parseCompletedTitle(m).resultText)}</b>
                <span class="o">${escapeHTML(m.date || "Recent")} · ${escapeHTML(extractSeriesLabel(m))}</span>
              </div>`).join("")
          : `<div class="cp-empty-card">No earlier finished meetings between these teams in the current feed.</div>`}
      </div>`;
  } else {
    // Match Centre Points Table
    const seriesName = extractSeriesLabel(match);
    const seriesMatches = allMatches.filter(m => extractSeriesLabel(m) === seriesName);
    const standings = getDerivedSeriesStandings(seriesMatches);

    tabContent = `
      <button type="button" class="sel" data-action="open-series-picker">
        <span>${escapeHTML(seriesName)}</span>
        ${ICONS.chevronDownDark}
      </button>
      <div class="card">
        ${standings.length ? `
          <table>
            <tr><th>#</th><th style="text-align:left">Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th></tr>
            ${standings.map((row, idx) => {
              const isMatchTeam = row.key === t0Id.key || row.key === t1Id.key;
              return `
                <tr class="${idx < 4 ? "q" : ""} ${isMatchTeam ? "hl" : ""}">
                  <td>${idx + 1}</td>
                  <td style="text-align:left"><b>${escapeHTML(row.displayName)}</b></td>
                  <td>${row.played}</td>
                  <td>${row.won}</td>
                  <td>${row.lost}</td>
                  <td><b>${row.pts}</b></td>
                </tr>`;
            }).join("")}
          </table>
          <div class="sm"><span class="o">Blue marker: top 4 · Highlighted: teams in this match · Derived from finished feed matches</span></div>`
          : `<div class="cp-empty-card">No standings data available for ${escapeHTML(seriesName)}.</div>`}
      </div>`;
  }

  const renderSig = `${key}|${currentMatchCentreTab}|${headerTitle}|${headerSub}|${tabContent}`;
  return { headerTitle, headerSub, kind, isNotifOn, tabContent, renderSig };
}

function renderMatchCentreScreen() {
  const key = String(currentOpenMatchId || "");
  const built = renderMatchCentreTabContent(key);
  lastMatchCentreScrollRenderSig = built.renderSig;

  return `
    <div class="top mc-top">
      <button type="button" class="ib" data-action="back" aria-label="Back">${ICONS.back}</button>
      <div class="tt">
        <button type="button" class="tt-btn" data-action="open-match-switcher">
          <span id="mcHeaderTitle">${escapeHTML(built.headerTitle)}</span>
          ${ICONS.chevronDownDark}
        </button>
        <span class="o" id="mcHeaderSub">${escapeHTML(built.headerSub)}</span>
      </div>
      <button type="button" class="ib ${built.isNotifOn ? "is-active" : ""}" data-action="toggle-match-alert" aria-label="Match alerts">${ICONS.bell}</button>
      <button type="button" class="ib" data-action="open-match-more" aria-label="More">${ICONS.moreDots}</button>
    </div>
    <div class="tabs">
      <button type="button" class="tab ${currentMatchCentreTab === "info" ? "on" : ""}" data-mc-tab="info">Info</button>
      <button type="button" class="tab ${currentMatchCentreTab === "live" ? "on" : ""}" data-mc-tab="live">Live</button>
      <button type="button" class="tab ${currentMatchCentreTab === "commentary" ? "on" : ""}" data-mc-tab="commentary">Commentary</button>
      <button type="button" class="tab ${currentMatchCentreTab === "scorecard" ? "on" : ""}" data-mc-tab="scorecard">Scorecard</button>
      <button type="button" class="tab ${currentMatchCentreTab === "history" ? "on" : ""}" data-mc-tab="history">History</button>
      <button type="button" class="tab ${currentMatchCentreTab === "points" ? "on" : ""}" data-mc-tab="points">Points Table</button>
    </div>
    <div class="cp-main-scroll" id="mcTabScroll">${built.tabContent}</div>
  `;
}

function patchMatchCentreLiveDOM() {
  if (currentView !== "matchCentre" || !currentOpenMatchId) return;
  const scrollEl = document.getElementById("mcTabScroll");
  if (!scrollEl) {
    renderApp();
    return;
  }
  const key = String(currentOpenMatchId);
  const prevKind = currentOpenMatchKind;
  const built = renderMatchCentreTabContent(key);
  if (built.renderSig === lastMatchCentreScrollRenderSig) return;

  const titleEl = document.getElementById("mcHeaderTitle");
  const subEl = document.getElementById("mcHeaderSub");
  if (titleEl && titleEl.textContent !== built.headerTitle) titleEl.textContent = built.headerTitle;
  if (subEl && subEl.textContent !== built.headerSub) subEl.textContent = built.headerSub;

  const prevScrollTop = scrollEl.scrollTop;
  scrollEl.innerHTML = built.tabContent;
  scrollEl.scrollTop = prevScrollTop;
  lastMatchCentreScrollRenderSig = built.renderSig;

  if (prevKind !== built.kind) {
    syncLivePolling();
  }
}

// ===== MORE HUB & SUB-SCREENS =====
function renderMoreHubScreen() {
  const profile = getProfileState();
  return `
    <div class="tb m">
      <b>More</b>
    </div>
    <div class="cp-main-scroll">
      <div class="card" style="margin:12px 16px">
        <div class="li" style="min-height:76px">
          <span class="more-av b">${escapeHTML(profile.initials)}</span>
          <span class="ct"><b>${escapeHTML(profile.name)}</b><span class="o">${profile.signedIn ? "Local profile synced on device" : "Sign in locally to customize profile & alerts"}</span></span>
          <button type="button" class="btn" data-action="open-profile">${profile.signedIn ? "Edit" : "Sign in"}</button>
        </div>
      </div>

      <div class="th">Explore</div>
      <div class="card">
        <div class="li is-clickable" data-nav="morePlayers"><span class="ci">${ICONS.playerIcon}</span><span class="ct"><b>Players</b><span class="o">Profiles, live stats, form</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-nav="moreTeams"><span class="ci">${ICONS.teamsIcon}</span><span class="ct"><b>Teams</b><span class="o">International and domestic</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-nav="moreRankings"><span class="ci">${ICONS.rankingsIcon}</span><span class="ct"><b>Rankings</b><span class="o">Men and Women, all formats</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-nav="moreRecords"><span class="ci">${ICONS.navSeries}</span><span class="ct"><b>Records &amp; stats</b><span class="o">Batting and bowling leaders</span></span>${ICONS.chevronRightMuted}</div>
      </div>

      <div class="th">For you</div>
      <div class="card">
        <div class="li is-clickable" data-nav="moreFavourites"><span class="ci">${ICONS.star}</span><span class="ct"><b>Favourites</b><span class="o">Teams, players and series you follow</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-action="open-notifications"><span class="ci">${ICONS.bell}</span><span class="ct"><b>Notifications</b><span class="o">Alerts and inbox</span></span>${ICONS.chevronRightMuted}</div>
      </div>

      <div class="th">App</div>
      <div class="card">
        <div class="li is-clickable" data-nav="moreSettings"><span class="ci">${ICONS.settingsIcon}</span><span class="ct"><b>Settings</b><span class="o">Theme, language, alerts</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-action="open-help"><span class="ci">${ICONS.helpIcon}</span><span class="ct"><b>Help &amp; feedback</b><span class="o">FAQ and data details</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-action="open-about"><span class="ci">${ICONS.infoIcon}</span><span class="ct"><b>About CreasePulse</b><span class="o">Version 1.0 · Live Cricket Scores</span></span>${ICONS.chevronRightMuted}</div>
      </div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMorePlayersScreen() {
  const players = getObservedPlayersDirectory().filter(p => {
    if (playersSearchQuery && !`${p.name} ${p.teamName}`.toLowerCase().includes(playersSearchQuery.toLowerCase())) return false;
    if (playersRoleChip === "all") return true;
    const roleLow = p.role.toLowerCase();
    if (playersRoleChip === "batter") return roleLow.includes("batter");
    if (playersRoleChip === "bowler") return roleLow.includes("bowler");
    if (playersRoleChip === "allrounder") return roleLow.includes("all-rounder");
    return roleLow.includes("keeper");
  });

  return `
    ${renderTopBar({ title: "Players", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="srch">
        ${ICONS.search}
        <input id="playersSearchInput" type="search" value="${escapeHTML(playersSearchQuery)}" placeholder="Search players" autocomplete="off">
      </div>
      <div class="chips" style="padding-top:4px">
        <button type="button" class="chip ${playersRoleChip === "all" ? "on" : ""}" data-player-role="all">All</button>
        <button type="button" class="chip ${playersRoleChip === "batter" ? "on" : ""}" data-player-role="batter">Batter</button>
        <button type="button" class="chip ${playersRoleChip === "bowler" ? "on" : ""}" data-player-role="bowler">Bowler</button>
        <button type="button" class="chip ${playersRoleChip === "allrounder" ? "on" : ""}" data-player-role="allrounder">All-rounder</button>
        <button type="button" class="chip ${playersRoleChip === "keeper" ? "on" : ""}" data-player-role="keeper">Keeper</button>
      </div>
      <div class="card">
        ${players.length
          ? players.map((p, idx) => `
              <div class="li is-clickable" data-open-player="${escapeHTML(p.key)}">
                <span class="more-av ${idx % 2 === 1 ? "b" : ""}">${escapeHTML(p.initials)}</span>
                <span class="ct"><b>${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.teamName)} · ${escapeHTML(p.role)}</span></span>
                <b class="n">${p.runs ? `${p.runs} runs` : `${p.wickets} wkts`}</b>
              </div>`).join("")
          : `<div class="cp-empty-card"><b>No players observed yet</b>Open any live or finished match to load batter and bowler stats from the live feed.</div>`}
      </div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMorePlayerProfileScreen() {
  const players = getObservedPlayersDirectory();
  const p = players.find(item => item.key === selectedPlayerKey) || players[0];
  if (!p) {
    return `
      ${renderTopBar({ title: "Player", backAction: true, showSearch: false })}
      <div class="cp-main-scroll"><div class="card" style="margin-top:12px"><div class="cp-empty-card">Player profile unavailable. Open a live match first.</div></div></div>
      ${renderBottomNav("more")}`;
  }

  const favs = getFavouritesState();
  const isFollowed = favs.players.includes(p.key);
  const avg = p.matchIds.size ? (p.runs / p.matchIds.size).toFixed(1) : "—";
  const sr = p.balls ? ((p.runs / p.balls) * 100).toFixed(1) : "—";

  let tabBody = "";
  if (playerProfileTab === "overview") {
    tabBody = `
      <div class="h"><span>Player info</span><button type="button" class="h-link" data-toggle-fav-player="${escapeHTML(p.key)}">${isFollowed ? "Following" : "+ Follow"}</button></div>
      <div class="card">
        <div class="kv"><span>Role</span><span>${escapeHTML(p.role)}</span></div>
        <div class="kv"><span>Team</span><span>${escapeHTML(p.teamName)}</span></div>
        <div class="kv"><span>Feed matches</span><span>${p.matchIds.size}</span></div>
      </div>
      <div class="h"><span>Recent form</span><span class="o">observed innings</span></div>
      <div class="card">
        <div class="li" style="gap:14px">${p.recentScores.length ? p.recentScores.map(s => `<b class="n">${escapeHTML(s)}</b>`).join("") : '<span class="o">No recent innings recorded in cache</span>'}</div>
      </div>
      <div class="h"><span>Observed batting</span></div>
      <div class="seg" style="padding-top:4px">
        <button type="button" class="sg ${playerProfileFormat === "T20" ? "on" : ""}" data-player-format="T20">T20</button>
        <button type="button" class="sg ${playerProfileFormat === "ODI" ? "on" : ""}" data-player-format="ODI">ODI</button>
        <button type="button" class="sg ${playerProfileFormat === "Test" ? "on" : ""}" data-player-format="Test">Test</button>
      </div>
      <div class="card">
        <table>
          <tr><th>Mat</th><th>Runs</th><th>Avg</th><th>SR</th><th>HS</th></tr>
          <tr><td>${p.matchIds.size}</td><td><b>${p.runs}</b></td><td>${avg}</td><td>${sr}</td><td>${p.highestScore}</td></tr>
        </table>
        <table>
          <tr><th>Wkts</th><th>Balls</th><th>4s</th><th>6s</th></tr>
          <tr><td>${p.wickets}</td><td>${p.balls}</td><td>${p.fours}</td><td>${p.sixes}</td></tr>
        </table>
      </div>`;
  } else if (playerProfileTab === "stats") {
    tabBody = `
      <div class="card" style="margin-top:12px">
        <div class="ch bordered">Feed performance summary</div>
        <div class="kv f"><span>Runs scored</span><span>${p.runs} (${p.balls} balls)</span></div>
        <div class="kv"><span>Boundaries</span><span>${p.fours} fours · ${p.sixes} sixes</span></div>
        <div class="kv"><span>Wickets</span><span>${p.wickets}</span></div>
        <div class="kv"><span>Career history</span><span class="o">Historical career archives are not included in the live match feed.</span></div>
      </div>`;
  } else if (playerProfileTab === "matches") {
    const pMatches = allMatches.filter(m => p.matchIds.has(String(m.id)));
    tabBody = pMatches.length
      ? pMatches.map(m => renderStandardMatchCard(m)).join("")
      : `<div class="card" style="margin-top:12px"><div class="cp-empty-card">No matches linked yet.</div></div>`;
  } else {
    const pMatches = allMatches.filter(m => p.matchIds.has(String(m.id)));
    const stories = buildMatchDigestStories(pMatches);
    tabBody = stories.length
      ? stories.map(st => `<div class="card is-clickable" data-open-match="${Number(st.matchId)}"><div class="nw"><div class="nt">${escapeHTML(st.badge)}</div><div><b>${escapeHTML(st.headline)}</b><div class="o" style="margin-top:4px">${escapeHTML(st.tag)}</div></div></div></div>`).join("")
      : `<div class="card" style="margin-top:12px"><div class="cp-empty-card">No player news available in live feed.</div></div>`;
  }

  return `
    ${renderTopBar({ title: "Player", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="hero-banner">
        <span class="more-av xl b">${escapeHTML(p.initials)}</span>
        <span>
          <b>${escapeHTML(p.name)}</b>
          <span class="o">${escapeHTML(p.teamName)} · ${escapeHTML(p.role)}</span>
        </span>
      </div>
      <div class="tabs">
        <button type="button" class="tab ${playerProfileTab === "overview" ? "on" : ""}" data-player-tab="overview">Overview</button>
        <button type="button" class="tab ${playerProfileTab === "stats" ? "on" : ""}" data-player-tab="stats">Stats</button>
        <button type="button" class="tab ${playerProfileTab === "matches" ? "on" : ""}" data-player-tab="matches">Matches</button>
        <button type="button" class="tab ${playerProfileTab === "news" ? "on" : ""}" data-player-tab="news">News</button>
      </div>
      ${tabBody}
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreTeamsScreen() {
  const favs = getFavouritesState();
  const teams = getObservedTeamsDirectory().filter(t => {
    if (teamsSearchQuery && !`${t.displayName} ${t.shortName} ${t.series}`.toLowerCase().includes(teamsSearchQuery.toLowerCase())) return false;
    if (teamsSegment === "women") return t.isWomen;
    if (teamsSegment === "international") return t.category === "international" && !t.isWomen;
    return t.category !== "international" && !t.isWomen;
  });

  return `
    ${renderTopBar({ title: "Teams", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="srch">
        ${ICONS.search}
        <input id="teamsSearchInput" type="search" value="${escapeHTML(teamsSearchQuery)}" placeholder="Search teams" autocomplete="off">
      </div>
      <div class="seg" style="padding-top:4px">
        <button type="button" class="sg ${teamsSegment === "international" ? "on" : ""}" data-teams-seg="international">International</button>
        <button type="button" class="sg ${teamsSegment === "domestic" ? "on" : ""}" data-teams-seg="domestic">Domestic</button>
        <button type="button" class="sg ${teamsSegment === "women" ? "on" : ""}" data-teams-seg="women">Women</button>
      </div>
      <div class="card">
        ${teams.length
          ? teams.slice(0, 40).map((t, idx) => {
              const followed = favs.teams.includes(t.key);
              return `
                <div class="li is-clickable" data-open-team="${escapeHTML(t.key)}">
                  ${renderTeamBadgeMarkup(t.displayName, t.detail || {}, { size: "l", blue: idx % 2 === 1 })}
                  <span class="ct"><b>${escapeHTML(t.displayName)}</b><span class="o">${escapeHTML(t.series)} · ${t.matches.length} ${t.matches.length === 1 ? "match" : "matches"}</span></span>
                  <button type="button" class="ib" data-toggle-fav-team="${escapeHTML(t.key)}" aria-label="Follow ${escapeHTML(t.displayName)}">${followed ? ICONS.starFilled : ICONS.star}</button>
                </div>`;
            }).join("")
          : `<div class="cp-empty-card">No teams match your search.</div>`}
      </div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreTeamProfileScreen() {
  const teamDir = getObservedTeamsDirectory();
  const team = teamDir.find(t => t.key === selectedTeamKey) || teamDir[0];
  if (!team) {
    return `
      ${renderTopBar({ title: "Team", backAction: true, showSearch: false })}
      <div class="cp-main-scroll"><div class="card" style="margin-top:12px"><div class="cp-empty-card">Team not found.</div></div></div>
      ${renderBottomNav("more")}`;
  }

  const favs = getFavouritesState();
  const followed = favs.teams.includes(team.key);
  const nextMatch = team.matches.find(m => getMatchKind(m.status, m.title) !== "Completed");
  const finishedMatches = team.matches.filter(m => getMatchKind(m.status, m.title) === "Completed");
  const squad = [...team.players.values()];

  let tabBody = "";
  if (teamProfileTab === "overview") {
    tabBody = `
      <div class="h"><span>Team form</span><button type="button" class="h-link" data-toggle-fav-team="${escapeHTML(team.key)}">${followed ? "Following" : "+ Follow"}</button></div>
      <div class="card">
        <div class="li">
          <span class="fmc">
            ${team.form.length ? team.form.slice(-5).map(r => `<i class="${r}">${r.toUpperCase()}</i>`).join("") : '<span class="o">No recent finished results in live feed</span>'}
          </span>
        </div>
      </div>
      <div class="h"><span>Next match</span></div>
      <div class="card">
        ${nextMatch
          ? `<div class="li is-clickable" data-open-match="${Number(nextMatch.id)}"><span class="ct"><b>${escapeHTML(nextMatch.title || `${team.displayName} fixture`)}</b><span class="o">${escapeHTML(parseMatchHeaderMeta(nextMatch))} · ${escapeHTML(formatUpcomingTiming(nextMatch).combined)}</span></span>${ICONS.chevronRightMuted}</div>`
          : `<div class="cp-empty-card">No upcoming fixtures scheduled in current feed.</div>`}
      </div>
      <div class="h"><span>Squad</span><button type="button" class="h-link" data-team-tab="squad">Full squad</button></div>
      <div class="card">
        ${squad.length
          ? squad.slice(0, 4).map((p, idx) => `
              <div class="li is-clickable" data-open-player="${escapeHTML(p.name ? normalizePlayerName(p.name) : "")}">
                <span class="more-av ${idx % 2 === 1 ? "b" : ""}">${escapeHTML(getInitials(p.name))}</span>
                <span class="ct"><b>${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.role)}</span></span>
              </div>`).join("")
          : `<div class="cp-empty-card">Open a match featuring ${escapeHTML(team.displayName)} to load active players.</div>`}
      </div>
      <div class="h"><span>Recent results</span></div>
      <div class="card">
        ${finishedMatches.length
          ? finishedMatches.slice(0, 3).map(m => `
              <div class="fm is-clickable" data-open-match="${Number(m.id)}">
                <span class="t">${escapeHTML(team.shortName)}</span>
                <span class="r">${escapeHTML(parseCompletedTitle(m).resultText)}<span>${escapeHTML(extractSeriesLabel(m))}</span></span>
              </div>`).join("")
          : `<div class="cp-empty-card">No recent results in feed.</div>`}
      </div>`;
  } else if (teamProfileTab === "squad") {
    tabBody = `
      <div class="h"><span>Observed players</span></div>
      <div class="card">
        ${squad.length
          ? squad.map((p, idx) => `<div class="li is-clickable" data-open-player="${escapeHTML(normalizePlayerName(p.name))}"><span class="more-av ${idx % 2 === 1 ? "b" : ""}">${escapeHTML(getInitials(p.name))}</span><span class="ct"><b>${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.role)}</span></span></div>`).join("")
          : `<div class="cp-empty-card">Full squad rosters are not exposed by the live scores API until a match scorecard is loaded.</div>`}
      </div>`;
  } else if (teamProfileTab === "matches") {
    tabBody = team.matches.length
      ? team.matches.map(m => renderStandardMatchCard(m)).join("")
      : `<div class="card" style="margin-top:12px"><div class="cp-empty-card">No active fixtures for ${escapeHTML(team.displayName)} in feed.</div></div>`;
  } else if (teamProfileTab === "stats") {
    tabBody = `
      <div class="card" style="margin-top:12px">
        <div class="ch bordered">Feed record</div>
        <div class="kv f"><span>Matches in feed</span><span>${team.matches.length}</span></div>
        <div class="kv"><span>Wins</span><span>${team.wins}</span></div>
        <div class="kv"><span>Losses</span><span>${team.losses}</span></div>
      </div>`;
  } else {
    const stories = buildMatchDigestStories(team.matches);
    tabBody = stories.length
      ? stories.map(st => `<div class="card is-clickable" data-open-match="${Number(st.matchId)}"><div class="nw"><div class="nt">${escapeHTML(st.badge)}</div><div><b>${escapeHTML(st.headline)}</b><div class="o" style="margin-top:4px">${escapeHTML(st.tag)}</div></div></div></div>`).join("")
      : `<div class="card" style="margin-top:12px"><div class="cp-empty-card">No team stories in live feed.</div></div>`;
  }

  return `
    ${renderTopBar({ title: "Team", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="hero-banner">
        ${renderTeamBadgeMarkup(team.displayName, team.detail || {}, { size: "xl", blue: true })}
        <span>
          <b>${escapeHTML(team.displayName)}</b>
          <span class="o">${escapeHTML(team.series)} · ${escapeHTML(team.shortName)}</span>
        </span>
      </div>
      <div class="tabs">
        <button type="button" class="tab ${teamProfileTab === "overview" ? "on" : ""}" data-team-tab="overview">Overview</button>
        <button type="button" class="tab ${teamProfileTab === "squad" ? "on" : ""}" data-team-tab="squad">Squad</button>
        <button type="button" class="tab ${teamProfileTab === "matches" ? "on" : ""}" data-team-tab="matches">Matches</button>
        <button type="button" class="tab ${teamProfileTab === "stats" ? "on" : ""}" data-team-tab="stats">Stats</button>
        <button type="button" class="tab ${teamProfileTab === "news" ? "on" : ""}" data-team-tab="news">News</button>
      </div>
      ${tabBody}
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreRankingsScreen() {
  const intlTeams = getObservedTeamsDirectory().filter(t =>
    t.category === "international" && (rankingsGender === "women" ? t.isWomen : !t.isWomen)
  );
  const players = getObservedPlayersDirectory();

  return `
    ${renderTopBar({ title: "Rankings", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="seg" style="padding-top:12px">
        <button type="button" class="sg ${rankingsGender === "men" ? "on" : ""}" data-rank-gender="men">Men</button>
        <button type="button" class="sg ${rankingsGender === "women" ? "on" : ""}" data-rank-gender="women">Women</button>
      </div>
      <div class="chips" style="padding-top:4px">
        <button type="button" class="chip ${rankingsFormat === "T20I" ? "on" : ""}" data-rank-format="T20I">T20I</button>
        <button type="button" class="chip ${rankingsFormat === "ODI" ? "on" : ""}" data-rank-format="ODI">ODI</button>
        <button type="button" class="chip ${rankingsFormat === "Test" ? "on" : ""}" data-rank-format="Test">Test</button>
      </div>
      <div class="tabs">
        <button type="button" class="tab ${rankingsCategory === "teams" ? "on" : ""}" data-rank-cat="teams">Teams</button>
        <button type="button" class="tab ${rankingsCategory === "batters" ? "on" : ""}" data-rank-cat="batters">Batters</button>
        <button type="button" class="tab ${rankingsCategory === "bowlers" ? "on" : ""}" data-rank-cat="bowlers">Bowlers</button>
        <button type="button" class="tab ${rankingsCategory === "allrounders" ? "on" : ""}" data-rank-cat="allrounders">All-rounders</button>
      </div>
      <div class="card" style="margin-top:12px">
        ${rankingsCategory === "teams" ? `
          <table>
            <tr><th>Team</th><th>Feed Mat</th><th>Wins</th></tr>
            ${intlTeams.slice(0, 10).map((t, idx) => `
              <tr class="is-clickable" data-open-team="${escapeHTML(t.key)}">
                <td>${idx + 1} &nbsp; ${renderTeamBadgeMarkup(t.displayName, t.detail || {}, { size: "sm", blue: idx % 2 === 1, extraClass: "inline-badge" })} <b>${escapeHTML(t.displayName)}</b></td>
                <td>${t.matches.length}</td>
                <td><b>${t.wins}</b></td>
              </tr>`).join("")}
          </table>`
          : players.length ? `
            <table>
              <tr><th>Player</th><th>Mat</th><th>${rankingsCategory === "bowlers" ? "Wkts" : "Runs"}</th></tr>
              ${players.slice(0, 10).map((p, idx) => `
                <tr class="is-clickable" data-open-player="${escapeHTML(p.key)}">
                  <td>${idx + 1} &nbsp; <b>${escapeHTML(p.name)}</b> <span class="o">${escapeHTML(p.teamShort)}</span></td>
                  <td>${p.matchIds.size}</td>
                  <td><b>${rankingsCategory === "bowlers" ? p.wickets : p.runs}</b></td>
                </tr>`).join("")}
            </table>`
          : `<div class="cp-empty-card">Open live matches to observe player performance.</div>`}
      </div>
      <div class="o" style="padding:4px 20px">Official ICC rating points are not provided by the live scores API; showing live-feed activity instead of synthetic ratings.</div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreRecordsScreen() {
  const players = getObservedPlayersDirectory();
  const highBat = players.slice().sort((a, b) => b.highestScore - a.highestScore).slice(0, 4);
  const topRuns = players.slice().sort((a, b) => b.runs - a.runs).slice(0, 4);
  const topWkts = players.slice().sort((a, b) => b.wickets - a.wickets).slice(0, 4);

  return `
    ${renderTopBar({ title: "Records & stats", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="chips" style="padding-top:12px">
        <button type="button" class="chip ${recordsCategory === "batting" ? "on" : ""}" data-rec-cat="batting">Batting</button>
        <button type="button" class="chip ${recordsCategory === "bowling" ? "on" : ""}" data-rec-cat="bowling">Bowling</button>
        <button type="button" class="chip ${recordsCategory === "team" ? "on" : ""}" data-rec-cat="team">Team</button>
      </div>
      <div class="seg" style="padding-top:4px">
        <button type="button" class="sg ${recordsFormat === "T20" ? "on" : ""}" data-rec-format="T20">T20</button>
        <button type="button" class="sg ${recordsFormat === "ODI" ? "on" : ""}" data-rec-format="ODI">ODI</button>
        <button type="button" class="sg ${recordsFormat === "Test" ? "on" : ""}" data-rec-format="Test">Test</button>
      </div>
      ${players.length ? `
        <div class="card">
          <div class="ch bordered">${recordsCategory === "bowling" ? "Most wickets (live feed)" : "Highest observed scores"}</div>
          ${(recordsCategory === "bowling" ? topWkts : highBat).map((p, idx) => `
            <div class="li is-clickable" style="min-height:48px" data-open-player="${escapeHTML(p.key)}">
              <span class="n" style="width:16px">${idx + 1}</span>
              <span class="ct"><b style="font-size:13px">${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.teamName)}</span></span>
              <b class="n">${recordsCategory === "bowling" ? p.wickets : p.highestScore}</b>
            </div>`).join("")}
        </div>
        <div class="card">
          <div class="ch bordered">Most runs in loaded matches</div>
          ${topRuns.map((p, idx) => `
            <div class="li is-clickable" style="min-height:48px" data-open-player="${escapeHTML(p.key)}">
              <span class="n" style="width:16px">${idx + 1}</span>
              <span class="ct"><b style="font-size:13px">${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.teamName)}</span></span>
              <b class="n">${p.runs}</b>
            </div>`).join("")}
        </div>`
        : `<div class="card"><div class="cp-empty-card"><b>No live scorecard stats loaded yet</b>Open a match to collect real batting &amp; bowling leaders from the live feed.</div></div>`}
      <div class="o" style="padding:4px 20px">All-time historical records are unavailable from the current live API; showing verified leaders from loaded feed scorecards.</div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreFavouritesScreen() {
  const favs = getFavouritesState();
  const teamDir = getObservedTeamsDirectory();
  const playerDir = getObservedPlayersDirectory();
  const seriesGroups = getSeriesGroups(allMatches);

  let bodyHtml = "";
  if (favouritesTab === "teams") {
    const followedTeams = teamDir.filter(t => favs.teams.includes(t.key));
    const suggested = teamDir.filter(t => !favs.teams.includes(t.key)).slice(0, 6);
    bodyHtml = `
      <div class="h"><span>Following</span><span class="o">${followedTeams.length}</span></div>
      <div class="card">
        ${followedTeams.length
          ? followedTeams.map((t, idx) => `
              <div class="li">
                ${renderTeamBadgeMarkup(t.displayName, t.detail || {}, { size: "l", blue: idx % 2 === 1 })}
                <span class="ct is-clickable" data-open-team="${escapeHTML(t.key)}"><b>${escapeHTML(t.displayName)}</b><span class="o">Live alerts on</span></span>
                <button type="button" class="btn g" data-toggle-fav-team="${escapeHTML(t.key)}">Following</button>
              </div>`).join("")
          : `<div class="cp-empty-card">No followed teams yet. Follow a team below to personalize For You.</div>`}
      </div>
      <div class="h"><span>Suggested for you</span></div>
      <div class="card">
        ${suggested.map((t, idx) => `
          <div class="li">
            ${renderTeamBadgeMarkup(t.displayName, t.detail || {}, { size: "l", blue: idx % 2 === 1 })}
            <span class="ct is-clickable" data-open-team="${escapeHTML(t.key)}"><b>${escapeHTML(t.displayName)}</b><span class="o">${escapeHTML(t.series)}</span></span>
            <button type="button" class="btn" data-toggle-fav-team="${escapeHTML(t.key)}">Follow</button>
          </div>`).join("")}
      </div>`;
  } else if (favouritesTab === "players") {
    const followed = playerDir.filter(p => favs.players.includes(p.key));
    const suggested = playerDir.filter(p => !favs.players.includes(p.key)).slice(0, 6);
    bodyHtml = `
      <div class="h"><span>Following</span><span class="o">${followed.length}</span></div>
      <div class="card">
        ${followed.length
          ? followed.map((p, idx) => `<div class="li"><span class="more-av ${idx % 2 === 1 ? "b" : ""}">${escapeHTML(p.initials)}</span><span class="ct is-clickable" data-open-player="${escapeHTML(p.key)}"><b>${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.teamName)}</span></span><button type="button" class="btn g" data-toggle-fav-player="${escapeHTML(p.key)}">Following</button></div>`).join("")
          : `<div class="cp-empty-card">No followed players yet.</div>`}
      </div>
      ${suggested.length ? `
        <div class="h"><span>Suggested players</span></div>
        <div class="card">
          ${suggested.map((p, idx) => `<div class="li"><span class="more-av ${idx % 2 === 1 ? "b" : ""}">${escapeHTML(p.initials)}</span><span class="ct is-clickable" data-open-player="${escapeHTML(p.key)}"><b>${escapeHTML(p.name)}</b><span class="o">${escapeHTML(p.teamName)}</span></span><button type="button" class="btn" data-toggle-fav-player="${escapeHTML(p.key)}">Follow</button></div>`).join("")}
        </div>` : ""}`;
  } else {
    const followed = seriesGroups.filter(g => favs.series.includes(g.label));
    const suggested = seriesGroups.filter(g => !favs.series.includes(g.label)).slice(0, 6);
    bodyHtml = `
      <div class="h"><span>Following</span><span class="o">${followed.length}</span></div>
      <div class="card">
        ${followed.length
          ? followed.map(g => `<div class="li"><span class="ct"><b>${escapeHTML(g.label)}</b><span class="o">${g.matches.length} matches</span></span><button type="button" class="btn g" data-toggle-fav-series="${escapeHTML(g.label)}">Following</button></div>`).join("")
          : `<div class="cp-empty-card">No followed series yet.</div>`}
      </div>
      <div class="h"><span>Suggested series</span></div>
      <div class="card">
        ${suggested.map(g => `<div class="li"><span class="ct"><b>${escapeHTML(g.label)}</b><span class="o">${g.matches.length} matches</span></span><button type="button" class="btn" data-toggle-fav-series="${escapeHTML(g.label)}">Follow</button></div>`).join("")}
      </div>`;
  }

  return `
    ${renderTopBar({ title: "Favourites", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="tabs">
        <button type="button" class="tab ${favouritesTab === "teams" ? "on" : ""}" data-fav-tab="teams">Teams</button>
        <button type="button" class="tab ${favouritesTab === "players" ? "on" : ""}" data-fav-tab="players">Players</button>
        <button type="button" class="tab ${favouritesTab === "series" ? "on" : ""}" data-fav-tab="series">Series</button>
      </div>
      ${bodyHtml}
      <div class="o" style="padding:4px 20px">Followed teams appear first in For You and send local match alerts.</div>
    </div>
    ${renderBottomNav("more")}
  `;
}

function renderMoreSettingsScreen() {
  const settings = getSettingsState();
  return `
    ${renderTopBar({ title: "Settings", backAction: true, showSearch: false })}
    <div class="cp-main-scroll">
      <div class="th">Appearance</div>
      <div class="card">
        <div class="li" style="display:block;padding:12px"><b>Theme</b></div>
        <div class="seg" style="padding:0 12px 12px">
          <button type="button" class="sg ${settings.theme === "system" ? "on" : ""}" data-set-theme="system">System</button>
          <button type="button" class="sg ${settings.theme === "light" ? "on" : ""}" data-set-theme="light">Light</button>
          <button type="button" class="sg ${settings.theme === "dark" ? "on" : ""}" data-set-theme="dark">Dark</button>
        </div>
      </div>

      <div class="th">Language</div>
      <div class="card">
        <div class="li is-clickable" data-set-lang="en"><span class="ct"><b>English</b></span>${settings.language === "en" ? '<span style="color:var(--cp-blue);font-weight:700">Selected</span>' : ""}</div>
        <div class="li is-clickable" data-set-lang="hi"><span class="ct"><b>हिन्दी</b></span>${settings.language === "hi" ? '<span style="color:var(--cp-blue);font-weight:700">Selected</span>' : ""}</div>
        <div class="li is-clickable" data-set-lang="gu"><span class="ct"><b>ગુજરાતી</b></span>${settings.language === "gu" ? '<span style="color:var(--cp-blue);font-weight:700">Selected</span>' : ""}</div>
      </div>

      <div class="th">Notifications</div>
      <div class="card">
        <div class="li"><span class="ct"><b>Live score alerts</b><span class="o">Score updates for followed teams</span></span><label class="sw"><input type="checkbox" data-setting-toggle="notifyLiveScores" ${settings.notifyLiveScores ? "checked" : ""} aria-label="Live score alerts"><i></i></label></div>
        <div class="li"><span class="ct"><b>Match start</b><span class="o">15 minutes before the toss</span></span><label class="sw"><input type="checkbox" data-setting-toggle="notifyMatchStart" ${settings.notifyMatchStart ? "checked" : ""} aria-label="Match start"><i></i></label></div>
        <div class="li"><span class="ct"><b>Wickets &amp; milestones</b><span class="o">Fifties, hundreds and wickets</span></span><label class="sw"><input type="checkbox" data-setting-toggle="notifyMilestones" ${settings.notifyMilestones ? "checked" : ""} aria-label="Wickets &amp; milestones"><i></i></label></div>
        <div class="li"><span class="ct"><b>News</b><span class="o">Breaking cricket stories</span></span><label class="sw"><input type="checkbox" data-setting-toggle="notifyNews" ${settings.notifyNews ? "checked" : ""} aria-label="News"><i></i></label></div>
      </div>
    </div>
    ${renderBottomNav("more")}
  `;
}

// ===== MODALS =====
function renderModal() {
  if (!activeModal) {
    modalRoot.innerHTML = "";
    return;
  }

  let title = "";
  let body = "";

  if (activeModal === "notifications") {
    title = "Notifications";
    const liveMatches = allMatches.filter(m => getMatchKind(m.status, m.title) === "Live");
    const favs = getFavouritesState();
    const followedLive = liveMatches.filter(m => isMatchFollowed(m, favs));
    const display = followedLive.length ? followedLive : liveMatches.slice(0, 5);
    body = `
      <div class="card">
        ${display.length
          ? display.map(m => `
              <div class="li is-clickable" data-open-match="${Number(m.id)}">
                <span class="live">LIVE</span>
                <span class="ct"><b>${escapeHTML(m.title || "Live match")}</b><span class="o">${escapeHTML(m.status || "In progress")}</span></span>
                ${ICONS.chevronRightMuted}
              </div>`).join("")
          : `<div class="cp-empty-card">No active match alerts right now.</div>`}
      </div>`;
  } else if (activeModal === "profile") {
    title = "Profile";
    const profile = getProfileState();
    body = `
      <div style="padding:0 16px">
        <div class="o" style="margin-bottom:8px">Customize your local CreasePulse initials &amp; display name.</div>
        <div class="srch" style="margin:0 0 12px">
          <input id="profileNameInput" type="text" value="${escapeHTML(profile.signedIn ? profile.name : "")}" placeholder="Enter your name (e.g. Aarav Verma)">
        </div>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn" style="flex:1" data-action="save-profile">Save profile</button>
          ${profile.signedIn ? `<button type="button" class="btn g" data-action="sign-out-profile">Sign out</button>` : ""}
        </div>
      </div>`;
  } else if (activeModal === "matchSwitcher") {
    title = "Switch match";
    const list = allMatches.slice(0, 15);
    body = `
      <div class="card">
        ${list.map(m => `
          <div class="li is-clickable" data-open-match="${Number(m.id)}">
            ${getMatchKind(m.status, m.title) === "Live" ? '<span class="live">LIVE</span>' : `<span class="o">${escapeHTML(getMatchKind(m.status, m.title))}</span>`}
            <span class="ct"><b>${escapeHTML(m.title || "Match")}</b><span class="o">${escapeHTML(extractSeriesLabel(m))}</span></span>
            ${ICONS.chevronRightMuted}
          </div>`).join("")}
      </div>`;
  } else if (activeModal === "seriesPicker") {
    title = "Select series";
    const groups = getSeriesGroups(allMatches);
    body = `
      <div class="card">
        ${groups.map(g => `
          <div class="li is-clickable" data-select-series="${escapeHTML(g.label)}">
            <span class="ct"><b>${escapeHTML(g.label)}</b><span class="o">${g.matches.length} matches${g.liveCount ? ` · ${g.liveCount} live` : ""}</span></span>
            ${g.label === selectedSeriesName ? '<span style="color:var(--cp-blue);font-weight:700">Active</span>' : ICONS.chevronRightMuted}
          </div>`).join("")}
      </div>`;
  } else if (activeModal === "matchMore") {
    title = "Match actions";
    body = `
      <div class="card">
        <div class="li is-clickable" data-action="refresh-current-match"><span class="ct"><b>Refresh live match data</b><span class="o">Fetch latest score and commentary</span></span>${ICONS.chevronRightMuted}</div>
        <div class="li is-clickable" data-action="jump-match-series"><span class="ct"><b>View series hub</b><span class="o">Matches, teams and standings</span></span>${ICONS.chevronRightMuted}</div>
      </div>`;
  } else if (activeModal === "help") {
    title = "Help & feedback";
    body = `
      <div class="card">
        <div class="kv f"><span>Live data</span><span>Scores, active batters, bowlers, and ball-by-ball commentary sync every 2 seconds inside Match Centre.</span></div>
        <div class="kv"><span>Favourites</span><span>Followed teams, players, and series are saved in your browser storage.</span></div>
      </div>`;
  } else if (activeModal === "about") {
    title = "About CreasePulse";
    body = `
      <div class="card">
        <div class="kv f"><span>Version</span><span>1.0</span></div>
        <div class="kv"><span>Coverage</span><span>Live international, domestic, and league fixtures via backend cricket API.</span></div>
      </div>`;
  }

  modalRoot.innerHTML = `
    <div class="cp-modal-backdrop" data-action="close-modal">
      <div class="cp-modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}">
        <div class="cp-modal-head">
          <span>${escapeHTML(title)}</span>
          <button type="button" class="ib" data-action="close-modal" aria-label="Close">${ICONS.closeX}</button>
        </div>
        <div class="cp-modal-body">${body}</div>
      </div>
    </div>`;
}

// ===== MAIN RENDER & NAVIGATION =====
function renderApp() {
  let html = "";
  if (currentView === "home") html = renderHomeScreen();
  else if (currentView === "matches") html = renderMatchesScreen();
  else if (currentView === "series") html = renderSeriesScreen();
  else if (currentView === "news") html = renderNewsScreen();
  else if (currentView === "matchCentre") html = renderMatchCentreScreen();
  else if (currentView === "more") html = renderMoreHubScreen();
  else if (currentView === "morePlayers") html = renderMorePlayersScreen();
  else if (currentView === "morePlayerProfile") html = renderMorePlayerProfileScreen();
  else if (currentView === "moreTeams") html = renderMoreTeamsScreen();
  else if (currentView === "moreTeamProfile") html = renderMoreTeamProfileScreen();
  else if (currentView === "moreRankings") html = renderMoreRankingsScreen();
  else if (currentView === "moreRecords") html = renderMoreRecordsScreen();
  else if (currentView === "moreFavourites") html = renderMoreFavouritesScreen();
  else if (currentView === "moreSettings") html = renderMoreSettingsScreen();

  // Preserve search focus if user is typing
  const activeId = document.activeElement?.id || "";
  const selStart = document.activeElement?.selectionStart ?? null;

  appRoot.innerHTML = html;
  renderModal();

  if (activeId) {
    const refocus = document.getElementById(activeId);
    if (refocus && typeof refocus.focus === "function") {
      refocus.focus();
      if (selStart !== null && typeof refocus.setSelectionRange === "function") {
        try { refocus.setSelectionRange(selStart, selStart); } catch {}
      }
    }
  }
}

function navigateTo(view, { pushHistory = true } = {}) {
  if (pushHistory && currentView !== view) {
    viewHistory.push({
      view: currentView,
      matchId: currentOpenMatchId,
      teamKey: selectedTeamKey,
      playerKey: selectedPlayerKey
    });
    if (viewHistory.length > 25) viewHistory.shift();
  }
  currentView = view;
  activeModal = null;
  if (["home", "matches", "series", "news", "more"].includes(view)) {
    topSearchOpen = false;
  }
  window.scrollTo(0, 0);
  renderApp();
  syncLivePolling();
}

function goBack() {
  const prev = viewHistory.pop();
  if (prev) {
    currentView = prev.view;
    currentOpenMatchId = prev.matchId;
    selectedTeamKey = prev.teamKey;
    selectedPlayerKey = prev.playerKey;
  } else {
    currentView = "home";
  }
  activeModal = null;
  window.scrollTo(0, 0);
  renderApp();
  syncLivePolling();
}

function openMatch(matchId) {
  if (!matchId) return;
  const key = String(matchId);
  const match = allMatches.find(m => String(m.id) === key);
  const kind = match ? getMatchKind(match.status, match.title) : "Live";

  if (currentView !== "matchCentre" || currentOpenMatchId !== key) {
    viewHistory.push({
      view: currentView,
      matchId: currentOpenMatchId,
      teamKey: selectedTeamKey,
      playerKey: selectedPlayerKey
    });
  }
  currentOpenMatchId = key;
  currentOpenMatchKind = kind;
  currentMatchCentreTab = "live";
  currentScorecardInningsIdx = -1;
  currentInfoTeamIdx = 0;
  commentaryFilter = "all";
  commentaryVisibleOversLimit = 6;
  livePollTickCount = 0;
  lastMatchCentreScrollRenderSig = "";
  activeModal = null;
  currentView = "matchCentre";
  window.scrollTo(0, 0);
  renderApp();
  fetchMatchCentreData(key, { forceFresh: true });
  syncLivePolling();
}

function syncLivePolling() {
  if (livePollTimer) {
    clearInterval(livePollTimer);
    livePollTimer = null;
  }
  if (currentView !== "matchCentre" || !currentOpenMatchId) return;

  if (currentOpenMatchKind === "Live") {
    livePollTimer = setInterval(() => {
      if (!document.hidden && currentView === "matchCentre" && currentOpenMatchId) {
        const pollCommentaryOnly =
          livePollTickCount % 2 === 1 &&
          (currentMatchCentreTab === "live" || currentMatchCentreTab === "commentary");
        livePollTickCount += 1;
        fetchMatchCentreData(currentOpenMatchId, {
          forceFresh: true,
          commentaryOnly: pollCommentaryOnly,
          background: true
        });
      }
    }, LIVE_POLL_INTERVAL_MS);
  } else if (currentOpenMatchKind === "Upcoming") {
    livePollTimer = setInterval(() => {
      if (!document.hidden && currentView === "matchCentre" && currentOpenMatchId) {
        fetchMatchCentreData(currentOpenMatchId, { forceFresh: true, background: true });
      }
    }, 15000);
  }
}

// ===== EVENT DELEGATION =====
document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  // Toggle favourite buttons (prevent card/row navigation beneath)
  const favTeamBtn = target.closest("[data-toggle-fav-team]");
  if (favTeamBtn) {
    event.stopPropagation();
    const tKey = favTeamBtn.dataset.toggleFavTeam;
    const favs = getFavouritesState();
    const idx = favs.teams.indexOf(tKey);
    if (idx >= 0) favs.teams.splice(idx, 1);
    else favs.teams.push(tKey);
    saveFavouritesState(favs);
    renderApp();
    return;
  }

  const favPlayerBtn = target.closest("[data-toggle-fav-player]");
  if (favPlayerBtn) {
    event.stopPropagation();
    const pKey = favPlayerBtn.dataset.toggleFavPlayer;
    const favs = getFavouritesState();
    const idx = favs.players.indexOf(pKey);
    if (idx >= 0) favs.players.splice(idx, 1);
    else favs.players.push(pKey);
    saveFavouritesState(favs);
    renderApp();
    return;
  }

  const favSeriesBtn = target.closest("[data-toggle-fav-series]");
  if (favSeriesBtn) {
    event.stopPropagation();
    const sName = favSeriesBtn.dataset.toggleFavSeries;
    const favs = getFavouritesState();
    const idx = favs.series.indexOf(sName);
    if (idx >= 0) favs.series.splice(idx, 1);
    else favs.series.push(sName);
    saveFavouritesState(favs);
    renderApp();
    return;
  }

  // Modal close backdrop
  if (target.dataset?.action === "close-modal" || target.closest("[data-action='close-modal']") && !target.closest(".cp-modal-sheet")) {
    activeModal = null;
    renderModal();
    return;
  }
  const closeBtn = target.closest("button[data-action='close-modal']");
  if (closeBtn) {
    activeModal = null;
    renderModal();
    return;
  }

  const actionEl = target.closest("[data-action]");
  if (actionEl) {
    const action = actionEl.dataset.action;
    if (action === "back") { goBack(); return; }
    if (action === "toggle-top-search") {
      topSearchOpen = !topSearchOpen;
      if (!topSearchOpen) topSearchQuery = "";
      renderApp();
      if (topSearchOpen) document.getElementById("cpTopSearchInput")?.focus();
      return;
    }
    if (action === "clear-top-search") {
      topSearchQuery = "";
      renderApp();
      document.getElementById("cpTopSearchInput")?.focus();
      return;
    }
    if (action === "open-notifications") {
      writeJsonStorage(STORAGE_KEYS.ALERTS_READ, { readAt: Date.now() });
      activeModal = "notifications";
      renderApp();
      return;
    }
    if (action === "open-profile") { activeModal = "profile"; renderModal(); return; }
    if (action === "save-profile") {
      const val = document.getElementById("profileNameInput")?.value?.trim() || "";
      saveProfileState({ signedIn: Boolean(val), name: val });
      activeModal = null;
      renderApp();
      return;
    }
    if (action === "sign-out-profile") {
      saveProfileState({ signedIn: false, name: "" });
      activeModal = null;
      renderApp();
      return;
    }
    if (action === "open-match-switcher") { activeModal = "matchSwitcher"; renderModal(); return; }
    if (action === "open-series-picker") { activeModal = "seriesPicker"; renderModal(); return; }
    if (action === "open-match-more") { activeModal = "matchMore"; renderModal(); return; }
    if (action === "open-help") { activeModal = "help"; renderModal(); return; }
    if (action === "open-about") { activeModal = "about"; renderModal(); return; }
    if (action === "retry-matches") { fetchAllMatches(); return; }
    if (action === "refresh-current-match") {
      activeModal = null;
      if (currentOpenMatchId) fetchMatchCentreData(currentOpenMatchId, { forceFresh: true });
      return;
    }
    if (action === "jump-match-series") {
      const m = allMatches.find(item => String(item.id) === String(currentOpenMatchId));
      if (m) selectedSeriesName = extractSeriesLabel(m);
      activeModal = null;
      seriesTab = "overview";
      navigateTo("series");
      return;
    }
    if (action === "toggle-match-alert") {
      const key = String(currentOpenMatchId || "");
      const favs = getFavouritesState();
      const idx = favs.matches.indexOf(key);
      if (idx >= 0) favs.matches.splice(idx, 1);
      else favs.matches.push(key);
      saveFavouritesState(favs);
      renderApp();
      return;
    }
    if (action === "load-more-overs") {
      commentaryVisibleOversLimit += 6;
      renderApp();
      return;
    }
  }

  // Primary & Subview Navigation
  const navEl = target.closest("[data-nav]");
  if (navEl) {
    const dest = navEl.dataset.nav;
    const isRoot = ["home", "matches", "series", "news", "more"].includes(dest);
    navigateTo(dest, { pushHistory: !isRoot });
    return;
  }

  // Jump from Home to Matches tab
  const jumpMatches = target.closest("[data-jump-matches]");
  if (jumpMatches) {
    matchesTab = jumpMatches.dataset.jumpMatches || "live";
    navigateTo("matches", { pushHistory: false });
    return;
  }

  // Tab switches
  const homeTabBtn = target.closest("[data-home-tab]");
  if (homeTabBtn) { homeTab = homeTabBtn.dataset.homeTab; renderApp(); return; }

  const matchesTabBtn = target.closest("[data-matches-tab]");
  if (matchesTabBtn) { matchesTab = matchesTabBtn.dataset.matchesTab; renderApp(); return; }

  const seriesTabBtn = target.closest("[data-series-tab]");
  if (seriesTabBtn) { seriesTab = seriesTabBtn.dataset.seriesTab; renderApp(); return; }

  const seriesSelectBtn = target.closest("[data-select-series]");
  if (seriesSelectBtn) {
    selectedSeriesName = seriesSelectBtn.dataset.selectSeries;
    activeModal = null;
    renderApp();
    return;
  }

  const seriesMatchFilterBtn = target.closest("[data-series-match-filter]");
  if (seriesMatchFilterBtn) { seriesMatchesFilter = seriesMatchFilterBtn.dataset.seriesMatchFilter; renderApp(); return; }

  const seriesStatsBtn = target.closest("[data-series-stats-mode]");
  if (seriesStatsBtn) { seriesStatsMode = seriesStatsBtn.dataset.seriesStatsMode; renderApp(); return; }

  const newsChipBtn = target.closest("[data-news-chip]");
  if (newsChipBtn) { newsChip = newsChipBtn.dataset.newsChip; renderApp(); return; }

  const toggleSeriesGroupBtn = target.closest("[data-toggle-series]");
  if (toggleSeriesGroupBtn) {
    const key = toggleSeriesGroupBtn.dataset.toggleSeries;
    if (collapsedSeriesGroups.has(key)) collapsedSeriesGroups.delete(key);
    else collapsedSeriesGroups.add(key);
    renderApp();
    return;
  }

  // Match Centre Tabs & Controls
  const mcTabBtn = target.closest("[data-mc-tab]");
  if (mcTabBtn) {
    currentMatchCentreTab = mcTabBtn.dataset.mcTab;
    lastMatchCentreScrollRenderSig = "";
    renderApp();
    return;
  }

  const scInnBtn = target.closest("[data-sc-innings]");
  if (scInnBtn) { currentScorecardInningsIdx = Number(scInnBtn.dataset.scInnings || 0); renderApp(); return; }

  const infoTeamBtn = target.closest("[data-info-team]");
  if (infoTeamBtn) { currentInfoTeamIdx = Number(infoTeamBtn.dataset.infoTeam || 0); renderApp(); return; }

  const commFilterBtn = target.closest("[data-comm-filter]");
  if (commFilterBtn) { commentaryFilter = commFilterBtn.dataset.commFilter; renderApp(); return; }

  const voteBtn = target.closest("[data-vote-team]");
  if (voteBtn && currentOpenMatchId) {
    const idx = Number(voteBtn.dataset.voteTeam || 0);
    const match = allMatches.find(m => String(m.id) === String(currentOpenMatchId)) || {};
    const teams = Array.isArray(match.teams) ? match.teams : [];
    const details = Array.isArray(match.team_details) ? match.team_details : [];
    const id = resolveTeamIdentity(teams[idx] || details[idx]?.name || `Team ${idx + 1}`, details[idx] || {});
    saveLocalMatchVote(currentOpenMatchId, { teamKey: id.key, shortName: id.shortName, fullName: id.displayName });
    renderApp();
    return;
  }

  // More Subviews Controls
  const playerRoleBtn = target.closest("[data-player-role]");
  if (playerRoleBtn) { playersRoleChip = playerRoleBtn.dataset.playerRole; renderApp(); return; }

  const playerTabBtn = target.closest("[data-player-tab]");
  if (playerTabBtn) { playerProfileTab = playerTabBtn.dataset.playerTab; renderApp(); return; }

  const playerFormatBtn = target.closest("[data-player-format]");
  if (playerFormatBtn) { playerProfileFormat = playerFormatBtn.dataset.playerFormat; renderApp(); return; }

  const teamsSegBtn = target.closest("[data-teams-seg]");
  if (teamsSegBtn) { teamsSegment = teamsSegBtn.dataset.teamsSeg; renderApp(); return; }

  const teamTabBtn = target.closest("[data-team-tab]");
  if (teamTabBtn) { teamProfileTab = teamTabBtn.dataset.teamTab; renderApp(); return; }

  const rankGenderBtn = target.closest("[data-rank-gender]");
  if (rankGenderBtn) { rankingsGender = rankGenderBtn.dataset.rankGender; renderApp(); return; }

  const rankFormatBtn = target.closest("[data-rank-format]");
  if (rankFormatBtn) { rankingsFormat = rankFormatBtn.dataset.rankFormat; renderApp(); return; }

  const rankCatBtn = target.closest("[data-rank-cat]");
  if (rankCatBtn) { rankingsCategory = rankCatBtn.dataset.rankCat; renderApp(); return; }

  const recCatBtn = target.closest("[data-rec-cat]");
  if (recCatBtn) { recordsCategory = recCatBtn.dataset.recCat; renderApp(); return; }

  const recFormatBtn = target.closest("[data-rec-format]");
  if (recFormatBtn) { recordsFormat = recFormatBtn.dataset.recFormat; renderApp(); return; }

  const favTabBtn = target.closest("[data-fav-tab]");
  if (favTabBtn) { favouritesTab = favTabBtn.dataset.favTab; renderApp(); return; }

  const themeBtn = target.closest("[data-set-theme]");
  if (themeBtn) {
    const s = getSettingsState();
    s.theme = themeBtn.dataset.setTheme;
    saveSettingsState(s);
    renderApp();
    return;
  }

  const langBtn = target.closest("[data-set-lang]");
  if (langBtn) {
    const s = getSettingsState();
    s.language = langBtn.dataset.setLang;
    saveSettingsState(s);
    renderApp();
    return;
  }

  // Open Match / Team / Player
  const openMatchEl = target.closest("[data-open-match]");
  if (openMatchEl) {
    openMatch(openMatchEl.dataset.openMatch);
    return;
  }

  const openTeamEl = target.closest("[data-open-team]");
  if (openTeamEl) {
    selectedTeamKey = openTeamEl.dataset.openTeam;
    teamProfileTab = "overview";
    navigateTo("moreTeamProfile");
    return;
  }

  const openPlayerEl = target.closest("[data-open-player]");
  if (openPlayerEl && openPlayerEl.dataset.openPlayer) {
    selectedPlayerKey = openPlayerEl.dataset.openPlayer;
    playerProfileTab = "overview";
    navigateTo("morePlayerProfile");
    return;
  }
});

document.addEventListener("input", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.id === "cpTopSearchInput") {
    topSearchQuery = input.value;
    renderApp();
  } else if (input.id === "playersSearchInput") {
    playersSearchQuery = input.value;
    renderApp();
  } else if (input.id === "teamsSearchInput") {
    teamsSearchQuery = input.value;
    renderApp();
  }
});

document.addEventListener("change", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const key = input.dataset.settingToggle;
  if (key) {
    const s = getSettingsState();
    s[key] = Boolean(input.checked);
    saveSettingsState(s);
    renderApp();
  }
});

// ===== INITIALIZATION =====
applyThemePreference(getSettingsState().theme);
renderApp();
fetchAllMatches();

listRefreshTimer = setInterval(() => {
  if (!document.hidden && currentView !== "matchCentre") {
    fetchAllMatches({ silent: true });
  }
}, 30000);
