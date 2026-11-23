# Deployment — Pantheon Tools v1.6.9-r58

Deploy the complete package contents to the existing Cloudflare Pages project `dntrckr`.

```powershell
npx wrangler pages deploy . --project-name=dntrckr
```

Keep the current `PANTHEON_DB` D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. Do not create a new Pages project, reset D1, clear browser storage, replace the database, or run destructive SQL.

## r58 permission and sync update

- Character checkboxes and bounty notes are editable only by the authenticated owner of that registered character. Admin View does not override this.
- The bootstrap administrator can still edit their own registered characters as a participant. Other members remain visible to admins, and the existing Admin tools remain available.
- Server-side D1 authorization rejects foreign progress writes even if an older browser sends the former Admin View override header.
- Pending foreign-character edits from older local queues are discarded at startup, then canonical server progress is reloaded.
- Automatic daily/weekly catch-up touches only the authenticated member's own registered characters and uses the existing Manila reset boundaries. Each member catches up on their next open/sync; Admin View no longer performs a guild-wide reset.

No D1 schema migration, manual SQL, or browser-storage clearing is required. See `Pantheon_Tools_v1.6.9-r58_DEPLOYMENT_INSTRUCTIONS.md` for the post-deployment checklist and reset behavior.

r57 Activity Insights, r56 GIF and Salary Calculator fixes, and prior forum/profile features remain included. The package was checked locally; it was not deployed or tested against the live Cloudflare D1 database.
