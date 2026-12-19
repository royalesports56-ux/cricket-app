/* Wicketly Admin Control Center — Prototype Dataset & State Store
 * All records in this file are SAMPLE / PROTOTYPE DATA only.
 * No production Cloudflare Worker, D1 database, or API credentials exist here.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "wicketly_admin_prototype_v1";

  function minsAgoIso(mins) {
    return new Date(Date.now() - mins * 60 * 1000).toISOString();
  }
  function daysAgoIso(days) {
    return new Date(Date.now() - days * 86400 * 1000).toISOString();
  }

  function createSeedState() {
    return {
      isPrototype: true,
      session: null,
      settings: {
        maxHighPrioritySlots: 4,
        defaultPriority: "NORMAL",
        autoRemovePriorityOnFinish: true,
        frequencies: {
          HIGH: 5,
          NORMAL: 20,
          LOW: 60,
          PAUSED: 0
        },
        cache: {
          liveMatchesTtlSec: 4,
          matchScoreTtlSec: 2,
          commentaryTtlSec: 2,
          seriesTtlSec: 300,
          staleIfErrorSec: 600
        },
        visibilityRules: {
          showAllLiveMatches: false,
          selectedTournamentsOnly: false,
          selectedSeriesOnly: false,
          allowedTournaments: ["ICC Test Series", "IPL 2026", "T20 International"],
          allowedSeriesIds: ["ser-ind-aus", "ser-bbl-26", "ser-eng-sa"],
          hideFinishedAfterDays: 3,
          hideFinishedEnabled: true,
          defaultMatchVisibility: true
        },
        maintenanceMode: false,
        maintenanceMessage: "Scheduled maintenance is in progress. Live scores will resume shortly.",
        features: {
          animatedPitchView: true,
          ballByBallCommentary: true,
          pushNotifications: true,
          playerProfiles: true,
          seriesPointsTable: true
        },
        appVersion: "2.4.0",
        minSupportedVersion: "2.1.0"
      },

      collector: {
        status: "running", // "running" | "paused" | "stopped"
        lastRunAt: minsAgoIso(0.4),
        lastSuccessAt: minsAgoIso(0.4),
        lastErrorAt: minsAgoIso(27),
        lastErrorMessage: "Upstream 502 on /matches/88419/commentary (retry 1/2 recovered via stale cache)",
        baseFrequencySec: 15,
        totalRunsToday: 2841,
        failedRunsToday: 14,
        queueDepth: 3
      },

      series: [
        {
          id: "ser-ind-aus",
          name: "Border-Gavaskar Test Series",
          tournament: "ICC Test Series",
          format: "TEST",
          season: "2026–27",
          startDate: "2026-12-04",
          endDate: "2027-01-08",
          visibleInApp: true,
          matchesCount: 5,
          liveCount: 1,
          scheduleNote: "5 Tests · Perth, Adelaide, Brisbane, Melbourne, Sydney",
          pointsTable: [
            { pos: 1, team: "IND", played: 2, won: 1, lost: 0, draw: 1, pts: 16, nrr: "+0.62" },
            { pos: 2, team: "AUS", played: 2, won: 0, lost: 1, draw: 1, pts: 4, nrr: "-0.62" }
          ]
        },
        {
          id: "ser-eng-sa",
          name: "South Africa Tour of England (T20I)",
          tournament: "T20 International",
          format: "T20I",
          season: "2026",
          startDate: "2026-12-16",
          endDate: "2026-12-26",
          visibleInApp: true,
          matchesCount: 3,
          liveCount: 1,
          scheduleNote: "3 T20Is · Lord's, Old Trafford, Trent Bridge",
          pointsTable: [
            { pos: 1, team: "ENG", played: 1, won: 1, lost: 0, draw: 0, pts: 2, nrr: "+1.18" },
            { pos: 2, team: "RSA", played: 1, won: 0, lost: 1, draw: 0, pts: 0, nrr: "-1.18" }
          ]
        },
        {
          id: "ser-bbl-26",
          name: "Big Bash League 2026–27",
          tournament: "Domestic T20",
          format: "T20",
          season: "2026–27",
          startDate: "2026-12-12",
          endDate: "2027-01-24",
          visibleInApp: true,
          matchesCount: 4,
          liveCount: 1,
          scheduleNote: "Group stage · Sample subset shown",
          pointsTable: [
            { pos: 1, team: "STA", played: 3, won: 3, lost: 0, draw: 0, pts: 6, nrr: "+1.44" },
            { pos: 2, team: "SIX", played: 3, won: 2, lost: 1, draw: 0, pts: 4, nrr: "+0.51" },
            { pos: 3, team: "THU", played: 3, won: 1, lost: 2, draw: 0, pts: 2, nrr: "-0.38" },
            { pos: 4, team: "SCO", played: 3, won: 0, lost: 3, draw: 0, pts: 0, nrr: "-1.56" }
          ]
        },
        {
          id: "ser-pak-nz",
          name: "New Zealand Tour of Pakistan (ODI)",
          tournament: "ODI Bilateral",
          format: "ODI",
          season: "2026",
          startDate: "2026-12-10",
          endDate: "2026-12-22",
          visibleInApp: false,
          matchesCount: 3,
          liveCount: 1,
          scheduleNote: "3 ODIs · Karachi, Lahore, Rawalpindi",
          pointsTable: [
            { pos: 1, team: "NZ", played: 2, won: 1, lost: 1, draw: 0, pts: 2, nrr: "+0.14" },
            { pos: 2, team: "PAK", played: 2, won: 1, lost: 1, draw: 0, pts: 2, nrr: "-0.14" }
          ]
        },
        {
          id: "ser-wpl-q",
          name: "Women's Regional T20 Cup",
          tournament: "Domestic T20",
          format: "T20",
          season: "2026",
          startDate: "2026-12-08",
          endDate: "2026-12-18",
          visibleInApp: true,
          matchesCount: 2,
          liveCount: 0,
          scheduleNote: "Completed regional fixtures",
          pointsTable: []
        }
      ],

      matches: [
        {
          id: "88401",
          title: "IND vs AUS · 3rd Test",
          teamA: { name: "India", short: "IND", color: "#1d4ed8", score: "312/4 (84.2)" },
          teamB: { name: "Australia", short: "AUS", color: "#ca8a04", score: "286 & 0/0" },
          seriesId: "ser-ind-aus",
          seriesName: "Border-Gavaskar Test Series",
          tournament: "ICC Test Series",
          format: "TEST",
          status: "Live",
          statusText: "Day 3 · Session 2 · India lead by 26 runs",
          currentScore: "IND 312/4 (84.2) · AUS 286",
          venue: "The Gabba, Brisbane",
          toss: "Australia won the toss and elected to bat",
          result: "",
          priority: "HIGH",
          visibleInApp: true,
          visibilityOverride: null, // null = follow rules, true/false = manual override
          collectorState: "active", // "active" | "paused" | "error" | "idle"
          lastUpdateAt: minsAgoIso(0.3),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false,
          scoreboard: {
            innings: "IND 1st Innings",
            runs: 312,
            wickets: 4,
            overs: "84.2",
            crr: "3.70",
            rrr: "—",
            target: "—",
            recentOvers: ["1", "0", "4", "0", "1", "0", "2", "0", "0", "4", "1", "0"],
            batters: [
              { name: "R. Sharma (Sample)", runs: 88, balls: 141, fours: 11, sixes: 1, sr: "62.4", striker: true },
              { name: "R. Pant (Sample)", runs: 54, balls: 67, fours: 6, sixes: 2, sr: "80.6", striker: false }
            ],
            bowler: { name: "P. Cummins (Sample)", overs: "19.2", maidens: 4, runs: 64, wickets: 2, econ: "3.31" },
            commentary: [
              { ov: "84.2", text: "Sample feed · Full on off stump, pushed firmly toward mid-off for no run." },
              { ov: "84.1", text: "Sample feed · Back of a length outside off, steered past backward point for a single." },
              { ov: "83.6", text: "Sample feed · Good length delivery, defended neatly off the front foot." }
            ]
          }
        },
        {
          id: "88407",
          title: "ENG vs RSA · 2nd T20I",
          teamA: { name: "England", short: "ENG", color: "#0f172a", score: "148/3 (15.4)" },
          teamB: { name: "South Africa", short: "RSA", color: "#15803d", score: "Yet to bat" },
          seriesId: "ser-eng-sa",
          seriesName: "South Africa Tour of England (T20I)",
          tournament: "T20 International",
          format: "T20I",
          status: "Live",
          statusText: "In Progress · 15.4 overs",
          currentScore: "ENG 148/3 (15.4)",
          venue: "Old Trafford, Manchester",
          toss: "England won the toss and elected to bat",
          result: "",
          priority: "HIGH",
          visibleInApp: true,
          visibilityOverride: true,
          collectorState: "active",
          lastUpdateAt: minsAgoIso(0.2),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false,
          scoreboard: {
            innings: "ENG 1st Innings",
            runs: 148,
            wickets: 3,
            overs: "15.4",
            crr: "9.45",
            rrr: "—",
            target: "—",
            recentOvers: ["1", "6", "1", "4", "W", "1", "0", "2", "1", "4"],
            batters: [
              { name: "H. Brook (Sample)", runs: 46, balls: 27, fours: 4, sixes: 2, sr: "170.4", striker: true },
              { name: "L. Livingstone (Sample)", runs: 14, balls: 8, fours: 1, sixes: 1, sr: "175.0", striker: false }
            ],
            bowler: { name: "M. Jansen (Sample)", overs: "3.4", maidens: 0, runs: 36, wickets: 1, econ: "9.82" },
            commentary: [
              { ov: "15.4", text: "Sample feed · Drives wide of cover for a comfortable single." },
              { ov: "15.3", text: "Sample feed · SIX! Pulled cleanly over deep square leg." },
              { ov: "15.2", text: "Sample feed · Yorker on middle, dug out to long-on for 1." }
            ]
          }
        },
        {
          id: "88412",
          title: "SIX vs THU · Match 11",
          teamA: { name: "Sydney Sixers", short: "SIX", color: "#be123c", score: "162/6 (20.0)" },
          teamB: { name: "Sydney Thunder", short: "THU", color: "#4d7c0f", score: "91/2 (11.2)" },
          seriesId: "ser-bbl-26",
          seriesName: "Big Bash League 2026–27",
          tournament: "Domestic T20",
          format: "T20",
          status: "Live",
          statusText: "THU need 72 runs in 52 balls",
          currentScore: "THU 91/2 (11.2) · Target 163",
          venue: "SCG, Sydney",
          toss: "Sydney Thunder won the toss and elected to bowl",
          result: "",
          priority: "HIGH",
          visibleInApp: false, // Intentionally hidden while still HIGH priority!
          visibilityOverride: false,
          collectorState: "active",
          lastUpdateAt: minsAgoIso(1.1),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false,
          scoreboard: {
            innings: "THU 2nd Innings",
            runs: 91,
            wickets: 2,
            overs: "11.2",
            crr: "8.03",
            rrr: "8.31",
            target: "163",
            recentOvers: ["1", "0", "4", "1", "WD", "2", "1", "1"],
            batters: [
              { name: "D. Warner (Sample)", runs: 41, balls: 29, fours: 5, sixes: 1, sr: "141.4", striker: true },
              { name: "C. Bancroft (Sample)", runs: 19, balls: 17, fours: 1, sixes: 0, sr: "111.8", striker: false }
            ],
            bowler: { name: "B. Dwarshuis (Sample)", overs: "2.2", maidens: 0, runs: 21, wickets: 1, econ: "9.00" },
            commentary: [
              { ov: "11.2", text: "Sample feed · Guided past extra-cover for a brace." },
              { ov: "11.1", text: "Sample feed · Wide outside off stump, umpire signals WD." }
            ]
          }
        },
        {
          id: "88419",
          title: "PAK vs NZ · 3rd ODI",
          teamA: { name: "Pakistan", short: "PAK", color: "#166534", score: "241/7 (44.0)" },
          teamB: { name: "New Zealand", short: "NZ", color: "#1e293b", score: "Yet to bat" },
          seriesId: "ser-pak-nz",
          seriesName: "New Zealand Tour of Pakistan (ODI)",
          tournament: "ODI Bilateral",
          format: "ODI",
          status: "Live",
          statusText: "Delayed · Stale feed alert (12m since update)",
          currentScore: "PAK 241/7 (44.0)",
          venue: "Rawalpindi Cricket Stadium",
          toss: "Pakistan won the toss and elected to bat",
          result: "",
          priority: "NORMAL",
          visibleInApp: false,
          visibilityOverride: null,
          collectorState: "error",
          lastUpdateAt: minsAgoIso(12.4),
          finishedDaysAgo: null,
          stale: true,
          commentaryMissing: true,
          statusAnomaly: false,
          scoreboard: {
            innings: "PAK 1st Innings",
            runs: 241,
            wickets: 7,
            overs: "44.0",
            crr: "5.48",
            rrr: "—",
            target: "—",
            recentOvers: ["0", "1", "0", "0", "W", "1"],
            batters: [
              { name: "S. Salman (Sample)", runs: 37, balls: 42, fours: 3, sixes: 0, sr: "88.1", striker: true },
              { name: "S. Afridi (Sample)", runs: 6, balls: 9, fours: 1, sixes: 0, sr: "66.7", striker: false }
            ],
            bowler: { name: "M. Henry (Sample)", overs: "9.0", maidens: 1, runs: 44, wickets: 3, econ: "4.89" },
            commentary: []
          }
        },
        {
          id: "88424",
          title: "STA vs SCO · Match 12",
          teamA: { name: "Melbourne Stars", short: "STA", color: "#047857", score: "Yet to start" },
          teamB: { name: "Perth Scorchers", short: "SCO", color: "#c2410c", score: "Yet to start" },
          seriesId: "ser-bbl-26",
          seriesName: "Big Bash League 2026–27",
          tournament: "Domestic T20",
          format: "T20",
          status: "Live",
          statusText: "Toss complete · First ball pending",
          currentScore: "STA vs SCO · 0.0 ov",
          venue: "MCG, Melbourne",
          toss: "Melbourne Stars won the toss and elected to bowl",
          result: "",
          priority: "LOW",
          visibleInApp: true, // Intentionally LOW priority while VISIBLE!
          visibilityOverride: true,
          collectorState: "active",
          lastUpdateAt: minsAgoIso(2.1),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: true,
          scoreboard: {
            innings: "Pre-match",
            runs: 0,
            wickets: 0,
            overs: "0.0",
            crr: "0.00",
            rrr: "—",
            target: "—",
            recentOvers: [],
            batters: [],
            bowler: null,
            commentary: []
          }
        },
        {
          id: "88431",
          title: "IND vs AUS · 4th Test",
          teamA: { name: "India", short: "IND", color: "#1d4ed8", score: "—" },
          teamB: { name: "Australia", short: "AUS", color: "#ca8a04", score: "—" },
          seriesId: "ser-ind-aus",
          seriesName: "Border-Gavaskar Test Series",
          tournament: "ICC Test Series",
          format: "TEST",
          status: "Upcoming",
          statusText: "Starts Dec 26 · 05:00 local",
          currentScore: "Scheduled",
          venue: "MCG, Melbourne",
          toss: "Not available yet",
          result: "",
          priority: "HIGH",
          visibleInApp: true,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: minsAgoIso(18),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88435",
          title: "ENG vs RSA · 3rd T20I",
          teamA: { name: "England", short: "ENG", color: "#0f172a", score: "—" },
          teamB: { name: "South Africa", short: "RSA", color: "#15803d", score: "—" },
          seriesId: "ser-eng-sa",
          seriesName: "South Africa Tour of England (T20I)",
          tournament: "T20 International",
          format: "T20I",
          status: "Upcoming",
          statusText: "Starts Dec 21 · 18:30 local",
          currentScore: "Scheduled",
          venue: "Trent Bridge, Nottingham",
          toss: "Not available yet",
          result: "",
          priority: "NORMAL",
          visibleInApp: true,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: minsAgoIso(32),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88440",
          title: "THU vs STA · Match 14",
          teamA: { name: "Sydney Thunder", short: "THU", color: "#4d7c0f", score: "—" },
          teamB: { name: "Melbourne Stars", short: "STA", color: "#047857", score: "—" },
          seriesId: "ser-bbl-26",
          seriesName: "Big Bash League 2026–27",
          tournament: "Domestic T20",
          format: "T20",
          status: "Upcoming",
          statusText: "Starts Dec 23 · 19:15 local",
          currentScore: "Scheduled",
          venue: "ENGIE Stadium, Sydney",
          toss: "Not available yet",
          result: "",
          priority: "PAUSED",
          visibleInApp: true, // Intentionally PAUSED while still VISIBLE!
          visibilityOverride: true,
          collectorState: "paused",
          lastUpdateAt: minsAgoIso(74),
          finishedDaysAgo: null,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88390",
          title: "IND vs AUS · 2nd Test",
          teamA: { name: "India", short: "IND", color: "#1d4ed8", score: "418 & 204/3" },
          teamB: { name: "Australia", short: "AUS", color: "#ca8a04", score: "290 & 256" },
          seriesId: "ser-ind-aus",
          seriesName: "Border-Gavaskar Test Series",
          tournament: "ICC Test Series",
          format: "TEST",
          status: "Finished",
          statusText: "India won by 76 runs",
          currentScore: "IND won by 76 runs",
          venue: "Adelaide Oval",
          toss: "India won the toss and elected to bat",
          result: "India won by 76 runs",
          priority: "LOW",
          visibleInApp: true,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: daysAgoIso(1),
          finishedDaysAgo: 1,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88378",
          title: "ENG vs RSA · 1st T20I",
          teamA: { name: "England", short: "ENG", color: "#0f172a", score: "194/5 (20.0)" },
          teamB: { name: "South Africa", short: "RSA", color: "#15803d", score: "170/8 (20.0)" },
          seriesId: "ser-eng-sa",
          seriesName: "South Africa Tour of England (T20I)",
          tournament: "T20 International",
          format: "T20I",
          status: "Finished",
          statusText: "England won by 24 runs",
          currentScore: "ENG won by 24 runs",
          venue: "Lord's, London",
          toss: "South Africa won the toss and elected to bowl",
          result: "England won by 24 runs",
          priority: "LOW",
          visibleInApp: true,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: daysAgoIso(2),
          finishedDaysAgo: 2,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88352",
          title: "PAK vs NZ · 1st ODI",
          teamA: { name: "Pakistan", short: "PAK", color: "#166534", score: "268/9 (50.0)" },
          teamB: { name: "New Zealand", short: "NZ", color: "#1e293b", score: "269/6 (48.3)" },
          seriesId: "ser-pak-nz",
          seriesName: "New Zealand Tour of Pakistan (ODI)",
          tournament: "ODI Bilateral",
          format: "ODI",
          status: "Finished",
          statusText: "New Zealand won by 4 wickets",
          currentScore: "NZ won by 4 wkts",
          venue: "National Stadium, Karachi",
          toss: "Pakistan won the toss and elected to bat",
          result: "New Zealand won by 4 wickets",
          priority: "LOW",
          visibleInApp: false,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: daysAgoIso(5),
          finishedDaysAgo: 5,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        },
        {
          id: "88311",
          title: "WRC Final · Northern vs Coastal",
          teamA: { name: "Northern XI", short: "NOR", color: "#334155", score: "139/7 (20.0)" },
          teamB: { name: "Coastal XI", short: "COA", color: "#0369a1", score: "140/5 (18.4)" },
          seriesId: "ser-wpl-q",
          seriesName: "Women's Regional T20 Cup",
          tournament: "Domestic T20",
          format: "T20",
          status: "Finished",
          statusText: "Coastal XI won by 5 wickets",
          currentScore: "COA won by 5 wkts",
          venue: "Basin Reserve",
          toss: "Coastal XI won the toss and elected to bowl",
          result: "Coastal XI won by 5 wickets",
          priority: "PAUSED",
          visibleInApp: false,
          visibilityOverride: null,
          collectorState: "idle",
          lastUpdateAt: daysAgoIso(7),
          finishedDaysAgo: 7,
          stale: false,
          commentaryMissing: false,
          statusAnomaly: false
        }
      ],

      teams: [
        { id: "tm-ind", name: "India", shortName: "IND", category: "International", color: "#1d4ed8", logoUrl: null, country: "India", dataSource: "Sample" },
        { id: "tm-aus", name: "Australia", shortName: "AUS", category: "International", color: "#ca8a04", logoUrl: null, country: "Australia", dataSource: "Sample" },
        { id: "tm-eng", name: "England", shortName: "ENG", category: "International", color: "#0f172a", logoUrl: null, country: "United Kingdom", dataSource: "Sample" },
        { id: "tm-rsa", name: "South Africa", shortName: "RSA", category: "International", color: "#15803d", logoUrl: null, country: "South Africa", dataSource: "Sample" },
        { id: "tm-pak", name: "Pakistan", shortName: "PAK", category: "International", color: "#166534", logoUrl: null, country: "Pakistan", dataSource: "Sample" },
        { id: "tm-nz", name: "New Zealand", shortName: "NZ", category: "International", color: "#1e293b", logoUrl: null, country: "New Zealand", dataSource: "Sample" },
        { id: "tm-six", name: "Sydney Sixers", shortName: "SIX", category: "Domestic T20", color: "#be123c", logoUrl: null, country: "Australia", dataSource: "Sample" },
        { id: "tm-thu", name: "Sydney Thunder", shortName: "THU", category: "Domestic T20", color: "#4d7c0f", logoUrl: null, country: "Australia", dataSource: "Sample" },
        { id: "tm-sta", name: "Melbourne Stars", shortName: "STA", category: "Domestic T20", color: "#047857", logoUrl: null, country: "Australia", dataSource: "Sample" },
        { id: "tm-sco", name: "Perth Scorchers", shortName: "SCO", category: "Domestic T20", color: "#c2410c", logoUrl: null, country: "Australia", dataSource: "Sample" }
      ],

      players: [
        { id: "pl-101", name: "R. Sharma", team: "India", role: "Batter", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-102", name: "R. Pant", team: "India", role: "Wicketkeeper", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-103", name: "P. Cummins", team: "Australia", role: "Bowler", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-104", name: "H. Brook", team: "England", role: "Batter", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-105", name: "L. Livingstone", team: "England", role: "All-rounder", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-106", name: "M. Jansen", team: "South Africa", role: "All-rounder", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-107", name: "D. Warner", team: "Sydney Thunder", role: "Batter", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-108", name: "B. Dwarshuis", team: "Sydney Sixers", role: "Bowler", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-109", name: "M. Henry", team: "New Zealand", role: "Bowler", imageUrl: null, status: "Sample profile · Photo not supplied" },
        { id: "pl-110", name: "S. Afridi", team: "Pakistan", role: "Bowler", imageUrl: null, status: "Sample profile · Photo not supplied" }
      ],

      apiEndpoints: [
        { id: "ep-health", path: "/health", method: "GET", health: "Healthy", avgMs: 28, successRate: 99.98, requests24h: 4120, cacheTtlSec: 0, timeoutMs: 3000, retries: 1, lastCheckedAt: minsAgoIso(0.5) },
        { id: "ep-live", path: "/live-matches", method: "GET", health: "Healthy", avgMs: 142, successRate: 99.64, requests24h: 28410, cacheTtlSec: 4, timeoutMs: 8000, retries: 2, lastCheckedAt: minsAgoIso(0.3) },
        { id: "ep-match-live", path: "/matches/:id/live", method: "GET", health: "Healthy", avgMs: 186, successRate: 99.12, requests24h: 41820, cacheTtlSec: 2, timeoutMs: 10000, retries: 2, lastCheckedAt: minsAgoIso(0.2) },
        { id: "ep-match-score", path: "/matches/:id/score", method: "GET", health: "Degraded", avgMs: 412, successRate: 97.45, requests24h: 19340, cacheTtlSec: 2, timeoutMs: 10000, retries: 2, lastCheckedAt: minsAgoIso(1.4) },
        { id: "ep-match-comm", path: "/matches/:id/commentary", method: "GET", health: "Degraded", avgMs: 538, successRate: 96.81, requests24h: 36910, cacheTtlSec: 2, timeoutMs: 12000, retries: 2, lastCheckedAt: minsAgoIso(0.9) }
      ],

      apiErrorLogs: [
        { id: "err-1", at: minsAgoIso(12), endpoint: "/matches/88419/commentary", status: 502, message: "Upstream bad gateway; served stale cache fallback.", matchId: "88419" },
        { id: "err-2", at: minsAgoIso(27), endpoint: "/matches/88419/score", status: 504, message: "Upstream request timed out after 10000ms.", matchId: "88419" },
        { id: "err-3", at: minsAgoIso(68), endpoint: "/matches/88412/live", status: 429, message: "Rate limit throttle encountered; backoff retried after 400ms.", matchId: "88412" },
        { id: "err-4", at: minsAgoIso(192), endpoint: "/live-matches", status: 503, message: "Temporary upstream maintenance window (recovered in 14s).", matchId: "—" }
      ],

      cloudflare: {
        workerHealth: "Healthy (Sample)",
        workerRequestsToday: 130600,
        workerDailyLimit: 250000,
        workerRequestsMonth: 2840000,
        workerMonthlyLimit: 5000000,
        d1RowsReadToday: 412800,
        d1RowsWrittenToday: 38400,
        d1SizeMb: 148.6,
        d1LimitMb: 512,
        cacheHitRate: 84.2,
        cacheMissRate: 15.8,
        errorRate: 0.64,
        warningThresholdPct: 75,
        criticalThresholdPct: 90,
        cronHistory: [
          { id: "cr-1", schedule: "*/1 * * * *", task: "high-priority-poll", status: "Success", durationMs: 382, at: minsAgoIso(0.4) },
          { id: "cr-2", schedule: "*/2 * * * *", task: "normal-priority-poll", status: "Success", durationMs: 614, at: minsAgoIso(1.6) },
          { id: "cr-3", schedule: "*/5 * * * *", task: "series-index-sync", status: "Success", durationMs: 928, at: minsAgoIso(4.8) },
          { id: "cr-4", schedule: "*/1 * * * *", task: "high-priority-poll", status: "Warning", durationMs: 1480, at: minsAgoIso(12.2) },
          { id: "cr-5", schedule: "0 * * * *", task: "d1-visibility-prune", status: "Success", durationMs: 210, at: minsAgoIso(39) }
        ]
      },

      charts: {
        dailyApiUsage: [
          { label: "Mon", value: 94200 },
          { label: "Tue", value: 108400 },
          { label: "Wed", value: 102900 },
          { label: "Thu", value: 118500 },
          { label: "Fri", value: 142300 },
          { label: "Sat", value: 168900 },
          { label: "Sun", value: 130600 }
        ],
        cloudResourceUsage: [
          { label: "W1", workerPct: 41, d1Pct: 24 },
          { label: "W2", workerPct: 49, d1Pct: 28 },
          { label: "W3", workerPct: 58, d1Pct: 33 },
          { label: "W4", workerPct: 52, d1Pct: 29 }
        ],
        collectorActivity: [
          { label: "00h", ok: 96, fail: 1 },
          { label: "04h", ok: 92, fail: 0 },
          { label: "08h", ok: 118, fail: 2 },
          { label: "12h", ok: 148, fail: 4 },
          { label: "16h", ok: 162, fail: 3 },
          { label: "20h", ok: 136, fail: 4 }
        ],
        liveMatchActivity: [
          { label: "08h", value: 2 },
          { label: "10h", value: 3 },
          { label: "12h", value: 5 },
          { label: "14h", value: 6 },
          { label: "16h", value: 5 },
          { label: "18h", value: 4 },
          { label: "20h", value: 5 }
        ]
      },

      alerts: [
        {
          id: "al-1",
          category: "Stale Score",
          severity: "Critical",
          title: "Match 88419 (PAK vs NZ) score feed is stale",
          desc: "No successful score update in 12 minutes. Commentary payload is also empty on last poll.",
          source: "Data Collector",
          at: minsAgoIso(12),
          read: false
        },
        {
          id: "al-2",
          category: "API Failure",
          severity: "Warning",
          title: "Elevated latency on /matches/:id/commentary",
          desc: "Average response time rose to 538ms with 3.19% error rate in the last 24h sample window.",
          source: "API Management",
          at: minsAgoIso(22),
          read: false
        },
        {
          id: "al-3",
          category: "Match Status Anomaly",
          severity: "Warning",
          title: "Match 88424 marked Live with 0.0 overs",
          desc: "Toss is complete, but match status transitioned to Live before the first legal ball was received.",
          source: "Live Scoreboard",
          at: minsAgoIso(41),
          read: false
        },
        {
          id: "al-4",
          category: "Cloud Usage Warning",
          severity: "Warning",
          title: "Monthly Worker usage at 56.8% of configured budget",
          desc: "Approaching monitoring threshold (75%). Review polling cadence for Low priority fixtures.",
          source: "Cloudflare Monitor",
          at: minsAgoIso(115),
          read: true
        },
        {
          id: "al-5",
          category: "Database Error",
          severity: "Info",
          title: "D1 prune job completed with 0 stale rows skipped",
          desc: "Routine hourly visibility archive job succeeded in 210ms (sample log).",
          source: "Cloudflare Monitor",
          at: minsAgoIso(185),
          read: true
        },
        {
          id: "al-6",
          category: "Collector Failure",
          severity: "Warning",
          title: "Single worker poll retry on match 88412",
          desc: "Received HTTP 429 from upstream; recovered automatically after 400ms backoff.",
          source: "Data Collector",
          at: minsAgoIso(220),
          read: true
        }
      ],

      adminUsers: [
        { id: "usr-1", name: "Platform Owner", email: "owner@admin-prototype.local", role: "Super Admin", status: "Active", lastLoginAt: minsAgoIso(8), mfaEnabled: true },
        { id: "usr-2", name: "Broadcast Ops Lead", email: "ops@admin-prototype.local", role: "Admin", status: "Active", lastLoginAt: minsAgoIso(92), mfaEnabled: true },
        { id: "usr-3", name: "Editorial Manager", email: "editorial@admin-prototype.local", role: "Admin", status: "Active", lastLoginAt: daysAgoIso(2), mfaEnabled: false }
      ],

      permissionsMatrix: [
        { key: "manageVisibility", label: "Toggle Match & Series Visibility", superAdmin: true, admin: true },
        { key: "managePriority", label: "Change Match Collection Priority", superAdmin: true, admin: true },
        { key: "controlCollector", label: "Pause / Stop Data Collector", superAdmin: true, admin: false },
        { key: "manageApiSettings", label: "Edit API Retry / Timeout / TTL", superAdmin: true, admin: false },
        { key: "manageMaintenance", label: "Toggle App Maintenance Mode", superAdmin: true, admin: false },
        { key: "manageAdmins", label: "Manage Admin Users & Permissions", superAdmin: true, admin: false },
        { key: "viewAuditLogs", label: "View Audit Logs", superAdmin: true, admin: true }
      ],

      sessions: [
        { id: "ses-current", user: "Platform Owner", role: "Super Admin", device: "Current Browser (Prototype)", ip: "Local session", startedAt: minsAgoIso(8), current: true },
        { id: "ses-2", user: "Broadcast Ops Lead", role: "Admin", device: "Chrome · Windows (Sample)", ip: "Masked", startedAt: minsAgoIso(92), current: false }
      ],

      auditLogs: [
        { id: "aud-1", at: minsAgoIso(6), actor: "Platform Owner", role: "Super Admin", action: "visibility.override", target: "Match 88412 (SIX vs THU)", detail: "Manually set HIDDEN FROM APP while keeping priority HIGH." },
        { id: "aud-2", at: minsAgoIso(19), actor: "Broadcast Ops Lead", role: "Admin", action: "priority.update", target: "Match 88401 (IND vs AUS)", detail: "Changed priority from NORMAL to HIGH." },
        { id: "aud-3", at: minsAgoIso(47), actor: "Platform Owner", role: "Super Admin", action: "series.visibility", target: "New Zealand Tour of Pakistan (ODI)", detail: "Series visibility set to HIDDEN." },
        { id: "aud-4", at: minsAgoIso(132), actor: "Platform Owner", role: "Super Admin", action: "settings.cache", target: "/live-matches TTL", detail: "Updated cache TTL to 4s (prototype config)." }
      ]
    };
  }

  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.matches) && parsed.settings) {
          return parsed;
        }
      }
    } catch (_err) {
      // Ignore storage read errors in restricted environments
    }
    return createSeedState();
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota errors
    }
  }

  function resetState() {
    const fresh = createSeedState();
    saveState(fresh);
    return fresh;
  }

  /* Computes effective App Visibility independently of collection priority. */
  function computeEffectiveVisibility(match, state) {
    const rules = state.settings.visibilityRules;
    if (typeof match.visibilityOverride === "boolean") {
      return {
        visible: match.visibilityOverride,
        source: "manual",
        reason: match.visibilityOverride ? "Manual override · Visible" : "Manual override · Hidden"
      };
    }

    const series = state.series.find((s) => s.id === match.seriesId);
    if (series && series.visibleInApp === false) {
      return { visible: false, source: "auto-series", reason: "Series hidden" };
    }

    if (rules.hideFinishedEnabled && match.status === "Finished" && match.finishedDaysAgo !== null) {
      if (match.finishedDaysAgo > Number(rules.hideFinishedAfterDays || 0)) {
        return {
          visible: false,
          source: "auto-expired",
          reason: `Finished > ${rules.hideFinishedAfterDays}d ago`
        };
      }
    }

    if (rules.showAllLiveMatches && match.status === "Live") {
      return { visible: true, source: "auto-live", reason: "Auto rule · All live" };
    }

    if (rules.selectedTournamentsOnly && !rules.allowedTournaments.includes(match.tournament)) {
      return { visible: false, source: "auto-tournament", reason: "Tournament not allowed" };
    }

    if (rules.selectedSeriesOnly && !rules.allowedSeriesIds.includes(match.seriesId)) {
      return { visible: false, source: "auto-series", reason: "Series not in allowlist" };
    }

    return {
      visible: Boolean(match.visibleInApp ?? rules.defaultMatchVisibility),
      source: "default",
      reason: "Default visibility rule"
    };
  }

  function getMatchStats(state) {
    const matches = state.matches;
    let live = 0;
    let upcoming = 0;
    let finished = 0;
    let highPriority = 0;
    let visibleCount = 0;
    let hiddenCount = 0;
    let activeCollecting = 0;
    let staleCount = 0;

    matches.forEach((m) => {
      if (m.status === "Live") live++;
      else if (m.status === "Upcoming") upcoming++;
      else if (m.status === "Finished") finished++;
      if (m.priority === "HIGH") highPriority++;
      if (m.collectorState === "active") activeCollecting++;
      if (m.stale) staleCount++;
      const eff = computeEffectiveVisibility(m, state);
      if (eff.visible) visibleCount++;
      else hiddenCount++;
    });

    return {
      total: matches.length,
      live,
      upcoming,
      finished,
      highPriority,
      visibleCount,
      hiddenCount,
      activeCollecting,
      staleCount
    };
  }

  function formatRelativeTime(iso) {
    if (!iso) return "—";
    const diffMs = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diffMs)) return "—";
    const secs = Math.max(0, Math.floor(diffMs / 1000));
    if (secs < 60) return `${secs}s ago`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function formatClock(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }).format(new Date(iso));
    } catch (_err) {
      return String(iso).slice(0, 16);
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.AdminData = {
    STORAGE_KEY,
    createSeedState,
    loadState,
    saveState,
    resetState,
    clone,
    computeEffectiveVisibility,
    getMatchStats,
    formatRelativeTime,
    formatClock,
    escapeHtml
  };
})(window);
