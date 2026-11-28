# Pantheon Tools v1.6.9-r64

## Global Events announcement strip

- Moved the announcement strip outside the Overview page container so it appears on every authenticated tool page, not only Overview.
- Uses a sticky top position and visible green styling with explicit display/visibility/opacity safeguards.
- Shows a persistent fallback notice even when no active or upcoming events are configured.
- Continues rotating through live/upcoming rate-up and custom guild events every 7 seconds; countdowns refresh every 30 seconds.
- Initializes immediately and refreshes again when profile/shared event settings are loaded.

## Retained from r63

- Weekly reset catch-up, owner-only reset scope, archive synchronization, and first-load weekly report refresh behavior.
- 30-day Discord sessions with rolling renewal.
- Existing forum GIF, Salary Calculator Clear, activity-event analytics, and admin owner-only progress protection.

## Deployment

GitHub/Cloudflare Pages package. Replace the corresponding repository files and push to the existing production branch. No D1 migration, reset, Worker, new secret, or browser-storage clearing is required.
