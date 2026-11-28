# Pantheon Tools r66 GitHub package

This archive contains the root-level Cloudflare Pages app, Pages Functions, static assets, version manifest, deployment notes, and regression tests.

The release marker is synchronized to `1.6.9-r66` / `v1.6.9-r66` in the document title, in-app release marker, automatic refresh checker, and `/version.json`.

The global Events strip is pinned directly below the fixed toolbar, uses a responsive toolbar-height measurement, and reserves page space so it cannot be hidden under the toolbar or overlap page content. It remains visible across every app page, including when no event is active.

Deploy by replacing corresponding files in the existing GitHub repository and pushing to the Cloudflare Pages production branch. No new Worker, secret, D1 migration, SQL, or browser-storage reset is required.
