# Pantheon Tools v1.6.9-r70

## Fix: stale release checker in r69

The r69 package had a split version identity: title, application marker, and `/version.json` reported r69, while the automatic refresh checker still carried the r68 literal. That made the current r69 page believe it was older than the manifest and show the cached-page / reload-paused notice.

r70 makes the auto-refresh checker derive its build directly from the single application version constant. The regression test now verifies title, app marker, manifest, and refresh-checker source as one connected contract. It also corrects stale r68 IDs in the banner-layout regression tests so the tests inspect the actual r69 banner implementation. The Admin Console document title is aligned to r70 as well.

No data schema, D1 data, weekly reset behavior, session duration, forum attachment handling, or event banner display behavior is changed.
