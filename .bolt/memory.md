# Project memory

## Product intent & audience

- **Sportzy**: cricket app displaying live cricket matches to end users; runs in the Bolt preview environment.

## Brand personality & voice

- No explicit brand direction observed yet. UI copy tone so far is plain and apologetic on failure ("Unable to load matches right now. Please check your connection and try again.") — suggests a pragmatic, utility-focused product.

## Visual design & UX direction

- Matches list is the core screen; polling/caching/deduplication layers exist on the frontend for freshness.
- Failure state currently surfaces a generic connection-error message regardless of actual cause (e.g., upstream timeout) — error messaging does not distinguish cold-start/timeouts from true connectivity issues.

## Decisions, constraints & rationale

- Architecture: frontend calls same-origin `/live-matches` (localhost:3000 dev); Express `server.js` proxies to upstream `https://cricket-api-jma4.onrender.com/live-matches`.
- Proxy has `UPSTREAM_TIMEOUT_MS = 15000`; on upstream timeout it returns HTTP 504, which the frontend renders as the connection-error message.
- Upstream API is Render free tier → cold starts after inactivity (can exceed 15s); once warm, responds 200 in <1s.
- Upstream response shape `{ code: 200, data: { matches: [...] } }` matches frontend `loadMatches()` expectations — no schema mismatch.
- Rules: no CORS issue (browser never hits upstream directly), no URL error, no Bolt-preview network block.
- User prefers diagnosis-first workflow: no file modifications until approved; smallest safe fix only; preserve polling, caching, dedup, and proxy logic.

## Open questions & assumptions

- **Root cause (identified, pending approval):** 15s proxy timeout expires during upstream Render cold start.
- **Proposed fix (awaiting user approval):** raise `UPSTREAM_TIMEOUT_MS` to ~60000–90000 in `server.js`; optional retry on timeout; optional keep-alive ping to prevent cold starts (explicitly non-minimal).
- Assume dev environment uses localhost:3000; production base URL behavior unverified.