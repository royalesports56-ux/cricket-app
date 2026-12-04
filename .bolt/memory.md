# Project memory

## Product intent & audience

- **Sportzy**: cricket app showing live cricket matches to end users; runs in the Bolt preview environment. Core screens: matches list + Match Centre (per-match detail).

## Brand personality & voice

- Pragmatic, utility-focused product; plain failure copy ("Unable to load matches right now. Please check your connection and try again.").
- User cares about UI polish and strict adherence to agreed reference designs; explicit "do not redesign other parts of the app" instruction.

## Visual design & UX direction

- **Match Centre**: header, back button, team info, tabs (Live, Info, Commentary, Points Table) — established, must remain unchanged.
- **Scorecard tab**:
  - Innings selector pills: real team short code + score + overs (e.g. "NL 168-3 (15.0)"), centered as a group on all screen sizes, equal spacing, ~38px tap height, long names ellipsize (no stretch, no layout break). Selected: blue bg/white text; unselected: white bg/dark text. Selection persists across poll refreshes.
  - Batting table columns: Batter | R | B | 4s | 6s | SR; dismissal info in smaller grey text under batter name; not-out batters explicitly marked. Bowling table: Bowler | O | M | R | W | Econ (Maidens column added; feed supplies that field).
  - Batting/bowling section headings name the batting and bowling team for the selected innings, mapped from feed team data (never hardcoded).
  - Extras row and Did Not Bat section render only when feed supplies data (no fabricated stats).
- Preferred pattern: empty/missing-data states render nothing or show a clear "not available in the current feed" message — never stale data from another innings, no placeholder/mock data.
- **Anti-flicker rule (learned)**: never replace identical DOM on polling ticks — use per-section data-signature guards so unchanged data writes nothing; brief single refresh when data genuinely changes is acceptable.

## Decisions, constraints & rationale

- Architecture: frontend calls same-origin `/live-matches` (localhost:3000 dev); Express `server.js` proxies to upstream `https://cricket-api-jma4.onrender.com/live-matches`. `UPSTREAM_TIMEOUT_MS = 15000` → 504 on timeout shown as generic connection error.
- Upstream is Render free tier → cold starts after inactivity (can exceed 15s); warm responses <1s. Response shape `{ code: 200, data: { matches: [...] } }`.
- User workflow preference: diagnosis-first; no file changes until approved; smallest safe fix; preserve polling, caching, dedup, proxy logic.
- **Live feed limitation (verified)**: no extras breakdown, no did-not-bat list, no second-innings history. **Player arrays (batting + bowling) exist only for the most recently started innings** — even on completed matches listing both innings scores; no per-innings scorecard endpoint exists (probed). Consequence: switching to the earlier innings correctly shows its score in the selector but player tables show "not available in the current feed". If the feed later adds per-innings player data, the binding should be extended — untested.
- **Innings data-binding fix (applied, `app.js` + `styles.css`)**: player arrays are bound only to the innings they actually belong to (latest started); switching innings refreshes all sections (team headings, batting, bowling, extras, DNB) together; no stale names from the other innings; selection survives polling. Added `scBowlingHeading` element to tab markup in `openMatch`.
- **Flicker bug fixed (applied, `app.js`)**: prior writers (`renderScorecardTab()` and `syncMiniPlayersToScorecard()`) replaced innerHTML every poll tick → blinking. Fixed with per-section data signatures; cleared on match open/close. Polling intervals, endpoints, caching untouched.
- Approved-but-not-applied: raising `UPSTREAM_TIMEOUT_MS` to ~60000–90000; optional retry on timeout; keep-alive ping deemed non-minimal.
- Next suspected writer if flicker recurs: Live tab's score strip.

## Open questions & assumptions

- Proxy timeout increase awaiting user go-ahead (not yet applied).
- Assume dev base is localhost:3000; production base URL behavior unverified.
- Innings-binding fix + centered pills verified via build, live API checks, zero browser errors — not yet visually confirmed by user.
- Flicker fix awaits user confirmation of stable preview ≥30s in real environment.
- "Previously discussed Scorecard reference design" treated as authoritative spec; original spec text not retained beyond what's captured above.