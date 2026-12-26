# Package contents — Pantheon Tools 1.7.0-r01 contingency

- `index.html`, `admin.html`, `pantheon-intelligence.js`, `version.json`: matched Cloudflare Pages frontend and static Insights helper.
- `functions/`: Pages Function APIs, authentication, owner-scoped character storage, incremental sync, and targeted read-containment and CPU-bounding changes, including cached full snapshots and paginated deltas, plus matching client/server ownership rules for legacy Tracker roster characters, including recovery from stale non-empty roster IDs only when one exact owner-name match exists.
- `schema.sql`: unchanged R01 schema reference; no manual migration is required.
- `_headers` and the existing logos/banner assets: retained Pages configuration and static assets.
- `D1_READ_AUDIT.md`: read-amplification and CPU-path findings, cache design, bounded delta pagination, loading-state safeguards, invalidation/cursor safety, and remaining limitations.
- `Pantheon_Tools_v1.7.0-r01_README.md`: package scope and validation notes.
- `Pantheon_Tools_v1.7.0-r01_GITHUB_DEPLOYMENT.md`: same-version contingency deployment and smoke-check steps.

No separate Worker, Cron Trigger, new D1 database, secret, or manual SQL deployment is required.

- `version.json` separates the visible R01 release (`version`) from the monotonic auto-update build (`build`) and unique deployment identity (`deploymentId`). Existing R01 clients detect the bumped build and automatically reload after pending edits are confirmed.
