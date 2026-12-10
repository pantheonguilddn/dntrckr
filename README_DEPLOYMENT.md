Pantheon Tools v1.7.0-r02

Extract the complete `Pantheon_Tools_v1.7.0-r02_GITHUB_PACKAGE.zip` contents into your existing `pantheonguilddn/dntrckr` clone, preserving `.git` and repository-only files. Deploy `index.html`, `pantheon-intelligence.js`, and `version.json` together. Review the changes, commit, and push to the Cloudflare Pages production branch.

Verify `/version.json` reports `1.7.0-r02` and the browser title reports `Pantheon Tools v1.7.0-r02`. Keep the existing Pages project, D1 database and `PANTHEON_DB` binding, Discord OAuth configuration, and secrets. Do not clear browser storage, reset D1, or run destructive SQL.

This release retains the read-only member Tracker preview and task-weighted, N/A-aware Activity Insights. It corrects unequal-duration momentum comparisons by normalizing observed windows to a 24-hour pace and refreshes Overview insights locally every five minutes while preserving the carousel's slide and pause state. The helper makes no additional API or D1 requests. See `Pantheon_Tools_v1.7.0-r02_GITHUB_DEPLOYMENT.md` for the full deployment and post-deployment checklist.
