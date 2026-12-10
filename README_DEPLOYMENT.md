# Deployment — Pantheon Tools v1.7.0-r02

Deploy the complete v1.7.0-r02 package to the existing Cloudflare Pages project `dntrckr`. Keep the current D1 binding, Discord OAuth configuration, secrets, and environment variables unchanged. This package requires no D1 migration.

After deployment, verify `https://dntrckr.pages.dev/version.json` reports build `1.7.0-r02` and version `v1.7.0-r02`. Deploy `index.html`, `pantheon-intelligence.js`, and `version.json` together as one release.
