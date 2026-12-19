# Wicketly Admin Control Center (Standalone Frontend Prototype)

This directory is a **completely separate web application** from the main Wicketly Cricket Live Score app at the repository root. It has its own entry point (`index.html`), stylesheet (`styles.css`), navigation, login screen, state store, and URL path (`/admin/`).

It does **not** modify the existing cricket app, Cloudflare Worker, D1 database, or live backend services.

## Local Preview
- Main Cricket App (untouched): `/`
- Admin Control Center (separate app): `/admin/`

## Structure
- `index.html` — Separate HTML entry point, fonts, and root mounts.
- `styles.css` — Light theme canvas, dark navy sidebar, responsive layout, hairline tables, and print/accessibility rules.
- `data.js` — Clearly labelled prototype/sample dataset (matches, series, teams, players, API endpoints, Cloudflare metrics, collector state, alerts, admin users, audit logs, settings) and `localStorage`-backed prototype store (`wicketly_admin_prototype_v1`).
- `api-client.js` — Future Cloudflare Worker & D1 integration adapter (currently runs exclusively in Prototype Mode with no production credentials or backend mutations).
- `charts.js` — Zero-dependency responsive SVG chart components with tabular axis labels and tooltips.
- `views.js` — Screen renderers for all 14 control-center sections.
- `app.js` — Separate Admin Login flow, hash routing, confirmation dialogs, bulk operations, independent visibility/priority rules, audit logging, and event delegation.

## Sections Included (14)
1. Dashboard
2. Match Priority
3. App Match Visibility
4. All Matches
5. Live Scoreboard
6. Series & Tournaments
7. Teams & Players
8. API Management
9. Cloudflare Monitor
10. Data Collector
11. Notifications & Alerts
12. Admin Users & Permissions
13. Audit Logs
14. App Settings

## Security & Backend Integration Notes
- All data displayed is **prototype/sample data**. No production metrics or credentials are included in frontend code.
- Authentication, RBAC permissions, audit log persistence, password hashing, and Cloudflare Worker/D1 operations **must be enforced server-side** before production use.
- Planned endpoints are mapped inside `api-client.js` for straightforward connection after approval.
