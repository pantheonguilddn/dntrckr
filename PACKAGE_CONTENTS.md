# Pantheon Tools r65 GitHub package

This archive contains the root-level Cloudflare Pages application, Functions, static assets, `version.json`, and the r65 deployment documentation.

The release marker is synchronized as `1.6.9-r65` / `v1.6.9-r65` in:
- HTML title
- in-app release marker
- automatic refresh checker
- `/version.json`

It includes a regression test for release marker consistency and protection against repeated auto-reloads when an edge cache temporarily serves an older HTML shell.

Deployment: replace corresponding files in the existing GitHub repository and push to the Cloudflare Pages production branch. No reset Worker or new secret is required.
