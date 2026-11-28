# Pantheon Tools r69

## Event banner refinements

- Groups all active announcements beneath a single **LIVE EVENT** label.
- Groups all scheduled announcements beneath a single **UP NEXT** label.
- Uses one vertical divider between the two categories; event names within a category use a subtle dot separator.
- The UP NEXT category uses a gentle fade pulse and yellow text to distinguish scheduled events from ongoing events.
- Keeps countdowns updated every 30 seconds without rotating or reordering announcements.
- When there are no events, shows a single GUILD NOTICE fallback.
- Adds a 24px workspace offset below the banner. On desktop, only the workspace column moves; the navigation/presence sidebar remains in place. On tablet/mobile, the shell starts below the fixed banner so the nav is not covered.
- Keeps the existing r68 sidebar-aware horizontal alignment and slim 24px/22px banner dimensions.

## Deployment

Replace the corresponding files in `pantheonguilddn/dntrckr`, preserve `.git` and any repository-only settings, then commit and push to the connected production branch. Cloudflare Pages deploys from GitHub as usual.

No D1 migration, schema change, new secret, Worker, or manual SQL is required for r69.

## Validation

- Release title, in-app version constant, and `version.json` all match r69.
- Event groups render without repeated category labels.
- Empty, live-only, upcoming-only, and mixed live/upcoming states are covered by source-level regression tests.
- UP NEXT fade respects `prefers-reduced-motion`.
- Workspace offset applies only to the content area on desktop; mobile/tablet shell offset prevents banner overlap.
- JavaScript syntax and ZIP integrity checks passed.

Not deployed or visually verified against the live Cloudflare site.
