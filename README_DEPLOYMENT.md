# Deployment — Pantheon Tools v1.7.0-r02

Deploy the complete v1.7.0-r02 package to the existing Cloudflare Pages project `dntrckr`. Keep the current D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. This package requires no D1 migration.

After deployment, verify `https://dntrckr.pages.dev/version.json` reports build `1.7.0-r02` and version `v1.7.0-r02`. Deploy `index.html`, `pantheon-intelligence.js`, `version.json`, and all `functions/` files together as one release. This is a same-version r02 repair, so perform one `Ctrl+F5` hard refresh after the Pages deployment completes; do not clear browser storage or delete sessions.


## D1 read-budget hotfix (still r02)

This same-version package updates `functions/api/community/profile.js` to remove the per-profile `character_task_cells` activity scan and redundant `allowed_users` lookup. Profile activity is computed locally from the hydrated Tracker snapshot. Bio/banner is still served by one indexed row lookup on a cold edge cache, then cached for 60 seconds per edge and five minutes in each browser. No schema migration or D1 setup is required. Deploy the full ZIP so the Function update is included.

## Online Roster and recurring-read containment (still r02)

The left-rail Guild Presence control remains the only Online Roster toggle. Opening it fetches the guild list and starts a five-minute refresh; closing it hides the panel and stops list polling. Sign-in no longer opens or polls the guild list. The signed-in member's own five-minute presence heartbeat remains active. The presence list and shared compact Member Directory are cached for five minutes at each Cloudflare data centre. The shared Tracker status response is cached for 30 seconds to coalesce staggered 120-second revision polls.

The previous r02 presence implementation already had a 60-second edge-cache entry. Therefore, historical HTTP roster request counts cannot be treated as equivalent D1 row reads. The package makes the polling conditional and extends caches. The later Top Queries report identified the completion-timing full-snapshot query as a major reader; the same-version repair is documented below. Additional query rows should still be checked to identify any other material contributors. Do not describe the illustrative roster request count as billed D1 usage.

This is a same-version r02 package. Deploy the complete ZIP so the browser polling lifecycle and matching Function cache policies stay together. No D1 migration or SQL command is required.


## Completion-timing snapshot cache (still r02)

The D1 Top Queries report supplied during this incident identified the full-snapshot `character_completion_timing` query as the top read source, with 13.14M rows read over 1,174 executions. The matching query was in `hydrateCharacterProgress()`, which reread the guild-wide 42-day timing history for every full Tracker snapshot. The replacement r02 package caches this shared timing slice for five minutes at the Cloudflare edge, collapses concurrent cold misses within an isolate, removes the duplicate lower-bound predicate and unused result ordering, and returns the cached snapshot's revision so the incremental `/changes` API can replay newer edits. Full snapshot responses expose `X-Pantheon-Timing-Snapshot-Cache: HIT|MISS` for validation. No SQL migration, schema change, browser storage reset, or D1 reset is required.

After deployment, inspect the `/api/cloud/b/pantheon-main/latest` response header in browser Developer Tools → Network. At a cold edge the first timing hydration should show `MISS`; repeated full snapshots at that edge during the five-minute TTL should show `HIT`. Then compare D1 Insights → Top Queries by Rows Read over a fresh interval. Cache is per Cloudflare data centre and per deployed Worker version, so initial cold misses after deployment and traffic across different data centres are expected.
