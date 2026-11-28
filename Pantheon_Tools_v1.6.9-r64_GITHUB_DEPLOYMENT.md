# Pantheon Tools r64 — GitHub deployment

1. Extract this ZIP.
2. Copy its contents into the existing `pantheonguilddn/dntrckr` repository, replacing matching files. Keep `.git` and unrelated repository files.
3. Commit and push to the existing Cloudflare Pages production branch.
4. Confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r64`.

The Events strip is now global and appears directly below the main toolbar across Overview, Tracker, Team Builder, Card Database, Member Roster, Guild Forum, and Salary Calculator pages. It stays visible while scrolling. It displays a green fallback notice when there are no live/upcoming events, so it is also easy to confirm the feature loaded.

No Worker deployment, new secrets, D1 migration, manual SQL, browser-storage clearing, or OAuth changes are required.
