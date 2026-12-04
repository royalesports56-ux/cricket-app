# Project memory

## Product intent & audience

- **Sportzy**: cricket app showing live cricket matches to end users; runs in the Bolt preview environment. Core screens: matches list + Match Centre (per-match detail).

## Brand personality & voice

- Pragmatic, utility-focused product; plain failure copy ("Unable to load matches right now. Please check your connection and try again.").
- User cares about UI polish and strict adherence to agreed reference designs; explicit "do not redesign other parts of the app" instruction.

## Visual design & UX direction

- **Match Centre**: header, back button, team info, tabs (Live, Info, Commentary, Points Table) — established, must remain unchanged.
- **Scorecard tab** (implemented):
  - Innings selector pills: real team short code + score + overs (e.g. "NL 168-3 (15.0)"). Selected: blue bg/white text; unselected: white bg/dark text. Switching re-renders content; selection must persist across poll refreshes.
  - Batting table columns: Batter | R | B | 4s | 6s | SR; dismissal info in smaller grey text under batter name; not-out batters explicitly marked; compact rows with subtle separators.
  - Extras row and Did Not Bat section render only when feed supplies data (no fabricated stats).
  - Not-started innings: centered "Inning has not started yet." message with sub-line.
- Preferred pattern: empty/missing-data states render nothing rather than placeholder/mock data.
- **Anti-flicker rule (learned)**: never replace identical DOM on polling ticks — restarting CSS transitions/repaints causes visible blinking. Use per-section data-signature guards so unchanged data writes nothing; brief single refresh when data genuinely changes is acceptable.

## Decisions, constraints & rationale

- Architecture: frontend calls same-origin `/live-matches` (localhost:3000 dev); Express `server.js` proxies to upstream `https://cricket-api-jma4.onrender.com/live-matches`. `UPSTREAM_TIMEOUT_MS = 15000` → 504 on timeout shown as generic connection error.
- Upstream is Render free tier → cold starts after inactivity (can exceed 15s); warm responses <1s. Response shape `{ code: 200, data: { matches: [...] } }`.
- User workflow preference: diagnosis-first; no file changes until approved; smallest safe fix; preserve polling, caching, dedup, proxy logic.
- **Live feed limitation (verified)**: API has real per-batter stats and innings scores, but no extras breakdown, no did-not-bat list, and only the current innings' batting data — Extras/DNB render conditionally; second innings may lack batting detail.
- Approved-but-not-applied: raising `UPSTREAM_TIMEOUT_MS` to ~60000–90000; optional retry on timeout; keep-alive ping deemed non-minimal.
- **Flicker bug fixed (applied, `app.js` only)**: two writers (`renderScorecardTab()` and pre-existing `syncMiniPlayersToScorecard()`) replaced batting-table/selector innerHTML every poll tick (5s commentary / 15s scores) even with unchanged data → continuous blinking. Fix: per-section data signatures compare before writing; signatures cleared on match open/close to avoid stale suppression. Selected innings preserved. No infinite loop, no listener pileup, no JS errors, no CSS-animation issue. Polling intervals, endpoints, caching untouched.
- Next suspected writer if flicker recurs: Live tab's score strip.

## Open questions & assumptions

- Proxy timeout increase awaiting user go-ahead (not yet applied).
- Assume dev base is localhost:3000; production base URL behavior unverified.
- Flicker fix awaits user confirmation of stable preview ≥30s in real environment; signatures only verified via build + zero browser errors, not visual observation.
- If upstream feed later adds extras/DNB data, Scorecard sections should appear automatically — untested.
- User references a "previously discussed Scorecard reference design" — treated as authoritative spec; original spec text not retained beyond what's captured above.