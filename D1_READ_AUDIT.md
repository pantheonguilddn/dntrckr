# D1 read-path audit — 1.7.0-r01 contingency

## Production signal this package targets

The user's D1 Insights sample identified three expensive `/api/cloud/b/pantheon-main/latest` hydration query shapes:

1. `character_completion_timing` joined to `character_owners`, with date filtering and ordering.
2. `character_task_cells` joined to `character_owners` and task definitions.
3. `character_activity_events` joined to `character_owners`, with date filtering and ordering.

In the reported sample these represented approximately 48.28%, 25.52%, and 9.51% of measured row reads (83.31% combined). The key issue is repeated full hydration: the same guild-wide three datasets were being scanned again when a client needed `/latest`.

## Containment included

### Combined five-minute hydration cache

`loadHydratedCharacterProgressRows()` caches cells, completion timing, and activity events as one payload for 300 seconds per Cloudflare data centre. One payload avoids independently expiring the related datasets. The cache key includes:

- migration generation (`migration_at`);
- analytics history clear boundary;
- activity tracking start marker;
- the latest full-structure revision.

A Worker-isolate in-flight map coalesces concurrent cache misses for the same key. On a miss, the rows are queried once and saved to the Cache API. On a valid hit, the three source queries are skipped.

### Cursor and invalidation correctness

The cached payload stores the storage revision that was current when it was built. The API returns the cached revision, bounded by the current revision, rather than falsely advancing the client to the latest revision. This lets `/changes` replay writes made after the cached snapshot. Structural owner/character changes bump the full invalidation revision; migration changes, history clears, and activity tracking start changes also move the cache key. This prevents stale structural snapshots from being treated as current.

### Complete `/latest` response cache

The compact, fully hydrated `/latest` response is separately cached for 60 seconds per data centre and partitioned into public and ledger-authorized variants. A warm hit needs only the small `data_records.updated_at` and storage metadata reads, plus the Cache API lookup; it avoids selecting and parsing the large `record_json`, rebuilding all hydrated character maps, and serializing the response again. A Worker-isolate in-flight map coalesces concurrent cold builds. The key follows the whole-record `updated_at` plus migration, full-structure, history-clear, and activity-start markers. Ordinary cell/timing/activity writes deliberately do not invalidate it: the cached response retains its own old storage revision, and `/changes` replays later edits.

### Bounded incremental work

`/api/cloud/b/[id]/changes` now requests at most 301 rows from each of the cell, timing, and activity feeds, maps at most 300 rows per feed (900 total), and returns a revision-safe cursor so subsequent polls can continue the backlog without falling back to a full snapshot. If more than 300 rows share one revision and the revision-only cursor cannot split them safely, the endpoint returns a retryable 503 instead of looping or silently skipping rows. The browser keeps its last good local snapshot and retries with bounded exponential backoff.

### Startup and status work

- The routine administrator character-storage readiness response reads the small storage metadata row and no longer runs table-wide `COUNT(*)` scans for cells/timing.
- The browser's readiness request has a 10-second timeout. If a local Tracker snapshot exists, a transient storage-readiness error no longer triggers another expensive `/latest` read.
- Full-record and delta fetches have explicit client timeouts. Failed status/delta/full requests preserve the prior cursors and back off up to five minutes rather than rapidly retrying.
- Returning to the Tracker no longer displays a permanent “Checking…” label when a request is skipped by the refresh cooldown; the UI restores the last-check state or displays a retry message.

## Other high-frequency paths

- Main Tracker `/status` response cache: 30 seconds.
- Incremental `/changes` response cache remains short-lived (15 seconds); checkbox writes continue through the incremental feed.
- Community member-directory cache: 300 seconds, and it carries only the minimal directory projection needed by dependent features.
- Presence GET cache: 300 seconds. The roster list is fetched only while the Online Roster panel is open and refreshed at five-minute intervals.
- Presence heartbeat: five-minute cadence with same-data-centre lease and D1 guard; presence handlers perform no DDL.
- Profile GET no longer scans `character_task_cells` to build activity, does not perform DDL, and uses the authenticated session already supplied by middleware. Profile activity/next-focus are computed from the Tracker snapshot already loaded in the tab; same-member profile-extra requests are coalesced and cached in-tab for five minutes.
- Existing session, task catalogue, reset, and retry controls remain in place.

## Owner-scoped weekly analytics compatibility

The weekly-reset client has a compatibility path for older registrations whose character names remain only in `settings.rosters`. The client and API now resolve the same roster: a unique ID match is preferred; when the ID is absent or no longer resolves, one exact and unique owner-name match may recover the link. The browser ownership sanitizer and reset target selector use this same resolver. Ambiguous name matches grant no access. This covers legacy records with stale, non-empty `trackerRosterId` values while continuing to reject changes to another owner's analytics.

A targeted regression test verifies direct ID linking, missing-ID and stale-ID recovery through one exact owner-name match, denial of another owner's character, and fail-closed behavior for ambiguous owner-name matches.

## Activity Insights read-path audit

`pantheon-intelligence.js` is a static browser helper. It operates on the Tracker snapshot and archive data already supplied to the page. It does not call fetch, XMLHttpRequest, WebSocket, IndexedDB, Cache API, D1, or a Cloudflare Function. The weighted scoring, task eligibility, historical outlier diagnostics, and momentum calculations do not add database reads or writes.

## Cache boundary and limitations

Cloudflare Workers Cache API is local to the data centre handling the request. A cache hit in one data centre does not populate every other data centre. A cold request in another location can still query D1. Cache expiry, deploys, structural invalidations, and cold isolates can also produce misses. These controls reduce repeated scans and fan-out; they do not promise a globally shared cache or a fixed maximum daily Rows Read total.

The application-side cache does not limit reads from unrelated endpoints or other D1 consumers. Live D1 Insights must be checked after deployment and cache warm-up to establish the production impact.

## Validation scope

Regression tests exercise hydration and final-snapshot cache keys, in-flight coalescing, revision-cursor replay, bounded delta pagination (including split-revision rejection), invalidation, profile read budgets, presence cadence, CPU/loading fail-safes, read-amplification safeguards, linked-roster authorization parity (including foreign-owner denial and ambiguous-match rejection), and the latest intelligence helper. They do not connect to the production Cloudflare account, emulate every edge/cache placement, measure the current production tab count, or verify actual billed D1 Rows Read.


R07 note: member-directory intent writes now hold `weeklyArchive` to the committed main-record value for that transaction, avoiding stale/rolling hydrated snapshot deletion checks. This is a record-level preservation guard; it adds no D1 tables, indexes, or queries.
