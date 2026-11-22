# Deployment — Pantheon Tools v1.6.9-r56

Deploy the complete extracted package to the existing Cloudflare Pages project `dntrckr` using the established Wrangler or connected Git workflow.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing `PANTHEON_DB` D1 binding, Discord OAuth settings, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, or run manual SQL. This release requires no D1 migration.

After deployment, confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r56`. The page title, `PANTHEON_TOOLS_VERSION`, auto-refresh `CURRENT_BUILD`, and `version.json` markers are synchronized.

## Included fixes

- Guild Forum GIFs now reconstruct D1 BLOB chunks returned as numeric arrays, and the legacy base64-chunk marker remains supported. The API verifies the stored byte count and GIF signature before serving an inline `image/gif` response. Existing GIF posts/replies do not need to be re-uploaded.
- Salary Calculator now has a Clear button. It clears income/stamp entries, restores 8 members, 5g stamp rate, and 5% holder cut, then recalculates the receipt.
- The r54 automatic weekly/daily reset recovery is preserved. A member who missed Saturday should open Pantheon and let the normal sync/save acknowledgement finish.

## Verification

Open an existing GIF post and a reply/nested reply after deployment and confirm each animates. Publish one new GIF post and reply, refresh, and verify them again. For Salary Calculator, enter temporary values and press Clear; confirm the defaults and zeroed receipt return. JPEG/PNG/WebP rendering is retained.

No live Cloudflare deployment or production D1 test was performed.
