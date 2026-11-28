# Pantheon Tools r65 — GitHub Deployment

## Deploy

1. Download and extract `Pantheon_Tools_v1.6.9-r65_GITHUB_PACKAGE.zip`.
2. Copy the package contents into the existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep the `.git` folder and any repository-only files that are not included in the package.
3. Commit and push to the branch configured as the Cloudflare Pages production branch.
4. In Cloudflare Pages → `dntrckr` → Deployments, confirm the new production deployment succeeds.
5. Confirm `https://dntrckr.pages.dev/version.json` returns `1.6.9-r65` for both `build` and `version` (with the `v` prefix on `version`).
6. Open Pantheon normally. Do not clear browser storage, delete cookies, reset D1, or run SQL.

Example Git commands:

```bash
git add -A
git commit -m "Pantheon Tools r65 - fix refresh and auth bounce"
git push origin main
```

Replace `main` if your Cloudflare Pages production branch has another name.

## What r65 fixes

The r64 bundle had mismatched build markers: page title r61, in-app release marker r63, auto-refresh checker r63, and version manifest r64. The auto-refresh checker therefore treated every page load as an outdated build and kept requesting reloads. r65 sets all markers to r65 and adds a one-attempt guard for a temporary Cloudflare edge-cache mismatch, preventing an endless reload cycle.

## Preserved configuration

- Existing Cloudflare Pages project and production branch.
- Existing D1 database and `PANTHEON_DB` binding.
- Discord OAuth client ID/secret and bootstrap admin settings.
- Existing member accounts, sessions, checkboxes, archives, forum attachments, and event data.

No new environment variable, Worker, secret, database migration, manual SQL, or browser-storage reset is required.

## Troubleshooting

If the site shows an old build after a successful Pages deployment, inspect the Cloudflare deployment status and `/version.json`. Do not repeatedly authorize Discord or clear storage. The new refresh guard will display a notice rather than repeatedly reload if an edge location continues serving the previous HTML shell.
