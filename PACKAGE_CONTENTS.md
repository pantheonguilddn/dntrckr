# Pantheon Tools r67 GitHub package

Root-level Cloudflare Pages app, Pages Functions, static assets, version manifest, deployment notes, and regression tests.

The release markers are synchronized to `1.6.9-r67` / `v1.6.9-r67`.

The global Events strip is a thin 24px overlay below the measured toolbar (22px on narrow screens). It adds no body padding or reserved space and does not move the workspace. It remains visible across all app pages.

Deploy by replacing corresponding files in the existing GitHub repository and pushing to the Cloudflare Pages production branch. No D1 migration, SQL, Worker, new secret, or browser-storage reset is required.
