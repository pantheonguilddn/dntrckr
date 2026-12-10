# Package contents — Pantheon Tools 1.7.0-r02

- `index.html`, `admin.html`, images, `_headers`, `version.json`: Cloudflare Pages application and assets.
- `pantheon-intelligence.js`: static browser-side task-weighted Activity Insights helper. Momentum is normalized by actual observed hours; the helper makes no API or D1 requests.
- `functions/`: Cloudflare Pages Functions, API routes, auth, owner-scoped character storage, forum GIF handling, messages, presence, and profile services. The only server-function change in this hotfix is `functions/api/community/profile.js`: it removes the per-profile character/task-cell activity scan, relies on middleware authentication rather than repeating an allowlist lookup, avoids profile-table DDL on GET, and caches bio/banner reads.
- `schema.sql`: unchanged D1 schema; this release makes no schema changes.
- `Pantheon_Tools_v1.7.0-r02_README.md`: release notes and validation summary.
- `Pantheon_Tools_v1.7.0-r02_GITHUB_DEPLOYMENT.md`: GitHub deployment and post-deployment checklist.
- `D1_READ_AUDIT.md`: r01 read-amplification investigation plus the r02 member-profile query regression and hotfix audit.
- `functions/_utils/tests/`: regression tests, including member Tracker preview, task gravity, exposure-aware outlier scoring, normalized live-week momentum, carousel refresh-state preservation, and profile/Tracker D1 read-budget checks.

## Member Tracker preview

Another member's Online profile includes **View Tracker**. The preview presents current weekly activity, next focus, up to five saved weekly archives, and task states grouped by registered character and category. It is read-only and does not display task notes, bounty assignments/notes, account identifiers, private ledger information, or edit controls.

## Activity Insights

Activity Insights use deterministic local analysis for task gravity, N/A-aware exposure, multi-week trends, weighted outlier detection, current-week weighted progress, and normalized momentum. Unequal observation windows are converted to a 24-hour pace before comparison; two empty windows are reported as no recent activity, not steady momentum. Overview refreshes locally every five minutes while visible, preserving the current carousel slide and pause preference. A smaller eligible task pool is surfaced as context instead of being mislabeled underperformance; ambiguous unfinished cells are not treated as failed attempts.

No standalone Reset Worker, Cron Trigger, new D1 database, new D1 binding, new secret, new API route, or manual SQL migration is included. `schema.sql` is unchanged; deploy the updated `functions/api/community/profile.js` with the rest of the package.
