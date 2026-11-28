# Pantheon Tools v1.6.9-r63

## Weekly reset reliability

- Reconciles weekly tasks against Saturday 09:00 Manila time using server-calibrated time.
- Keeps a due reset boundary pending until character storage and the authenticated owner's roster are loaded.
- Resets only explicitly registered characters belonging to the signed-in member. Legacy roster linkage is supported.
- Avoids racing a shared-record refresh and prevents retry timers from being overwritten by rapid due callbacks.
- Waits for shared record and per-character cell-write acknowledgements before marking the boundary reconciled.
- Rechecks the weekly report after reset reconciliation and after remote refresh, so the report can appear on the first successful load rather than requiring a second manual refresh.
- Preserves check-ins made at or after the boundary.

## Discord sessions

- New sessions last 30 days.
- Requests renew a session when 14 days or less remain, using a rolling 30-day expiry.
- A session already expired under the old 7-day policy cannot be renewed and requires one sign-in after deploying this release.

## Events announcement strip

- Thin green banner at the top of Overview, always visible.
- Rotates through currently active and upcoming event messages every 7 seconds when multiple events are configured.
- Countdown labels refresh every 30 seconds.
- Falls back to a persistent guild notice when no events are scheduled.

## Deployment scope

This is a GitHub/Cloudflare Pages-only release. The separate scheduled Reset Worker remains deferred at the user's request. Active sessions reset their own characters at the weekly boundary; inactive members catch up when they return. Fully unattended guild-wide resets require a separate scheduled service and are not claimed in this release.

No D1 migration, data reset, or browser-storage clearing is required. Keep existing Cloudflare bindings and OAuth secrets unchanged.
