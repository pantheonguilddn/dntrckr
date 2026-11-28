# Pantheon Tools v1.6.9-r65

## Critical fix: endless refresh / login-screen bouncing

The r64 package contained inconsistent build identifiers:
- HTML document title: r61
- in-app release marker: r63
- automatic refresh checker: r63
- `/version.json`: r64

Because the refresh checker believed the deployed manifest was always newer than the installed page, it continuously queued a reload. Reinitializing the app during that loop could make the login gate flash and appear to bounce between login and Tracker. This was a packaging/version-marker defect, not a reason for members to repeatedly authorize Discord.

r65 synchronizes every identifier to `1.6.9-r65` / `v1.6.9-r65` and adds a safety guard: when Cloudflare briefly serves a newer `version.json` with an older cached HTML page, the client attempts one cache-busting reload for that published build and then pauses rather than repeatedly reloading forever.

## Retained functionality

- r64 global green Events announcement strip across authenticated pages.
- r63 weekly reset recovery, owner-only reset scope, saved archive/report synchronization, and 30-day rolling Discord sessions.
- r62 and earlier owner-safe tracker saves, activity tracking, and forum / Salary Calculator fixes.

## Deployment

Replace the corresponding files in the existing `pantheonguilddn/dntrckr` GitHub repository and push to the existing Cloudflare Pages production branch. No D1 migration, SQL, Worker, new secret, or browser-storage clearing is required.

## Verification

- JavaScript syntax checks for inline scripts and Cloudflare Pages Functions.
- Release-marker consistency test covering page title, release modal, auto-refresh checker, and `version.json`.
- Refresh-loop guard regression test.
- Existing session renewal, weekly reset, and reset-engine test suites.
- ZIP integrity check.

This package has not been deployed to or live-tested against the production Cloudflare environment.
