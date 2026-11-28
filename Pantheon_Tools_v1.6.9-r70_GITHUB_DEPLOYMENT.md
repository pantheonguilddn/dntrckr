# Pantheon Tools v1.6.9-r70 — GitHub Deployment

This corrective release fixes the r69 older-cached-page warning. In r69, the document title, application release marker, and `/version.json` identified r69, but the auto-refresh checker still identified the loaded page as r68. The checker interpreted r69 as newer than the page and could show the reload-paused warning.

r70 fixes the mismatch and removes the duplicated version source: the auto-refresh checker now derives its current build directly from `PANTHEON_TOOLS_VERSION`. A stronger regression test compares the document title, application marker, and version manifest, and asserts that the refresh checker uses that same application marker. The banner layout tests now target the actual banner IDs used in the deployed HTML instead of stale r68 IDs.

## Deploy

1. Extract this package into the existing `pantheonguilddn/dntrckr` repository, replacing corresponding files.
2. Preserve the `.git` directory and all existing Cloudflare bindings, secrets, and repository configuration.
3. Commit and push to the connected production branch.
4. Wait for the Cloudflare Pages production deployment to succeed.
5. Open `https://dntrckr.pages.dev/version.json` and confirm `build` is `1.6.9-r70` and `version` is `v1.6.9-r70`.

No D1 migration, SQL command, database reset, Worker setup, new secret, or Discord reauthorization is required. Do not clear browser storage.

No tracker task data, reset behavior, Discord session duration, or Events banner functionality is intentionally changed in this release.
