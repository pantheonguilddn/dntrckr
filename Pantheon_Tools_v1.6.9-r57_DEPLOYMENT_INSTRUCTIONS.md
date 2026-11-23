# Deployment — Pantheon Tools v1.6.9-r57

Deploy the complete package contents to the existing Cloudflare Pages project `dntrckr`.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the current `PANTHEON_DB` D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, or replace the database.

## D1 setup

No manual D1 console step is required. The new `character_activity_events` and `character_activity_meta` tables are additive and are created idempotently by the authenticated Tracker status/storage path. The existing tables and records are not dropped or rewritten. `schema.sql` includes the matching definitions for reference and fresh installations; do not run destructive SQL or reset the existing database.

## After deployment

1. Open `https://dntrckr.pages.dev/version.json` and confirm the build reports `1.6.9-r57`.
2. Sign in normally and allow the Tracker to finish its initial status and character-storage sync.
3. Mark an eligible weekly task complete on one of your own registered characters. After its save is confirmed, the new Activity Rhythm insight can use its exact timestamp.
4. As more checkboxes are recorded, the carousel can show the busiest Manila-time day, the characters most active on that day, character coverage differences, and later-week concentration.
5. Do not expect a late-week/cramming insight from the first partial week after deployment. A full event-tracked weekly cycle is required. The current week may temporarily include explicitly labelled estimates from older saved cell timestamps.
6. Confirm the forum GIF rendering and Salary Calculator Clear behavior from r56 remain present.

The activity log retains 42 days. Check-in timestamps describe when checkboxes were marked, not how long someone played. No live deployment or production D1 test was performed while preparing this package.
