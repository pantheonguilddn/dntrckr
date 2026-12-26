# Pantheon Tools 1.7.0-r01 — contingency deployment

## Package

Use the complete `Pantheon_Tools_v1.7.0-r01_OWNERSHIP_SYNC_FIX_GITHUB_PACKAGE.zip`. Do not mix files from other packages into it. The HTML, `pantheon-intelligence.js`, `version.json`, and Cloudflare Functions are a matched release set.

## Deploy to the existing project

1. Extract the ZIP. The extracted root should directly contain `index.html`, `admin.html`, `functions/`, `pantheon-intelligence.js`, `_headers`, `version.json`, `schema.sql`, and the existing static assets.
2. Replace the matching application files in the existing `pantheonguilddn/dntrckr` working copy / configured production branch. Preserve `.git` and any repository-only files not included in the package.
3. Deploy using the existing Cloudflare Pages Git-connected workflow. Do not create a new Pages project or point production at a new branch.
4. Wait until the Pages production deployment reports success. Existing R01 tabs should detect the newer internal deployment build within the normal version-check interval, confirm pending edits, and reload automatically. A manual `Ctrl+F5` is only a fallback if the page remains open on the previous build.
5. Verify `https://dntrckr.pages.dev/version.json` reports:

```json
{
  "version": "v1.7.0-r01",
  "build": "1.7.0-r03",
  "deploymentId": "pt-1.7.0-r03-20261226-0711"
}
```

Also confirm the page title remains `Pantheon Tools v1.7.0-r01`. The version is the user-facing release label; the build and deployment ID identify the deployed file set for auto-refresh.

## Preserve production configuration

- Keep the current Cloudflare Pages project and production branch.
- Keep the existing D1 database and `PANTHEON_DB` binding.
- Keep Discord OAuth client ID/secret, bootstrap-admin settings, and all existing environment variables.
- Do not clear local storage, delete sessions, reset D1, remove the main Tracker record, run destructive SQL, or create a separate Worker/Cron Trigger.
- `schema.sql` is included as a reference only; this package requires no manual SQL step.

## Weekly analytics ownership safeguard

The client and server now use the same ownership rule for characters held by the signed-in Member Roster entry and its uniquely linked Tracker roster. This repairs false 403s during weekly analytics saves for valid legacy roster-only characters. The server still rejects edits to other members' characters and fails closed when a legacy roster-name match is ambiguous. No D1 schema change or manual SQL is needed.

## CPU and loading-state safeguards

This package contains a 60-second edge cache for the complete hydrated `/latest` response, a 300-row-per-feed cap for incremental `/changes` (900 rows total per invocation), and revision-safe pagination. It also removes table-wide count scans from routine admin readiness, bounds the browser readiness/full/delta requests with timeouts, avoids a second full snapshot when a local snapshot is already available, and backs off after repeated cloud-sync failures. These measures target the known expensive Tracker paths; they cannot guarantee the account-wide Workers CPU quota will never be reached.

## Online Roster membership and refresh

The Online Roster is a Discord-account presence list. Its account rows come from enabled `allowed_users` records, and online/offline status comes from `user_presence` heartbeats. The Member Roster (`settings.memberDirectory`) is a separate character/owner registry. Adding a Member Roster entry and its characters alone does not approve a Discord account or create a presence identity.

For a new person to appear in the Online Roster, add/enable their numeric Discord ID in Admin Console → Allowlist. To show their Pantheon name and registered characters on that account, link the enabled Discord ID to the correct Member Roster owner in the ownership audit. They will appear as Offline until they sign in and send a presence heartbeat; after that they appear as Online.

This package now invalidates the directory and presence cache in the current Cloudflare data centre after committed Member Roster changes, character registration edits, owner-link changes, display-name updates, and allowlist additions/removals. Other data centres retain their bounded five-minute cache expiry, because Cloudflare Cache API entries are local to each data centre.

## Low-allowance contingency

A rollback cannot refund rows already read during the current UTC day. Avoid repeated test deployments and repeated refreshes while the allowance is nearly exhausted. After deployment, make one normal load and verify the release marker. Monitor D1 → Insights → Top Queries by Rows Read and compare the query mix after cache warm-up. The five-minute caches are local to each Cloudflare data centre, so this release reduces repeated reads but cannot guarantee zero cold-cache reads or a globally fixed daily total.

## Post-deployment smoke check

- Confirm the Tracker indicator leaves “Checking…” and reports either the last successful check or a bounded retry message if Cloudflare is unavailable.
- In Network, a normal Tracker refresh should primarily use `/status`; `/latest` should be needed only for a missing local snapshot, a shared-record change, or a structural invalidation. `/changes` may return multiple bounded pages when catching up from an old cursor.

- Open the Tracker and confirm registered characters and progress appear.
- Make one checkbox edit on a character you own and confirm it saves.
- Confirm another member's progress remains read-only in Admin/View As.
- Open Guild Presence from the left rail, close it using ×, then reopen it from the same rail button.
- Confirm Activity Insights renders and Member Profile / Tracker preview remain available.
