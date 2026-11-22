# Deploy Pantheon Tools v1.6.9-r53

Deploy the complete extracted package to the existing Cloudflare Pages project `dntrckr` using the established Wrangler or connected Git workflow.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing D1 binding, Discord OAuth settings, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, or clear browser storage. This release does not require a D1 migration or manual SQL.

After deployment, confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r53`. The app version, auto-refresh `CURRENT_BUILD`, and `version.json` markers are synchronized.

## Guild Forum GIF verification

1. Sign in and open Guild Forum.
2. Create a post with a small animated `.gif` file (1 MiB or smaller). Confirm the preview animates and the published post continues animating after reload.
3. Open the post replies and attach an animated GIF to a reply. Confirm the reply preview and published reply animate.
4. Try a static JPEG/PNG/WebP upload and confirm the existing optimization flow still works.
5. Try a GIF larger than 1 MiB; the composer should reject it before upload.
6. Confirm existing post/reply edit and remove permissions remain unchanged.

GIFs are stored in their original bytes in the existing `image_data` / `image_mime` columns. The 1 MiB limit is selected to remain safely below Cloudflare D1's documented 2,000,000-byte maximum row size after base64 encoding. No schema change is needed.
