# Pantheon Tools r66 — GitHub Deployment

1. Extract `Pantheon_Tools_v1.6.9-r66_GITHUB_PACKAGE.zip`.
2. Copy the package contents into your existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep `.git` and repository-only files that are not in the package.
3. Commit and push to the existing Cloudflare Pages production branch.
4. In Cloudflare Pages → `dntrckr` → Deployments, confirm the production deployment succeeds.
5. Confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r66`.
6. Open Pantheon normally. Do not clear browser storage, delete cookies, reset D1, or run SQL.

Example commands:

```bash
git add -A
git commit -m "Pantheon Tools r66 - fix global events banner visibility"
git push origin main
```

Use your configured production branch if it is not `main`.

## Why r65's banner was invisible

The r65 announcement markup was present but placed at document coordinate zero, underneath the fixed 72px toolbar (`z-index:1200`). Its own `z-index:45` could not bring it above that toolbar. r66 pins the banner below the toolbar (`z-index:1190`), reserves matching space in the document flow, and measures toolbar height with `ResizeObserver` so wrapped mobile toolbars are handled too.

No new secret, Worker, D1 binding, schema change, manual SQL, OAuth change, or browser-storage reset is required.
