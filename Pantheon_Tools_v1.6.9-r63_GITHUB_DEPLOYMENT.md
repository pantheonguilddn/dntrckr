# Pantheon Tools v1.6.9-r63 — GitHub deployment

This package updates the existing `pantheonguilddn/dntrckr` repository and Cloudflare Pages project `dntrckr`.

## Deploy

1. Extract the ZIP.
2. Copy/replace the package contents into your existing local `dntrckr` repository root. Keep the `.git` directory; do not create a nested release folder.
3. Commit and push to the same production branch already connected to Cloudflare Pages.
4. Wait for the Cloudflare Pages deployment to complete. Check `https://dntrckr.pages.dev/version.json`; it should report `1.6.9-r63`.

Example:

```bash
git add -A
git commit -m "Pantheon Tools r63 - weekly reset and events banner fixes"
git push origin main
```

Replace `main` if your Pages project uses another production branch. No Wrangler CLI, separate Worker deployment, new Cloudflare secret, manual SQL, D1 reset, or browser-storage clearing is required. Preserve the existing `PANTHEON_DB` binding, Discord OAuth settings, and all existing secrets.

## What changed

- Active tabs run a server-clock-anchored weekly reset check at Saturday 09:00 Manila time and recover when a throttled/suspended tab becomes visible.
- A reset now waits for the authenticated owner's character roster and character storage readiness; it does not advance reset markers prematurely.
- Reset reconciliation no longer races shared-record hydration. Failed attempts retry at a controlled cadence instead of replacing the retry with a rapid due-timer loop.
- Legacy owner roster links are resolved when the Member Directory record contains a roster ID/name but not a duplicated character array.
- The weekly archive is synced even when archiving is the only change, and the report prompt is checked again after authoritative data refresh.
- Discord sessions now have a 30-day lifetime with rolling renewal, so weekly visits do not repeatedly hit the old 7-day expiry. An already-expired session from an older release may require one sign-in after this update.
- The thin green Events announcement strip remains visible at the top of Overview. It rotates through active and upcoming configured events and updates countdowns; with no scheduled event, it shows a persistent guild notice.

## Reset limitation while the separate Worker is deferred

Each member's active browser resets only that authenticated member's own registered characters. If a member has been offline, their old week is cleared when they return and the app catches up before completing reconciliation. If every member is offline, no background Cloudflare service runs in this release; their data is reconciled when they next open Pantheon. This package does not give administrators permission to edit another member's checkboxes.

## Validation and deployment status

Local syntax, reset-engine, client reset regression, session renewal, and ZIP integrity checks should be run before deployment. This package is not deployed and has not been tested against the live D1 database.
