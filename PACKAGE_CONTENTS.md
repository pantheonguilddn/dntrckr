# Package contents — Pantheon Tools 1.7.0-r02

- `index.html`, `admin.html`, images, `_headers`, `version.json`: Cloudflare Pages application and assets.
- `pantheon-intelligence.js`: static browser-side task-weighted Activity Insights helper. Momentum is normalized by actual observed hours; the helper makes no API or D1 requests.
- `functions/`: Cloudflare Pages Functions, API routes, auth, owner-scoped character storage, forum GIF handling, messages, presence, and profile services. Read-path updates remove the duplicate per-profile character/task-cell activity scan, eliminate a repeated allowlist check already provided by middleware, cache profile fields, extend the guild presence and compact directory cache windows, extend the shared Tracker status cache to coalesce staggered polling, and cache the full-snapshot `character_task_cells`, `character_completion_timing`, and `character_activity_events` hydration datasets together for five minutes with structural invalidation and a revision cursor that preserves incremental synchronization.
- `schema.sql`: unchanged D1 schema; this release makes no schema changes.
- `Pantheon_Tools_v1.7.0-r02_README.md`: release notes and validation summary.
- `Pantheon_Tools_v1.7.0-r02_GITHUB_DEPLOYMENT.md`: GitHub deployment and post-deployment checklist.
- `D1_READ_AUDIT.md`: r01/r02 read-path audit, Online Roster poll lifecycle changes, and the production-confirmed top-three full-snapshot hydration hotspots and the combined five-minute shared edge-cache repair.
- `functions/_utils/tests/`: regression tests, including member Tracker preview, task gravity, exposure-aware outlier scoring, normalized live-week momentum, carousel refresh-state preservation, and profile/presence/status and three-dataset character-progress hydration D1 read-budget checks.

## Member Tracker preview

Another member's Online profile includes **View Tracker**. The preview presents current weekly activity, next focus, up to five saved weekly archives, and task states grouped by registered character and category. It is read-only and does not display task notes, bounty assignments/notes, account identifiers, private ledger information, or edit controls.

## Activity Insights

Activity Insights use deterministic local analysis for task gravity, N/A-aware exposure, multi-week trends, weighted outlier detection, current-week weighted progress, and normalized momentum. Unequal observation windows are converted to a 24-hour pace before comparison; two empty windows are reported as no recent activity, not steady momentum. Overview refreshes locally every five minutes while visible, preserving the current carousel slide and pause preference. A smaller eligible task pool is surfaced as context instead of being mislabeled underperformance; ambiguous unfinished cells are not treated as failed attempts.

No standalone Reset Worker, Cron Trigger, new D1 database, new D1 binding, new secret, new API route, or manual SQL migration is included. `schema.sql` is unchanged; deploy the complete package together so the frontend polling lifecycle and matching API cache policies stay in sync.
