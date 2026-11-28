# Pantheon Tools 1.7.0-r01

## Release intent

This release returns to the r58 reliability baseline for character data ownership and saving, while carrying forward the later functionality members have been using. It also removes several recurring read-amplification paths. It is deliberately additive: no D1 table or index is dropped, no member data is deleted, and no bulk historical backfill is run at startup.

## Preserved core behavior from r58

- Owner-scoped checkbox and bounty-note editing enforced in both the browser and D1 API.
- Per-character writes, batches capped at 40 task edits, local pending-save outbox, server acknowledgement, and retry recovery.
- Administrator can observe member progress but cannot edit another member's checkboxes or notes; administrator can still edit their own registered characters.
- Weekly reset remains owner-scoped, uses Manila Saturday 09:00, preserves post-boundary check-ins, and archives only evidence that can be reconstructed.
- Existing D1 data, sessions, roster links, and indexes are retained.

## Later features retained

- Forum GIF binary chunk storage and inline GIF rendering, including compatibility with older attachments.
- Character Activity Insights, timestamped completion events, peak activity and character attention analysis.
- Salary Calculator Clear control.
- Persistent green Events banner with `LIVE EVENT | UP NEXT`, one label per category, upcoming fade treatment, and sidebar-aware positioning.
- 30-day rolling Discord sessions.
- Canonical single-source version marker and reload-loop protection.
- Weekly report and reset recovery improvements.

## Read-reduction changes

### Tracker synchronization

- Shared revision checks: every 120 seconds while Tracker is visible and every 300 seconds elsewhere. The local 15-second timer is only a scheduler tick; it does not send a request each tick.
- Focus/navigation bursts are coalesced. A completed reset boundary does not trigger another full Tracker snapshot on every focus or tab resume.
- Full Tracker hydration is reserved for an actual shared-record change, missing incremental cursor, or an actual reset/archive change requiring confirmation.

### Presence sidebar

- Member directory refresh: every 300 seconds, with a 60-second edge cache.
- Heartbeat: every 300 seconds, with a 270-second same-edge lease and a D1-side 270-second duplicate guard.
- Presence listing no longer executes a correlated latest-session avatar lookup for every allowed member. It uses the avatar stored with the member's last heartbeat.
- Presence API no longer runs CREATE/ALTER/INDEX DDL from request handlers. It relies on the existing r58 `user_presence` table and indexes.

### Short shared caches

- Tracker revision status: 10 seconds per Cloudflare data centre.
- Identical incremental change cursors: 15 seconds per data centre.
- Authenticated session result: 15 seconds per data centre; logout explicitly evicts the local cached token entry.
- Activity tracking start marker: 300 seconds per data centre.
- Reset task catalogue: 60 seconds per data centre.

Cloudflare's Cache API is data-centre local, not a single globally shared cache. These caches collapse bursts within a location; they do not guarantee one D1 read globally.

## D1 schema safety

- r58 indexes are preserved. No `DROP INDEX`, `DROP TABLE`, or replacement of existing data tables is included.
- A one-time schema marker upgrade from version 1 to version 2 adds `character_weekly_archives` and `tracker_system_reset_state` if absent, preserves existing rows, and marks the upgrade complete only after the additive DDL batch succeeds.
- No bulk member-cell migration or historical activity backfill is run.
- The existing 42-day activity and 90-day timing retention deletes remain indexed and scoped as before.
- No new database, D1 binding, Worker, Cron Trigger, secret, or manual SQL step is required.

## What is not claimed

This release reduces known, repeatable sources of D1 reads, especially the r58 presence-list poll and active Tracker polling. It has not been measured against the live Cloudflare D1 account. The remaining workload depends on the number of open tabs, their Cloudflare data-centre locations, actual allowed-member count, and the live Top Queries by Rows Read. Do not interpret local tests as a guarantee that the Free daily allowance can never be exceeded.

## Validation performed

- All 9 automated regression test files passed.
- All 32 Cloudflare Function JavaScript files passed Node syntax checks.
- All inline scripts in `index.html` and `admin.html` passed syntax checks.
- SQLite schema compatibility test applied the new schema over a simulated r58 database with existing representative member/session/presence/character rows. Existing row counts and values were preserved; the schema could be applied twice.
- SQLite EXPLAIN QUERY PLAN checks confirmed indexed lookups for presence, session auth, checkbox acknowledgements, retention deletes, and change-feed deltas.
- Version markers and ZIP integrity passed.

No live production D1, Discord OAuth, or browser visual test was performed during packaging.
