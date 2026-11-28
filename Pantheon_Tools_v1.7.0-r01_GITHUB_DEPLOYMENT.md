# Pantheon Tools 1.7.0-r01 — GitHub deployment

## Deploy

1. Download and extract `Pantheon_Tools_v1.7.0-r01_GITHUB_PACKAGE.zip`.
2. Copy the extracted root contents into the existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep the `.git` folder and repository-only files that are not included in the package.
3. Commit and push to the branch already configured as the Cloudflare Pages production branch.

Example:

```bash
git add -A
git commit -m "Pantheon Tools 1.7.0-r01 - r58 baseline and D1 read containment"
git push origin main
```

Replace `main` if the production branch has a different name. Cloudflare Pages should build automatically from the connected GitHub branch.

4. In Cloudflare Pages → `dntrckr` → Deployments, confirm the production deployment succeeds.
5. Confirm `https://dntrckr.pages.dev/version.json` reports:

```json
{
  "build": "1.7.0-r01",
  "version": "v1.7.0-r01"
}
```

## Important timing note for a nearly exhausted D1 Free allowance

A rollback does not refund rows already read during the current day. Cloudflare resets the Free daily row-read allowance at midnight UTC. If the current usage is still close to 5 million, wait until after that daily reset before deploying and testing this release. Do not deploy multiple versions or repeatedly refresh during the remaining allowance window.

## Preserved configuration and data

- Keep the existing Cloudflare Pages project and production branch.
- Keep the existing D1 database and `PANTHEON_DB` binding.
- Keep the current Discord OAuth client ID/secret, bootstrap admin settings, and all other environment variables.
- Do not create a new Pages project or database.
- Do not clear browser storage, delete sessions, reset D1, run destructive SQL, or remove the old Tracker record.

## Schema upgrade

The application performs a one-time additive storage upgrade from schema version 1 to 2 when the existing administrator provisioning path first runs. It adds the weekly archive/reset-state tables if absent and creates missing indexes with `IF NOT EXISTS`. It does not drop or rebuild r58 indexes, erase existing rows, or backfill the full Tracker. No manual SQL or separate Worker deployment is required.

## What changes operationally

- Member checkbox saves remain owner-scoped, immediate, per-character, capped at 40 edits per request, and acknowledged by D1. Pending local saves continue to retry.
- Other members' changes can take up to 2 minutes to appear while Tracker is open and up to 5 minutes elsewhere.
- Presence/member-list updates refresh every 5 minutes. The last known avatar is used for offline members. Forum, Messages, Presence and Profiles share a 30-second cache of minimal member-directory fields; it never includes private cells or message content.
- The weekly reset remains on Saturday at 09:00 Manila time. Inactive members catch up when they return; this package does not include the deferred scheduled Reset Worker.
- No new secret, Cron Trigger, or separate Worker setup is required.

## Post-deployment checks

1. Check `/version.json` for `1.7.0-r01`.
2. Open Tracker and confirm your own registered characters can still be edited.
3. Confirm other members' checkboxes and bounty notes remain read-only in Admin View/View As.
4. Make one test checkbox change on your own character and verify it receives a server acknowledgement.
5. Verify the forum GIF, Activity Insights, Salary Calculator Clear button, and Events banner.
6. Member-directory and presence cache entries are local to each Cloudflare data centre and expire within 30–60 seconds. A roster/profile change can therefore take up to 30 seconds to appear through Forum, Messages, Presence or Profiles.
7. Watch Cloudflare D1 → Insights → Rows Read and Top Queries by Rows Read. Compare against the same period and similar number of open tabs. If the counter continues rising unusually fast, inspect the live top query before making more code changes.

No live production D1 test or deployment was performed while preparing this package.
