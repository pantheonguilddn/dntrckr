# Pantheon Tools v1.6.9-r63 deployment

This is a GitHub-ready Pages release for `pantheonguilddn/dntrckr`. Replace the existing repository files with this package, keep `.git`, commit, and push to the production branch already connected to Cloudflare Pages. Pages deploys automatically.

This release intentionally does **not** require the separate Pantheon Guild Reset Worker. Weekly reset reconciliation runs in each authenticated member's active tab and catches up when that member next opens or resumes Pantheon. Because the Worker is deferred, members who remain entirely offline are not reset in the background until they return.

Keep the existing `PANTHEON_DB` binding, Discord OAuth configuration, all existing secrets, and the current Pages Git integration unchanged. Do not clear browser storage or reset D1.
