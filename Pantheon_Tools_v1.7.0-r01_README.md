# Pantheon Tools 1.7.0-r01 — contingency package

This is an R01-derived fallback package for the existing Pantheon Tools Cloudflare Pages project. It preserves the R01 server/schema baseline and the later browser-only Activity Insights logic, while adding targeted D1 read containment, Worker CPU workload bounds, and the Online Roster close-button correction.

## Included changes

- **Activity Insights helper:** `pantheon-intelligence.js` runs locally against Tracker data already loaded into the tab. It adds weighted task scoring, exposure-aware comparisons, N/A/bounty exclusions, repeated-week evidence requirements, tie suppression, and fair momentum comparisons. It makes no fetch, XHR, WebSocket, IndexedDB, Cache API, or D1 calls.
- **Online Roster:** The existing left-rail Guild Presence button remains in place. The header × closes the whole roster panel. The guild-wide list is fetched on explicit open and refreshed every five minutes only while open. The member's own heartbeat continues every five minutes.
- **Three-query hydration cache:** The expensive `character_task_cells`, `character_completion_timing`, and `character_activity_events` result sets are cached together for five minutes per Cloudflare data centre. Concurrent misses in one Worker isolate are coalesced. The cache key includes migration generation, history-clear time, activity tracking start, and a full structural invalidation revision.
- **Incremental sync correctness:** The cache retains the revision cursor belonging to the cached snapshot. If newer changes exist, the client continues from that older cursor through `/changes`; it does not falsely mark the cached payload as current. Structural character/ownership changes and history-clear changes invalidate the cached snapshot.
- **Complete snapshot response cache:** The fully hydrated and compact-encoded `/latest` response is cached for 60 seconds per data centre, separately for public and ledger-authorized viewers. Warm requests avoid re-reading and re-parsing the large `record_json` field, rehydrating all character maps, and re-encoding the response. Concurrent cold builds in one Worker isolate are coalesced.
- **Bounded delta CPU work:** `/changes` now returns at most 300 rows per feed (900 total) and advances using a safe revision cursor. It does not process 10,000 rows per feed in a single Worker invocation. A single oversized revision that cannot be safely split returns a retryable error instead of an infinite page loop.
- **Startup/loading fail-safe:** Routine admin readiness no longer runs full progress-table counts. The readiness call has a timeout, local snapshots are not replaced with a second expensive full read after setup errors, and sync failures use bounded exponential backoff. The Tracker status label exits “Checking…” on cooldown and error paths.
- **Profile and directory reads:** Member profile GET no longer scans `character_task_cells` or creates schema objects. Activity and next-focus summaries are calculated from the already-hydrated Tracker data in the browser. Profile extras are cached in-tab for five minutes and same-member requests are coalesced. The minimal community directory edge cache is five minutes.
- **Other read controls:** Main Tracker status cache is 30 seconds, presence list cache is five minutes, presence heartbeat/list cadence is five minutes, and the existing change-feed/session/reset caches and retry guards remain in place.

- **Weekly analytics ownership parity:** Client reset targeting and the server authorization guard now use one shared rule for linked Tracker rosters. If a stored Tracker roster ID is missing or stale, the client and server recover through one exact, unique match to the Member Roster owner name. Ambiguous matches remain blocked; another member's characters remain protected.

## Compatibility and data safety

- The user-facing `version.json` release, HTML title, and application marker remain `v1.7.0-r01`. The internal auto-update build is `1.7.0-r07`, with unique deployment ID `pt-1.7.0-r07-20261226-0912`. An already-open R01 page recognizes the higher internal build and updates without changing the visible release label.
- `schema.sql` is retained unchanged from the R01 package. The added full-invalidation revision uses the existing storage metadata/change-journal tables; it does not add a migration or require manual SQL.
- Existing D1 rows, Tracker records, owner links, sessions, OAuth configuration, and browser storage are retained.
- There are no `DROP TABLE`, `DROP INDEX`, data resets, or bulk backfills.
- The existing Member Tracker preview and profile functionality are retained.

## Validation scope

Local regression tests (including linked-roster ownership parity, bounded pagination, and CPU/loading fail-safe cases), JavaScript syntax checks for all Functions and HTML inline scripts, version consistency, and ZIP integrity are run for this package. These checks do not connect to the production D1 account, Discord OAuth, or Cloudflare edge network and therefore cannot prove the account-level CPU quota will never be reached. The fixes target the identified high-cost snapshot, delta, and startup paths; other Functions, global traffic, edge-cache misses, and external causes can still consume CPU.

Cloudflare Cache API entries are data-centre-local, not a single globally shared cache. A cold cache in another data centre can still query D1. This package substantially reduces repeated same-location full hydration/profile/presence scans, but it cannot promise that usage will never reach the daily allowance under every traffic pattern.


## Weekly archive sync correction (r05)
A regular member's stale full-record snapshot can omit an archive week that is still committed in D1. The API now restores omitted committed weeks before evaluating member authorization; this prevents an accidental whole-week deletion from being rejected as an administrator-only archive removal. Actual pruning/deletion remains administrator-only. The API's character-progress preservation now uses the same registered-character projection as the authorization guard, including a uniquely linked Tracker roster and the safe unique owner-name fallback for stale roster IDs. Other members' archive rows remain unchanged. No D1 schema changes or manual SQL are required.

- **Self-service character registration:** Members can add/remove characters for their own authenticated Member Roster ID outside Admin Mode. A missing or stale Tracker roster link can be repaired only to one unique roster matching their own owner name; valid links and other members' rosters cannot be reassigned.


## Self-service roster save isolation (r07)
A Member Roster character add/remove is now treated as a roster-only transaction on the server. It preserves the entire canonical weekly archive from D1 for that write, preventing the rolling five-week `/latest` snapshot from being mistaken for an archive-pruning request. Weekly analytics remain independently owner-scoped. Other members' registration and archived analytics remain protected.
