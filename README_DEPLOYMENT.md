# Deployment — Pantheon Tools v1.7.0-r02

Deploy the complete v1.7.0-r02 package to the existing Cloudflare Pages project `dntrckr`. Keep the current D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. This package requires no D1 migration.

After deployment, verify `https://dntrckr.pages.dev/version.json` reports build `1.7.0-r02` and version `v1.7.0-r02`. Deploy `index.html`, `pantheon-intelligence.js`, `version.json`, and all `functions/` files together as one release. This is a same-version r02 repair, so perform one `Ctrl+F5` hard refresh after the Pages deployment completes; do not clear browser storage or delete sessions.


## D1 read-budget hotfix (still r02)

This same-version package updates `functions/api/community/profile.js` to remove the per-profile `character_task_cells` activity scan and redundant `allowed_users` lookup. Profile activity is computed locally from the hydrated Tracker snapshot. Bio/banner is still served by one indexed row lookup on a cold edge cache, then cached for 60 seconds per edge and five minutes in each browser. No schema migration or D1 setup is required. Deploy the full ZIP so the Function update is included.
