# Pantheon Tools r68 — GitHub Deployment

1. Extract `Pantheon_Tools_v1.6.9-r68_GITHUB_PACKAGE.zip`.
2. Copy the package contents into your existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep `.git` and repository-only files that are not in the package.
3. Commit and push to the existing Cloudflare Pages production branch.
4. Confirm the production deployment succeeds and `https://dntrckr.pages.dev/version.json` reports `1.6.9-r68`.

Example:

```bash
git add -A
git commit -m "Pantheon Tools r68 - align static events strip after member sidebar"
git push origin main
```

Use your configured production branch if it is not `main`.

## What changed

- The slim green Events strip begins immediately to the right of the live member sidebar on desktop. Its left offset is measured from the actual workspace start after both sidebar columns, so it follows both expanded and collapsed sidebar widths instead of relying on a hard-coded width.
- At tablet/mobile widths, where the member pane becomes an in-flow panel rather than a fixed left rail, the Events strip spans from the left edge as before.
- All active and scheduled upcoming events are shown together in one static line separated by `|`. The banner no longer rotates between announcements. Countdown text refreshes every 30 seconds.
- The banner remains 24px tall on desktop and 22px on narrow screens. It does not add body padding, page margin, workspace offset, or a spacer.

No D1 migration, manual SQL, Worker, new secret, OAuth change, or browser-storage reset is required.
