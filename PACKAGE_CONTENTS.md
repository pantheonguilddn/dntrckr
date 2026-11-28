# Package contents — Pantheon Tools 1.7.0-r01

- `index.html`, `admin.html`, images, `_headers`, `version.json`: Pages application and assets.
- `functions/`: Cloudflare Pages Functions, API routes, auth, owner-scoped character storage, forum GIF handling, messages, presence and profile services.
- `schema.sql`: additive D1 schema definition; no destructive table/index statements.
- `Pantheon_Tools_v1.7.0-r01_README.md`: release notes.
- `Pantheon_Tools_v1.7.0-r01_GITHUB_DEPLOYMENT.md`: GitHub deployment and post-deployment checklist.
- `D1_READ_AUDIT.md`: read-amplification investigation and limitations.
- `functions/_utils/tests/`: includes the shared Member Directory cache regression test.
- `functions/_utils/tests/`: local regression tests; not runtime API routes.

No standalone Reset Worker, Cron Trigger, new D1 database, new secret, or manual SQL migration is included.
