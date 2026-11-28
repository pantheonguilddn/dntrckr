# Pantheon Tools r69 — GitHub Deployment

1. Download and extract `Pantheon_Tools_v1.6.9-r69_GITHUB_PACKAGE.zip`.
2. Copy the extracted root contents into your existing `pantheonguilddn/dntrckr` repository, replacing corresponding files. Keep `.git` and repository-only configuration files.
3. Commit and push to the production branch connected to Cloudflare Pages.
4. Confirm the production deployment succeeds and `/version.json` reports `1.6.9-r69`.

No manual Wrangler deployment, Cloudflare Worker setup, D1 migration, SQL, or new secret is required for this banner-only release.

## What changed

The Events strip now groups active announcements under one `LIVE EVENT` label, then a single `|` divider, then scheduled announcements under one fading yellow `UP NEXT` label. Event items are separated with a dot. No repeated category labels or carousel rotation.

The webpage content moves down by 24px to clear the banner. On desktop, only the main workspace column moves; the sidebar remains where it is. On tablet/mobile, the app shell starts below the banner to keep navigation unobstructed.

## Verify

- Check `/version.json` for `1.6.9-r69`.
- Confirm the banner shows one `LIVE EVENT` label (when an event is active), one `UP NEXT` label (when scheduled events exist), and one divider between groups.
- Confirm the `UP NEXT` label fades gently and is yellow.
- Confirm the workspace sits just below the banner without any large black spacer.

No live deployment has been performed by this package preparation.
