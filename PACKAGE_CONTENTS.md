# Package contents

- `index.html`, `admin.html`, static assets and `version.json`: Cloudflare Pages application.
- `functions/`: Pages Function APIs, Discord authentication, owner-scoped character storage and sync.
- `functions/_utils/reset-engine.js`: shared weekly reset and archive calculation.
- `functions/_utils/tests/`: local reset and regression tests.
- `schema.sql`: schema reference; no manual migration is required.
- `Pantheon_Tools_v1.6.9-r63_GITHUB_DEPLOYMENT.md`: GitHub-only update instructions.

The separate scheduled Reset Worker is intentionally deferred and is not included as a deployment requirement in this package.
