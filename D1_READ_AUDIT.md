# D1 read-path audit — 1.7.0-r01

## Evidence-based finding from the r58 source

The r58 presence endpoint refreshed every 90 seconds from each visible tab. Its query selected up to 100 enabled members and ran a correlated `SELECT latest session avatar` for each member. It also loaded the shared `pantheon-main` member directory row. With many continuously open tabs, that creates repeated row lookups for the same guild-wide information.

Illustration only: 25 visible tabs × 960 list refreshes per day (90-second cadence) × up to 100 per-member session lookups is up to 2.4 million correlated lookup executions per day, before counting the outer allowed-user/presence result rows. This is not a measurement of production billing, but it shows why the r58 presence poll was a credible read-amplification hotspot.

## Changes in 1.7.0-r01

1. Presence list refresh is now every 5 minutes instead of every 90 seconds.
2. The shared presence response is cached for 60 seconds in each Cloudflare data centre.
3. The per-member correlated sessions avatar subquery is removed. The endpoint uses `user_presence.avatar`, updated by each member's heartbeat. Offline members retain their last known avatar.
4. Heartbeats run every 5 minutes. Same-data-centre duplicate tabs share a 270-second heartbeat lease, while the D1 upsert still has its own 270-second guard for cross-data-centre or cache-race duplicates.
5. Presence request handlers no longer run `CREATE TABLE`, `CREATE INDEX`, or `ALTER TABLE` statements. The r58 schema already contains `user_presence` and its indexes.
6. Tracker revision polling is 120 seconds while Tracker is visible and 300 seconds elsewhere, instead of r58's 15-second active Tracker polling. The local 15-second timer is only a scheduler tick and only sends a request when the longer cadence has elapsed.
7. The already-completed weekly reset boundary is acknowledged locally. Focus/resume does not trigger another full Tracker read; a full record confirmation is reserved for an actual reset/archive change.
8. Forum, Messages, Presence and member Profiles now share a 30-second cache of a minimal Member Directory projection. The projection includes only member links/character profiles and the weekly task definitions/loot weights used by Profiles; it excludes character cells, bounty notes, ledger data, messages, and forum attachments.
9. Short caches collapse matching revision, change-feed, session, activity-marker, reset-catalogue, and presence requests within the same Cloudflare data centre.

## Local query-plan results

The SQLite schema simulation executed the presence, authentication, cell acknowledgement, retention, and incremental-change query shapes. Query plans used:

- `idx_allowed_users_enabled` and the `user_presence` primary key for the guild list;
- the `sessions` token-hash primary key and enabled-user index for session lookup;
- the `character_task_cells` primary key for checkbox acknowledgement;
- `idx_character_activity_at` and `idx_character_timing_character_at` for retention cleanup;
- the `tracker_storage_changes` primary key and `idx_tracker_storage_changes_type_revision` for incremental change detection.

The r58 indexes were preserved. No `DROP INDEX` statement is in the package.

## Cache limitation

Cloudflare's Workers Cache API is local to the data centre handling the request; it is not a single globally replicated cache. The 60-second/short-lived caches therefore collapse bursts within a location, but requests handled in separate data centres can still reach D1 independently. This is why the package does not claim a guaranteed global cache hit rate.

## Production verification still required

The local tests cannot see the production account's actual number of tabs, data-centre distribution, SQL query timings, or D1 Rows Read. After deployment, use D1 → Insights → Top Queries by Rows Read to confirm the real source. If the presence query is no longer dominant but total reads remain high, target the live top query rather than guessing.

## r02 Activity Insights read-path audit

The r02 `pantheon-intelligence.js` helper contains only pure calculations over arguments supplied by `index.html`. Static inspection and regression tests verify it does not call `fetch`, `XMLHttpRequest`, `WebSocket`, `indexedDB`, `caches.default`, `PANTHEON_DB`, or D1 `prepare()`.

The Overview passes it the current in-memory `cloudData` cell states, existing `weeklyArchive` snapshots, configured task values, and timestamps already stored on those cells. The helper does not request `/api/cloud`, `/api/community/profile`, `/api/presence`, or any new endpoint. It does not write to D1 or modify Tracker state.

The weighted and exposure-aware analysis, normalized momentum calculation, and five-minute Overview refresh add browser CPU work only. The refresh does not request data; it recalculates against the current in-memory Tracker snapshot and preserves the carousel state. At this stage, the profile API still contained a separate member-activity scan; a follow-up regression review found and removed it, as documented below. All other Cloudflare Function files, `schema.sql`, and `_headers` remain unchanged from the preceding package source. The existing release auto-refresh block is retained; the HTML marker and manifest values identify r02.

This is a source-level/read-path verification, not a measurement of live production Rows Read. Existing r01 polling and cache workload remains subject to the live account's number of tabs and request distribution.


The momentum helper uses the actual observed hours in the prior and recent windows, scales both totals to a 24-hour pace, and withholds a comparison until both windows contain at least 24 observed hours and there are at least three timestamped current-week completions. This corrects the early-week hour-72 case where one window is only 24 hours and the other is 48 hours. The five-minute Overview refresh is visibility-gated and browser-local; it is skipped while the carousel is hovered or focused, and its current slide/pause state is restored when the insight content is refreshed.


## r02 member-profile read regression found and fixed

A follow-up review found an overlooked path not covered by the original helper-only test: opening an Online member profile called `/api/community/profile`, whose GET handler ran `loadWeeklyActivity()`. That query joined `character_owners` to `character_task_cells` and read every eligible weekly cell for the target member. It repeated on every profile open even though the Tracker page had already hydrated the shared cells. This could add hundreds or thousands of row reads per profile view depending on the member's registered characters and weekly task count.

The r02 hotfix removes that query from the profile GET path. Current activity and next focus are now calculated in the browser from the already-hydrated, read-only Tracker snapshot. The route no longer repeats an `allowed_users` read because the Pages API middleware has already authenticated the session with `sessions JOIN allowed_users` and `a.enabled = 1`. The GET route no longer runs lazy profile-table DDL; DDL compatibility setup remains on the profile PUT path only. Bio/banner rows are cached for 60 seconds per edge, and the browser memoizes profile extras for five minutes per member.

A new `member-profile-read-budget.test.mjs` exercises cold and warm GET requests: a cold profile fetch performs one profile-row D1 read after the shared directory is in edge cache; a warm fetch performs none. It also asserts there is no `character_task_cells` query in the profile endpoint and that local activity calculation is used. The new test covers the precise route omitted by the original read-budget suite.

This is a source-level improvement, not a live D1 Insights measurement. Cloudflare D1 → Insights → Top Queries by Rows Read is still required to confirm whether this query was the sole production hotspot or whether a separate existing poll/hydration query also contributes.
