# Pantheon Tools 1.7.0-r02 — GitHub deployment

> This is a same-version r02 repair package. The version markers intentionally remain `1.7.0-r02`; deploy this complete package over the currently deployed r02 files. It includes the member-profile fix, Online Roster polling repair, and the production-confirmed three-query full-snapshot hydration read repair.

## Deploy

1. Download and extract `Pantheon_Tools_v1.7.0-r02_GITHUB_PACKAGE.zip`.
2. Copy the extracted root contents into your existing local clone of `pantheonguilddn/dntrckr`, replacing matching files. Keep the `.git` folder and repository-only files that are not included in the package.
3. Confirm the package includes `index.html`, `pantheon-intelligence.js`, and `version.json`. These files are one release set and must be deployed together.
4. Review the changes, then commit and push to the branch already configured as the Cloudflare Pages production branch.

Example:

```bash
git add -A
git commit -m "Pantheon Tools 1.7.0-r02 - fix member profile D1 read amplification"
git push origin main
```

Replace `main` if the production branch has a different name. Cloudflare Pages should build automatically from the connected GitHub branch.

5. In Cloudflare Pages → `dntrckr` → Deployments, confirm the production deployment succeeds.
6. Confirm `https://dntrckr.pages.dev/version.json` reports:

```json
{
  "build": "1.7.0-r02",
  "version": "v1.7.0-r02"
}
```

Also confirm the page title reads `Pantheon Tools v1.7.0-r02`. The title, application marker, and manifest must all match. Because this is a same-version repair, the release checker will not detect it as a newer build. After the Pages deployment is successful, perform one hard refresh (`Ctrl+F5`) in the browser to load the repaired Function and frontend. Do not clear local storage or delete sessions.

## Important release consistency note

Do not upload only `version.json`, only `index.html`, or the helper as a separate deployment. The HTML references `./pantheon-intelligence.js`; the version manifest and running application marker must be the same build. Deploy the full package as one Pages release. The existing refresh guard remains in place to avoid repeated cache-busting reloads if one Cloudflare edge temporarily serves an older cached HTML shell.

If `/version.json` and the page title temporarily report different builds immediately after deployment, do not clear browser storage or repeatedly reload the Tracker. Confirm that the Pages deployment completed and allow the edge cache to converge; the app's existing guard will pause rather than enter an endless reload loop.

## Activity Insights changes

- Task gravity accounts for demand tier, Loot Weight, activity-value profile, estimated duration, and group dependency.
- N/A/opt-out and bounty tasks are excluded from scoring. Missing legacy archive codes are unknown, not failures.
- Characters with smaller eligible task pools are identified separately and excluded from outlier comparisons when exposure is insufficient; the exposure benchmark is anchored to the larger-pool third of the roster.
- A unique outlier requires repeated weekly support and a material weighted gap. Close lowest-score ties stay ties.
- Current-week progress and late-week comparisons use the already-hydrated Tracker snapshot and saved weekly history.
- **Momentum comparison is corrected:** each observed window is normalized to a 24-hour pace. The engine accounts for the actual duration available in the current week; it does not compare a partial 24-hour previous window with a full 48-hour recent window as raw totals. It waits until both observed windows contain at least 24 hours and at least three current-week completions are timestamped. If both observed windows have zero completions, the insight explicitly reports no recent activity rather than a steady pace.
- **Live refresh is local:** Overview insights recalculate every five minutes while Overview is visible, and on focus/return when due. It skips while the carousel is being interacted with and restores the active insight and pause state after a refresh. It performs no API or D1 request.
- The `m` state is not interpreted as an attempted failure or a gear diagnosis.

The insight helper is deterministic. It adapts as current-week checkmarks arrive, time advances, and weekly archives accumulate; it does not persist a machine-learned profile.

## Member Tracker preview

The release retains the **View Tracker** action on another member's Online profile. The preview shows that member's current character progress, weekly activity, next focus, and up to five saved weekly archive snapshots. It is read-only and omits bounty assignments/notes, task notes, account identifiers, private ledger data, and edit controls.

The preview calculates progress from the already-hydrated Tracker snapshot in the browser. The member profile endpoint now only returns bio/banner fields; it no longer scans `character_owners`/`character_task_cells` for a duplicate activity calculation. It requires no D1 schema change, manual SQL, new API route, binding, or additional environment variable. No progress-save endpoint is called by the preview.

## Preserved configuration and data

- Keep the existing Cloudflare Pages project and production branch.
- Keep the existing D1 database and `PANTHEON_DB` binding.
- Keep the current Discord OAuth client ID/secret, bootstrap admin settings, and all other environment variables.
- Do not create a new Pages project or database.
- Do not clear browser storage, delete sessions, reset D1, run destructive SQL, or remove the old Tracker record.

## D1/read-budget impact

The Activity Insights helper is a static browser-side calculation over `cloudData` already loaded by the Tracker. It contains no network, Cache API, IndexedDB, or D1 access. The five-minute Overview refresh only reruns this in-memory calculation and does not fetch data. The profile GET no longer scans per-character task cells, repeats an allowlist lookup already enforced by middleware, or runs table DDL. A separate audit found that every signed-in browser tab requested the entire guild presence list every five minutes, even while the Online Roster panel was closed. The source response was already edge-cached for 60 seconds, so request count was not the same as D1 execution count; this was unnecessary request fan-out, but not proof by itself of the full Rows Read overrun. The repair keeps per-member heartbeats but fetches the guild list only when the left-rail Online Roster is opened; five-minute list refreshes run only while the panel is open. The shared Tracker status cache now coalesces staggered 120-second status polls for 30 seconds. The shared roster and compact directory caches now last five minutes per Cloudflare data centre. Bio/banner lookup remains an indexed cold-cache profile read and is cached for 60 seconds at each edge; the browser memoizes it for five minutes. These changes reduce recurring database reads. The later Top Queries report identified three full-snapshot hydration queries as major readers; the combined same-version repair for all three is documented at the end of this guide. Other query rows may still contribute to the overall total. Cache entries are data-centre-local, so no global cache-hit guarantee is claimed. The repair cannot undo rows already read in the current quota window.

Continue to monitor Cloudflare D1 → Insights → Rows Read and Top Queries by Rows Read after deployment.

## Post-deployment checks

1. Check `/version.json` for `1.7.0-r02` and the browser title for `Pantheon Tools v1.7.0-r02`.
2. Open Overview and confirm Activity Insights render. Leave it open for at least five minutes and confirm live momentum updates without jumping the carousel back to the first slide or changing its pause state.
3. Verify hour-72 momentum does not compare a partial prior window with a full recent window as raw totals. The narrative should state the normalized 24-hour basis and observed hours.
4. Confirm N/A/opt-out tasks do not reduce completion rates and close weighted ties are not labelled as a unique outlier.
5. Open Tracker and confirm your own registered characters can still be edited and saves are acknowledged.
6. Confirm other members' checkboxes and bounty notes remain read-only in Admin View/View As.
7. From the Online member list, open another member's profile and select **View Tracker**. Confirm no task notes, bounty assignments, private ledger data, or edit controls are shown.
8. Verify the forum GIF, Salary Calculator Clear button, Events banner, and other existing features.
9. Watch Cloudflare D1 → Insights → Rows Read and Top Queries by Rows Read. Compare against the same period and a similar number of open tabs.

No live production D1 test, Discord OAuth test, or browser visual test was performed while preparing this package. After deploying the full ZIP, inspect D1 → Insights → Top Queries by Rows Read to verify the profile route is no longer a leading reader and identify any other remaining top query.


## Follow-up UI and diagnostics refinements (still r02)

The package also includes a clearer historical outlier status, a wider compact member Tracker report with lazy task-detail rendering, and the restored left-rail Online Roster button; its panel-header close control now fully hides the panel instead of leaving a collapsed strip. These are frontend-only changes. Do not run a D1 migration or change existing bindings/secrets.


### Member profile D1 read hotfix

The member profile GET endpoint no longer queries `character_owners`/`character_task_cells` to calculate weekly activity on every profile open. Activity and next focus are calculated locally from the Tracker snapshot already loaded in the browser. The GET route also relies on the existing authenticated Pages middleware rather than repeating an enabled-user lookup, and profile bio/banner data is cached for 60 seconds at each edge and five minutes in the browser. Profile-table DDL remains restricted to the profile save path. The regression test covers the whole request path: on a fully cold edge it expects one session lookup, one shared directory lookup, and one profile-row lookup; with all caches warm, a repeat request adds zero D1 statements.

This closes an avoidable row-read amplifier on the Online member profile path. The later r02 roster repair also updates `functions/api/presence.js` and `functions/_utils/community.js` to reduce whole-guild list scans. `schema.sql`, auth/session handling, Tracker status, and incremental change routes remain unchanged. It does not prove the live database's complete read usage; confirm D1 Insights after deploying the complete package.


### Online Roster read-budget repair (still r02)

The left-rail Guild Presence control remains in place. Opening it fetches the current guild list; closing it stops list polling. The app no longer fetches the whole member list automatically at sign-in. Presence heartbeats continue to update only the current member's own row every five minutes, so a closed roster does not make a member immediately appear offline. While the roster is open, it refreshes at five-minute intervals and the five-minute edge cache lets same-colo clients share the query.

The read-amplification repair changes `index.html`, `functions/api/presence.js`, `functions/_utils/community.js`, and `functions/api/cloud/b/[id]/status.js` for this issue. No D1 migration, manual SQL, new binding, or secret is required. The original profile GET fix remains included. All changes retain `v1.7.0-r02` markers.

## Three-query full-snapshot D1 read repair (same r02 version)

The production Top Queries report identified three expensive SQL statements inside the same `hydrateCharacterProgress()` call: `character_completion_timing` (14.37M reported rows across 1,284 executions), `character_task_cells` (6.68M across 1,204 executions), and `character_activity_events` (2.01M across 795 executions). The percentages shown total 83.31%. These are Cloudflare's sampled per-statement estimates and may not align exactly with the aggregate Rows Read total if the selected windows differ.

The previous timing-only r02 repair was incomplete: it cached completion timing but continued to scan the full `character_task_cells` table and the recent `character_activity_events` window on every full snapshot. This package now caches all three guild-wide hydration datasets together for five minutes per Cloudflare data centre. The cache key includes the migration generation, analytics-history clear timestamp, full structural-invalidation revision, and activity-tracking start marker. The cached payload also stores the exact character-storage revision at capture time. On a cache hit, that older revision is returned as the snapshot cursor so the existing incremental `/changes` endpoint can replay edits made after the cached snapshot. Structural owner/task-index changes bump the full-invalidation revision and force a new complete cache entry.

The timing and activity SQL each use one consolidated lower-bound predicate (`MAX(42-day cutoff, analytics-history-cleared timestamp)`). Existing row ordering is preserved. No schema migration, manual SQL, new binding, or secret is required.

After deployment, open browser Developer Tools → Network, request `/api/cloud/b/pantheon-main/latest`, and inspect `X-Pantheon-Progress-Snapshot-Cache` plus the dataset-specific `X-Pantheon-Cells-Snapshot-Cache`, `X-Pantheon-Timing-Snapshot-Cache`, and `X-Pantheon-Activity-Snapshot-Cache` headers. A cold cache at an edge should say `MISS`; repeated snapshots using that cached entry within five minutes should say `HIT`; `COALESCED` means a concurrent request in the same Worker isolate reused the in-flight hydration. Cache API entries are local to each Cloudflare data centre; separate locations and independent isolates can still have cold misses. A new deployment also starts with cold cache entries. Then compare D1 → Insights → Top Queries by Rows Read over a fresh, explicitly selected UTC window. The expected result is a large reduction in repeated executions of all three statements, not zero reads. Do not reset D1 or clear browser storage.
