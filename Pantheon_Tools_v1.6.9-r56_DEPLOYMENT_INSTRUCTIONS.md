# Deployment — Pantheon Tools v1.6.9-r56

Deploy the complete extracted package to the existing Cloudflare Pages project `dntrckr` using the established Wrangler or connected Git workflow.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing `PANTHEON_DB` D1 binding, Discord OAuth settings, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, or run manual SQL. This release requires no D1 migration.

After deployment, confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r56`. The page title, `PANTHEON_TOOLS_VERSION`, auto-refresh `CURRENT_BUILD`, and `version.json` markers are synchronized.

## Verify forum GIF playback

1. Open an existing r54/r55 GIF post. It should display inline and animate; do not re-upload it.
2. Open a thread containing a GIF reply or nested reply and confirm it displays and animates.
3. Publish a new GIF post and a GIF reply, refresh the page, and confirm both still display.
4. Confirm JPEG, PNG, and WebP attachments still render.

If an attachment still fails after r56 is confirmed active, note whether it is a post, reply, or nested reply and send the browser's Network response status for `/api/forum?imageFor=...` or `/api/forum?commentImageFor=...`. Do not clear D1 or browser storage.

## Verify Salary Calculator Clear

Open Salary Calculator and enter test values. Select **Clear**. Income and stamps should be blank; party size, stamp rate, and salary-holder cut should return to 8, 5g, and 5%; the receipt should update immediately.

## Weekly reset recovery retained

The r54 missed-reset recovery remains unchanged. Members who missed Saturday should open Pantheon and allow the normal sync/save acknowledgement to finish. No manual uncheck or browser-storage clearing is required.
