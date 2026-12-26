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


## Weekly archive sync hardening (r05)
- Member whole-record sync restores any archived week omitted from a stale local snapshot before ownership validation. This prevents a stale client's incomplete archive from being interpreted as a privileged deletion. Actual archive pruning remains administrator-only.
- Server progress-preservation now shares the same linked-roster character resolver as authorization, including the unique exact-name fallback for a stale roster ID.
- Members may update analytics for characters on their uniquely linked roster; other owners' archived analytics remain protected.


## Self-service character registration (r07)
- Members may add/remove characters on their own authenticated Member Roster entry outside Admin Mode.
- Missing or stale own Tracker roster links may be created/repaired only when the resulting roster is a unique exact owner-name match. A live link cannot be redirected, and duplicate or foreign rosters remain blocked.
- Added regression coverage for member accounts, the bootstrap admin with Admin Mode off, blank/stale roster-link repair, duplicate IGN rejection, valid-link reassignment rejection, and ambiguous roster rejection.
- Validation: 25/25 regression test files passed; 32 Worker Function files, the external helper, and 12 inline scripts passed syntax checks.

## R07 roster-save archive isolation
- Self-service character registration writes preserve the complete canonical weekly archive for that transaction; normal weekly analytics writes retain owner-scoped validation.
- Deployment build is `1.7.0-r07`; the visible release remains `v1.7.0-r01`.
