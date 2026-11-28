# Pantheon Tools r67 — GitHub Deployment

1. Extract `Pantheon_Tools_v1.6.9-r67_GITHUB_PACKAGE.zip`.
2. Copy the package contents into your existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep `.git` and repository-only files that are not in the package.
3. Commit and push to the existing Cloudflare Pages production branch.
4. Confirm the production deployment succeeds and `https://dntrckr.pages.dev/version.json` reports `1.6.9-r67`.

Example:

```bash
git add -A
git commit -m "Pantheon Tools r67 - compact Events banner without workspace shift"
git push origin main
```

Use your configured production branch if it is not `main`.

## What changed

The Events strip is now a 24px full-width overlay immediately below the measured fixed toolbar (22px on narrow screens). It uses the existing top padding of the page shell; it does not add body padding, shell margin, page offset, or a black spacer. The workspace remains at its original position. The strip is non-interactive and cannot block tracker controls.

No D1 migration, manual SQL, Worker, new secret, OAuth change, or browser-storage reset is required.
