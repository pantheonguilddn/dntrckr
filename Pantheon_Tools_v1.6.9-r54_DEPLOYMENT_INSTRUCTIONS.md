# Deploy Pantheon Tools v1.6.9-r54

Deploy the complete extracted package to the existing Cloudflare Pages project `dntrckr` using the established Wrangler or connected Git workflow.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing `PANTHEON_DB` D1 binding, Discord OAuth settings, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, or run manual SQL.

After deployment, confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r54`. The app version, auto-refresh `CURRENT_BUILD`, and `version.json` markers are synchronized.

## Guild Forum GIF verification

1. Upload an animated GIF up to 8 MiB to a new post, with and without caption text. Confirm the preview animates and remains animated after publishing and reloading.
2. Attach a GIF to a reply and a nested reply, including a GIF-only reply. Confirm each appears in the discussion and remains animated after reopening the thread.
3. Try a GIF over 8 MiB and a renamed non-GIF file; the composer/API should reject each with a clear validation message.
4. Confirm existing JPEG/PNG/WebP photos still upload and display normally.
5. Confirm earlier GIF posts/replies remain visible.
6. Remove a test post and confirm its GIF chunks are removed along with the post and replies.

The first forum API request after r54 deploy creates `guild_forum_attachment_chunks` automatically. Existing forum tables and rows are preserved. GIF bytes are stored in 256 KiB D1 BLOB chunks, keeping every chunk below D1's per-row limit. No R2 binding or external service is required.

## Weekly reset recovery verification

1. Have a regular member who missed Saturday's reset open Pantheon after the r54 deployment.
2. Confirm their own old weekly checkmarks, stale daily completions, and old bounty notes are cleared on the first normal load/sync.
3. Confirm work saved after the scheduled reset boundary remains unchanged.
4. Refresh or reopen on a second device and confirm the reset persists after the character-cell save is acknowledged.
5. Confirm another member's characters remain unchanged when a normal member session performs the repair.

The repair uses the guild's scheduled reset boundary and each cell's server timestamp. Members do not need to be online on Saturday; their stale cells are reconciled the next time they open Pantheon and complete a normal sync. Existing history is preserved, and multiple missed weeks are not mislabeled as one clean weekly archive.
