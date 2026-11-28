# Pantheon Tools r72 — GitHub deployment

1. Download and extract `Pantheon_Tools_v1.6.9-r72_GITHUB_PACKAGE.zip`.
2. Copy the extracted root contents into your existing `pantheonguilddn/dntrckr` repository, replacing matching files. Keep the `.git` folder and all existing Cloudflare project settings.
3. Commit and push to the existing production branch. Cloudflare Pages deploys from GitHub as usual.
4. Confirm `https://dntrckr.pages.dev/version.json` reports `1.6.9-r72`.

No D1 migration, manual SQL, Worker, secret, binding, OAuth change, storage clear, or account reauthorization is required. Existing checkbox saves, member ownership, weekly resets, archives, forum attachments, Events banner, and activity insights are retained.

This is an emergency D1 read-containment patch. It reduces automatic polling and uses short authenticated edge caches. Other members' progress may take up to about two minutes to appear while Tracker is open and five minutes elsewhere; your own checkbox saves remain immediate. Presence list refreshes every five minutes while heartbeat pings continue every 90 seconds; the shared cached presence list can be approximately six minutes old.
