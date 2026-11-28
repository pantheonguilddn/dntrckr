# Pantheon Tools v1.6.9-r66

## Fix: Global Events banner finally visible

r65 rendered the announcement strip as a normal-flow sticky element at the top of the document. However, the Pantheon toolbar is `position: fixed` with a higher stacking order and covers that document position. The strip therefore existed in the DOM but was hidden behind the toolbar.

r66 pins the strip directly below the fixed toolbar and reserves vertical space for both the toolbar and banner, so page content starts below them. A `ResizeObserver` measures the real toolbar height, including its wrapped mobile layout, and updates the banner position and content offset. The strip remains visible across Overview, Tracker, Team Builder, Card Database, Member Roster, Forum, and Salary Calculator, including when no events are scheduled.

## Preserved functionality

- r65 synchronized release markers and anti-refresh-loop protection.
- r63 weekly reset recovery, owner-only reset scope, report synchronization, and rolling Discord sessions.
- Activity Insights and event rotation, with live/upcoming countdowns and the default guild notice.
- Forum GIF handling, Salary Calculator Clear action, and owner-only checkbox permissions.

## Deployment

Replace the corresponding files in the existing `pantheonguilddn/dntrckr` GitHub repository and push to the Cloudflare Pages production branch. Cloudflare Pages will deploy from the connected branch. No D1 migration, SQL, Worker, new secret, or browser-storage clearing is required.

After deployment, confirm `/version.json` reports `1.6.9-r66`.

## Verification

- Banner DOM is a direct child of `body`, outside all `.app-page` containers.
- Banner is fixed beneath the measured toolbar (`top: toolbar height + 6px`) with z-index 1190, below the toolbar's z-index 1200.
- Body reserves toolbar plus banner vertical space to prevent page content overlap.
- `ResizeObserver`, viewport resize, orientation, and web-font completion update toolbar measurement.
- Regression tests cover the global DOM position, stacking, body offset, and responsive toolbar measurement.
- JavaScript syntax, release marker consistency, existing reset/session tests, and ZIP integrity.

This package has not been deployed to or visually tested against the production Cloudflare environment.
