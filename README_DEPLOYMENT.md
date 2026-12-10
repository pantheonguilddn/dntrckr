# Deployment — Pantheon Tools v1.7.0-r02

Deploy the complete v1.7.0-r02 package to the existing Cloudflare Pages project `dntrckr`. Keep the current D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. This package requires no D1 migration.

After deployment, verify `https://dntrckr.pages.dev/version.json` reports build `1.7.0-r02` and version `v1.7.0-r02`. Deploy `index.html`, `pantheon-intelligence.js`, `version.json`, and all `functions/` files together as one release. This is a same-version r02 repair, so perform one `Ctrl+F5` hard refresh after the Pages deployment completes; do not clear browser storage or delete sessions.


## D1 read-budget hotfix (still r02)

This same-version package updates `functions/api/community/profile.js` to remove the per-profile `character_task_cells` activity scan and redundant `allowed_users` lookup. Profile activity is computed locally from the hydrated Tracker snapshot. Bio/banner is still served by one indexed row lookup on a cold edge cache, then cached for 60 seconds per edge and five minutes in each browser. No schema migration or D1 setup is required. Deploy the full ZIP so the Function update is included.

## Online Roster and recurring-read containment (still r02)

The left-rail Guild Presence control remains the only Online Roster toggle. Opening it fetches the guild list and starts a five-minute refresh; closing it hides the panel and stops list polling. Sign-in no longer opens or polls the guild list. The signed-in member's own five-minute presence heartbeat remains active. The presence list and shared compact Member Directory are cached for five minutes at each Cloudflare data centre. The shared Tracker status response is cached for 30 seconds to coalesce staggered 120-second revision polls.

The previous r02 presence implementation already had a 60-second edge-cache entry. Therefore, historical HTTP roster request counts cannot be treated as equivalent D1 row reads. The package makes the polling conditional and extends caches. The later Top Queries report identified three full-snapshot hydration queries as major readers; the same-version combined cache repair for all three is documented below. Other query rows may still contribute to the overall total. Do not describe the illustrative roster request count as billed D1 usage.

This is a same-version r02 package. Deploy the complete ZIP so the browser polling lifecycle and matching Function cache policies stay together. No D1 migration or SQL command is required.


## Three-query full-snapshot cache (still r02)

The D1 Top Queries report showed that three costly statements all originate in `hydrateCharacterProgress()`: the full `character_completion_timing` history window (14.37M reported rows / 1,284 executions), the full `character_task_cells` scan (6.68M / 1,204), and the recent `character_activity_events` scan (2.01M / 795). The earlier timing-only cache was incomplete because it left the cells and activity scans on every full snapshot. The updated r02 package caches all three datasets together for five minutes per Cloudflare data centre. The cache key includes migration generation, history-clear timestamp, full structural-invalidation revision, and activity-tracking start marker. The stored payload preserves its character-storage revision so `/changes` can replay updates since that snapshot; structural owner/task-index changes bump the invalidation marker and force a fresh snapshot.

Inspect `/api/cloud/b/pantheon-main/latest` in Developer Tools → Network. Check `X-Pantheon-Progress-Snapshot-Cache`, `X-Pantheon-Cells-Snapshot-Cache`, `X-Pantheon-Timing-Snapshot-Cache`, and `X-Pantheon-Activity-Snapshot-Cache`. A first request at a cold edge should show `MISS`; later requests using the same edge entry within five minutes should show `HIT`. `COALESCED` indicates a concurrent request in the same Worker isolate reused the in-flight operation. Cache API entries are data-centre-local, so a different location or independent isolate can also have a cold miss. Compare D1 Insights against a fresh, explicitly selected UTC interval after deployment. The fix should greatly reduce repeated executions of all three full-snapshot queries; it cannot reverse past reads or guarantee zero reads. No SQL migration, schema change, browser storage reset, or D1 reset is required.
