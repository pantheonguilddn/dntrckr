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

The weighted and exposure-aware analysis, normalized momentum calculation, and five-minute Overview refresh add browser CPU work only. The refresh does not request data; it recalculates against the current in-memory Tracker snapshot and preserves the carousel state. In the initial r02 Activity Insights cut, the profile API still contained a separate member-activity scan; a follow-up regression review found and removed it, as documented below. Later r02 read-amplification repairs also changed the presence lifecycle, shared-directory cache, and status cache. The existing release auto-refresh block is retained; the HTML marker and manifest values identify r02.

This is a source-level/read-path verification, not a measurement of live production Rows Read. Existing r01 polling and cache workload remains subject to the live account's number of tabs and request distribution.


The momentum helper uses the actual observed hours in the prior and recent windows, scales both totals to a 24-hour pace, and withholds a comparison until both windows contain at least 24 observed hours and there are at least three timestamped current-week completions. This corrects the early-week hour-72 case where one window is only 24 hours and the other is 48 hours. The five-minute Overview refresh is visibility-gated and browser-local; it is skipped while the carousel is hovered or focused, and its current slide/pause state is restored when the insight content is refreshed.


## r02 member-profile read regression found and fixed

A follow-up review found an overlooked path not covered by the original helper-only test: opening an Online member profile called `/api/community/profile`, whose GET handler ran `loadWeeklyActivity()`. That query joined `character_owners` to `character_task_cells` and read every eligible weekly cell for the target member. It repeated on every profile open even though the Tracker page had already hydrated the shared cells. This could add hundreds or thousands of row reads per profile view depending on the member's registered characters and weekly task count.

The r02 hotfix removes that query from the profile GET path. Current activity and next focus are now calculated in the browser from the already-hydrated, read-only Tracker snapshot. The route no longer repeats an `allowed_users` read because the Pages API middleware has already authenticated the session with `sessions JOIN allowed_users` and `a.enabled = 1`. The GET route no longer runs lazy profile-table DDL; DDL compatibility setup remains on the profile PUT path only. Bio/banner rows are cached for 60 seconds per edge, and the browser memoizes profile extras for five minutes per member.

A new `member-profile-read-budget.test.mjs` exercises cold and warm GET requests: a cold profile fetch performs one profile-row D1 read after the shared directory is in edge cache; a warm fetch performs none. It also asserts there is no `character_task_cells` query in the profile endpoint and that local activity calculation is used. The new test covers the precise route omitted by the original read-budget suite.

This is a source-level improvement, not a live D1 Insights measurement. Cloudflare D1 → Insights → Top Queries by Rows Read is still required to confirm whether this query was the sole production hotspot or whether a separate existing poll/hydration query also contributes.


## r02 Online Roster read-amplification finding and repair — 2026-12-11

### Root cause found in the shipped r02 client

The r02 profile GET fix was real but did not address the largest remaining source-level multiplier. `startOnlinePresence()` was called for every authenticated page session. It forced `#online-presence-pane` visible, immediately called `refreshOnlinePresence(false, true)`, and installed a five-minute interval that called the same whole-guild list request. Closing the panel changed only its visual state; it did not clear that interval. In addition, `refreshPresenceAfterResume()` always fetched the full list after focus/visibility resume, even if the panel was closed.

Each `/api/presence` GET calls `listAuthorizedUsers()`. That query reads up to 100 enabled `allowed_users` and joins the corresponding `user_presence` row for each member. Every signed-in browser tab requested that same guild-wide list every five minutes, even when the panel was closed. This created avoidable whole-guild request fan-out: list-request volume scaled with active tabs × guild size, rather than only with people actively viewing the roster.

Important correction to the initial estimate: 100 tabs polling every five minutes means up to 28,800 HTTP list requests and about 2.88M member-row slots in returned payloads per day. **Those are not 28,800 D1 executions or 2.88M billed D1 row reads.** The shipped r02 presence endpoint already stored the response in `caches.default` for 60 seconds per Cloudflare data centre, so many HTTP requests were cache hits. Actual D1 list-query executions depend on request timing, cache-colo distribution, and cache availability. The earlier returned-row estimate must not be used as a production Rows Read estimate and does not prove that Presence alone caused the 13.66M figure.

The panel polling was still needless when closed and is now disabled unless explicitly opened. The previous profile GET scan was also removed. The subsequent production query evidence identified the completion-timing full-snapshot scan as a major contributor; see the incident-specific section below. Other query rows are still needed to attribute any remaining share of the overall total.

### Current r02 repair

1. `startOnlinePresence()` no longer opens the panel, performs a guild-list GET, or starts list polling at sign-in.
2. The existing five-minute heartbeat remains. It writes only the signed-in member's own presence row, guarded by the 270-second cache lease and SQL upsert condition.
3. The left-rail Online Roster button now owns the list lifecycle. Opening the panel triggers an immediate list fetch and starts the five-minute interval. Closing it clears the interval.
4. Focus/visibility resume continues the current-member heartbeat but fetches the guild list only when the panel is open and the local freshness guard permits it.
5. `/api/presence` guild-list response cache is extended from 60 to 300 seconds. `/api/presence` now has the same five-minute freshness window as its list poll.
6. `/api/cloud/b/pantheon-main/status` cache is extended from 10 to 30 seconds. The shared Tracker status poll runs every 120 seconds while Tracker is visible; the longer short cache coalesces staggered tabs without adding more than 30 seconds of metadata staleness. This status endpoint reads only the main-record timestamp and compact storage metadata, not the whole Tracker record.
7. The compact community-directory cache is extended from 30 to 300 seconds, reducing repeated `data_records` main-row reads during Presence/Profile/Forum/Message directory use. As before, these caches are local to the Cloudflare data centre; changes to roster details may take up to five minutes to appear per edge.

The panel remains available from the left rail, and its header × still closes the whole panel. Presence heartbeats are independent from the visual roster, so a closed panel does not stop the signed-in member's online heartbeat.

### Regression coverage

- `read-amplification-containment.test.mjs` asserts that sign-in does not start guild-list polling, the full roster is fetched only when the panel opens, polling runs only while the panel is visible, and focus/resume skips full-list fetches when closed.
- `presence-write-budget.test.mjs` asserts the five-minute response cache and zero D1 calls on a warm roster cache hit.
- `community-directory-cache.test.mjs` asserts the five-minute minimal directory cache and excludes private Tracker cells and ledger data.
- At that audit stage, the complete suite passed 18 top-level tests across 14 test files. The timing-hydration regression below adds the 19th top-level test across 15 files.

### Remaining limits

The Online Roster repair reduces unnecessary whole-guild requests, but production query evidence later identified a separate and substantially larger full-snapshot timing-history scan. That evidence and its targeted repair are recorded below. Neither repair can reverse rows already read. No schema change or D1 data reset is part of these changes.


## D1 usage interpretation and remaining attribution

Cloudflare's `rowsRead` metric counts rows read/scanned by SQL statements, not HTTP requests and not merely the number of rows returned to the browser. The historical 28,800 presence GET/day example is therefore a request-volume illustration only. The original 60-second `caches.default` entry could satisfy many of those GETs without D1 access. The latest r02 package disables guild-list polling while the roster is closed, extends the presence response cache to five minutes, and extends the shared Tracker status response cache from 10 to 30 seconds. These are safe source-level reductions, not proof of the complete production cause.

The main recurring candidate beyond Presence is the shared Tracker revision-status request: it runs every 120 seconds in visible Tracker tabs. Its SQL reads are small indexed lookups, but the earlier 10-second cache could miss for staggered tabs. The 30-second cache now coalesces more of those requests. Full `hydrateCharacterProgress()` queries scan current `character_task_cells` and recent timing/activity rows only when a full snapshot is fetched (startup without a trusted cursor, or a real full-record change/fallback); this must not become a recurring polling path. The `/api/cloud/.../changes` endpoint is incremental and only runs when the status revision reports newer character data.

The user subsequently supplied the leading D1 Insights query, confirming the completion-timing hydration scan as a major contributor. The supplied row is documented below; the remaining rows in the Top Queries table are still needed to determine whether other statements also account for a material share of the total.

## r02 completion-timing hydration hotspot — production query evidence supplied 2026-12-11

The user supplied the highest D1 Insights query for the current spike. Its shape matched the exact SQL in `hydrateCharacterProgress()` in `functions/_utils/character-storage.js`:

```sql
SELECT o.character_name, t.week_key, t.task_key, t.task_name, t.state, t.at,
       t.owner_key, d.task_name AS definition_name
FROM character_completion_timing t
JOIN character_owners o ON o.character_key = t.character_key
LEFT JOIN tracker_task_definitions d ON d.task_key = t.task_key
WHERE t.at >= ? AND t.at >= ?
ORDER BY t.week_key, o.character_name
```

The user-reported query metrics were 13.14M Rows Read across 1,174 executions (48.37% in the displayed query report). That is approximately 11,192 rows read per execution. The matching function is invoked by both the canonical full-snapshot `/api/cloud/b/pantheon-main/latest` route and the canonical full-record GET route. Consequently, every full snapshot reread the same guild-wide last-42-day completion-timing slice. This is the directly evidenced read amplifier; the earlier Online Roster explanation was not the explanation for this top query.

### Repair included in the same r02 label

- Consolidated the two identical lower-bound checks into one `t.at >= MAX(42-day cutoff, analytics-history-cleared timestamp)` condition.
- Removed the SQL `ORDER BY`; the result is immediately folded into a keyed JavaScript object, so ordering is unnecessary.
- Added a shared five-minute Cloudflare Cache API entry for the guild-wide timing slice, keyed by migration generation and analytics-clear timestamp.
- Added an in-isolate in-flight promise so concurrent cache misses do not independently execute the same timing query.
- The cache payload retains the character-storage revision captured when the timing rows were loaded. When a full snapshot reuses older cached timing rows, it returns that older revision cursor. The existing incremental `/changes` path therefore replays cell/timing/activity changes committed since the cached snapshot. This is deliberate and avoids silently treating stale timing data as current.
- Full-snapshot responses expose `X-Pantheon-Timing-Snapshot-Cache: HIT|MISS` for post-deployment verification.
- No D1 schema, index, stored data, account binding, authentication, or migration changes are required.

`completion-timing-hydration-cache.test.mjs` verifies that a cold hydration performs the timing query once, a warm hydration performs no second timing query, the cached cursor remains older when the storage revision advances, and the query no longer has the duplicated lower bound or unnecessary sort.

### Expected impact and remaining verification

The user's reported query averaged about 11.2k rows read per execution. Within one Cloudflare data centre, repeated full snapshots during the five-minute cache lifetime should reuse one timing slice rather than each triggering that same scan. Cache entries are data-centre-local, and each deployment has its own Worker-version cache namespace; the actual post-deploy hit rate must be verified from the `X-Pantheon-Timing-Snapshot-Cache` header and D1 Insights. The cache cannot reverse any rows already read, and this fix does not assert that no other high-read query exists. After deployment, recheck Top Queries by Rows Read over a comparable time window; any newly exposed second-place query should be investigated next.
