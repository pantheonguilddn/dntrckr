# Pantheon Tools v1.6.9-r72

## Emergency D1 rows-read containment

This is a read-volume reduction release based on recurring API paths identified in r70/r71. It does not delete or compact Tracker data, does not alter checkbox writes, and does not change ownership or reset semantics.

### Reduced polling
- Shared revision checks: every 120 seconds while Tracker is open and every 300 seconds on other pages. Repeated focus/navigation checks are throttled to one per 60 seconds. Own checkbox saves remain immediate.
- Presence list: every 5 minutes with a 4-minute client duplicate-request guard. Presence heartbeat: every 90 seconds; the online freshness window is extended to 210 seconds to tolerate one missed heartbeat.
- Reset watchdogs still use the calibrated guild clock; reset cell writes and owner-scoped save acknowledgements remain unchanged.

### Shared edge caches
- Authenticated session lookup: 15-second per-token edge cache. Account disablement, role changes, or logout revocation can take up to 15 seconds to propagate at a Cloudflare edge; no cache is used for save/write operations or OAuth creation/deletion.
- Tracker status metadata: 10-second edge cache, with a fresh serverTime applied on cache hits.
- Tracker incremental change deltas: 15-second edge cache keyed by the exact last-seen revision; safe for all authenticated guild Tracker viewers.
- Guild presence/profile list: 60-second edge cache after authentication.

The Pages API middleware still authenticates every request before shared endpoint caches are consulted. The full Tracker record, member-specific writes, forum, messages, weekly archives, and activity events are not cached as shared responses. No new D1 schema, migration, secret, binding, Worker, or database reset is required.

### Expected freshness
- Other members' checkbox changes may take up to about 2 minutes to appear while Tracker is open, and up to 5 minutes on other pages. A user’s own saves remain immediate and acknowledged.
- Presence-list display may be up to about 6 minutes old (client refresh plus the short shared edge cache); the per-user heartbeat continues every 90 seconds.
- Role/session revocation cache lifetime is at most 15 seconds.

### Important diagnosis
This release reduces known repetitive read paths, but the precise top SQL query must still be confirmed in Cloudflare D1 Metrics → Insights. D1 Rows Read counts rows scanned, not just rows returned. After deploying, compare the next daily usage curve and inspect the highest-read query before considering indexes or data changes. Close old tabs while deploying; no one needs to clear browser storage or log out.

### Validation
Covers all existing reset, owner, Discord session, release-marker and Events banner suites, plus cache-hit tests proving session/status/presence and revision-delta handlers skip D1 on valid edge-cache hits.
