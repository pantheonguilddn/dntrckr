# Deployment — Pantheon Tools v1.6.9-r55

Deploy the complete extracted package to the existing Cloudflare Pages project `dntrckr` using the established Wrangler or connected Git workflow.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing `PANTHEON_DB` D1 binding, Discord OAuth settings, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, or run manual SQL. This release requires no D1 migration.

After deployment, confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r55`. The page title, `PANTHEON_TOOLS_VERSION`, auto-refresh `CURRENT_BUILD`, and `version.json` markers are synchronized.

## Verify Guild Forum GIF playback

1. Open an existing r54 GIF post. It should display inline and animate; no re-upload is required.
2. Open a thread containing an r54 GIF reply or nested reply. It should display and animate as well.
3. Publish a new GIF post and a GIF reply, then refresh the page and confirm both still display.
4. Confirm JPEG/PNG/WebP attachments still render normally.

The fix is in the D1 BLOB read decoder: it now supports Cloudflare D1's numeric-array representation. Existing attachment bytes are not modified.

## Weekly reset recovery retained

The r54 missed-reset repair is preserved. A member who missed Saturday should open Pantheon and allow the normal sync/save acknowledgement to finish. Their stale pre-reset weekly/daily task cells and bounty notes are reconciled; any work timestamped after the reset boundary is preserved. Other members' current-week progress is not affected. No manual uncheck or browser-storage clearing is required.
