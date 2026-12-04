# Project memory

## Product intent & audience

- **Sportzy**: cricket app showing live cricket matches to end users; runs in the Bolt preview environment. Core screens: matches list + Match Centre (per-match detail).

## Brand personality & voice

- Pragmatic, utility-focused product; plain failure copy ("Unable to load matches right now. Please check your connection and try again.").
- User cares about UI polish and strict adherence to agreed reference designs; explicit "do not redesign other parts of the app" instruction.

## Visual design & UX direction

- **Match Centre**: header, back button, team info, tabs (Live, Info, Commentary, Points Table) — established, must remain unchanged.
- **Scorecard tab** (implemented):
  - Innings selector pills at top, showing real team short code + score + overs (e.g. "NL 168-3 (15.0)"). Selected: blue background/white text; unselected: white background/dark text. Switching re-renders content.
  - Batting table columns: Batter | R | B | 4s | 6s | SR; dismissal info in smaller grey text under batter name; not-out batters explicitly marked; compact rows with subtle separators.
  - Extras row and Did Not Bat section below batting entries — render only when feed supplies data (no fabricated stats).
  - Not-started innings: centered "Inning has not started yet." message with sub-line.
- Preferred pattern: empty/missing-data states render nothing rather than placeholder/mock data.

## Decisions, constraints & rationale

- Architecture: frontend calls same-origin `/live-matches` (localhost:3000 dev); Express `server.js` proxies to upstream `https://cricket-api-jma4.onrender.com/live-matches`. `UPSTREAM_TIMEOUT_MS = 15000` → 504 on upstream timeout, which frontend shows as generic connection error. No CORS/URL/preview-network issue.
- Upstream is Render free tier → cold starts after inactivity (can exceed 15s); warm responses <1s. Response shape `{ code: 200, data: { matches: [...] } }` matches frontend.
- User workflow preference: diagnosis-first; no file changes until approved; smallest safe fix; preserve polling, caching, dedup, proxy logic.
- Scorecard implementation preserved all existing API integrations, polling, caching, dedup, navigation; reuses real match/scorecard data.
- **Live feed limitation (verified)**: API provides real per-batter stats and innings scores, but **no extras breakdown and no did-not-bat list**, and only the current innings' batting data — so Extras/DNB render conditionally; second innings may not have batting detail.
- Approved-but-not-applied: raising `UPSTREAM_TIMEOUT_MS` to ~60000–90000; optional retry on timeout; optional keep-alive ping (deemed non-minimal). Timeout fix still pending in code.

## Open questions & assumptions

- Proxy timeout increase awaiting user go-ahead (not yet applied).
- Assume dev base is localhost:3000; production base URL behavior unverified.
- If upstream feed later adds extras/DNB data, Scorecard sections should appear automatically — assumption untested against future feed changes.
- User references a "previously discussed Scorecard reference design" — treated as authoritative spec; full original spec text not retained in memory beyond what's captured above.