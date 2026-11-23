# Deployment — Pantheon Tools v1.6.9-r58

Deploy the complete package contents to the existing Cloudflare Pages project `dntrckr`.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the existing `PANTHEON_DB` D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, replace the database, or run destructive SQL.

## What changes in r58

- Admin role no longer grants the ability to change another member's checkboxes or bounty notes.
- An admin remains able to edit their own registered characters as the authenticated roster participant.
- All member progress remains visible to administrators. Existing Admin tools and shared guild configuration permissions remain available.
- The browser disables foreign progress controls, and the D1 cell-save endpoint rejects foreign edits even when an older client sends `X-Pantheon-Admin-Mode: 1`.
- Legacy whole-record sync preserves other members' progress, timing history, and per-member reset markers. Guild-wide reset boundaries remain system-managed. Old unconfirmed foreign-character save requests in the local pending queue are discarded at startup, followed by a canonical remote sync.
- Daily/weekly catch-up resets now apply only to the authenticated account's own registered characters. A member's catch-up runs on that member's next Pantheon open/sync; Admin View no longer triggers a guild-wide reset.

No manual D1 migration or SQL step is required. This release makes no schema change. Existing D1 data, forum attachments, app secrets, and user configuration are retained.

## Post-deployment checklist

1. Open `https://dntrckr.pages.dev/version.json` and confirm the build reports `1.6.9-r58`.
2. Sign in as the administrator. Confirm Admin View still exposes existing administration tools.
3. Open the Tracker without View As. Your own registered characters should remain editable. Other members' checkboxes and bounty notes should be disabled/read-only.
4. Enter View As for another member. Confirm that the preview is read-only.
5. Sign in with a regular member account and confirm that member can still check and save their own registered characters.
6. Confirm other members' progress remains visible and does not change when the administrator refreshes or switches Admin View on/off.
7. Confirm the forum GIF display, Salary Calculator Clear button, and Overview Activity Insights remain present.

## Reset behavior to be aware of

Pantheon retains its Manila-time Saturday 09:00 weekly reset and timestamp-protected catch-up. The reset is now executed for a member's own registered characters when that member next opens/synchronizes the app. It deliberately no longer relies on an administrator opening the app to reset everyone else's characters. This build does not add a Cloudflare Cron Trigger or other scheduled service. Until an inactive member next synchronizes, their prior cell values may still be visible in aggregate views; those values are not changed by an administrator session.

## Safety note

If an administrator previously used r57 or older Admin View to change another member's checkboxes, unconfirmed pending requests for those foreign characters are discarded locally on the first r58 startup and the server's saved values are reloaded. Confirmed server values are not deleted or reset by this cleanup.

No live production D1 test or deployment was performed while preparing this package.
