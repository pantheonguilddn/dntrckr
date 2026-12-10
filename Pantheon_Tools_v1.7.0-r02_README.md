# Pantheon Tools 1.7.0-r02

## Release intent

This release retains the read-only member Tracker preview and the weighted, exposure-aware Activity Insights model. It corrects live momentum comparisons when the two observation windows have different durations and makes the live insight panel refresh as the week progresses without resetting the carousel position or pause preference.

## Activity Insights: corrected momentum and live refresh

- Momentum compares weighted completion pace normalized to a 24-hour rate, rather than comparing raw totals from windows that may have different observed durations.
- At the 72-hour point of a weekly cycle, for example, the preceding window contains only 24 hours of in-week observations while the recent window contains 48 hours. Each observed total is scaled to a 24-hour pace before the system labels the trend.
- A comparison is withheld until both windows contain at least 24 observed hours and there are at least three timestamped completions in the current week. Early-week data is labelled as still building or insufficient, not as a pickup/cooldown. When neither observed window contains a completion, the helper reports no recent activity rather than calling a zero-versus-zero comparison steady.
- The insight copy now explains the actual observed hours and the 24-hour normalization used for the comparison.
- While Overview remains visible, the Activity Insights calculation refreshes locally every five minutes. It also refreshes on return/focus when the five-minute interval has elapsed and whenever existing Tracker rendering is triggered by a local data update.
- The refresh skips while the user is hovering over or interacting with the carousel. It preserves the active insight by its stable category name and retains the user's pause/resume preference when the slides are rebuilt.
- Refreshing does not poll an API, D1, or any other service. It recalculates from the already loaded Tracker snapshot and current time.

## Task-weighted scoring and history retained

- Weekly task completion is weighted by activity demand tier, configured Loot Weight, activity-value profile, estimated duration, and group dependency.
- Farm activities such as Theme Park Jelly remain low gravity. Higher-tier raids and longer group-dependent activities carry materially more weight.
- Bounty tasks and tasks excluded from calculations are omitted from the score. Explicit N/A/opt-out cells are omitted from both numerator and denominator. Missing legacy archive codes are treated as unknown, not as misses.
- Characters with materially smaller eligible task pools are surfaced as low-exposure context and excluded from the outlier cohort when exposure is insufficient. The exposure threshold is anchored to the larger-pool third of the roster.
- A unique outlier requires repeated weekly support and a material task-weighted gap. Closely tied lowest scores remain ties.
- The helper evaluates up to five saved weekly archives per character and calculates weighted completion, week-to-week change, multi-week trend slope, and variability.
- In the final stretch, sufficiently exposed characters can be compared with their own saved-week weighted baseline. This is a progress deviation, not proof of failed attempts or poor gear.
- Unfinished `m` cells mean not completed. The Tracker does not record whether a task was attempted and failed, so these cells are not treated as evidence of capability or equipment failure.

The helper is deterministic, not a self-training machine-learning model. It adapts as checkmarks arrive, as time passes within the week, and as new weekly archives become available; it does not silently alter scoring rules or write a learned profile to D1.

## Member-facing Tracker preview retained

- Online guild members can open another member's profile and select **View Tracker** to inspect that member's registered character progress.
- The preview shows current weekly completion, next focus, up to five archived weeks, and task status grouped by character and category.
- It is strictly read-only and omits task notes, bounty assignments/notes, account identifiers, private ledger information, and editing controls.
- It calculates activity and next focus from the already-hydrated Tracker snapshot in the browser. The profile API is used only for bio/banner fields; it no longer queries character owners or task cells to build a duplicate activity report.

## Preserved reliability and D1 behavior

- Authentication/session behavior, member directory cache, presence polling, tracker synchronization, owner-scoped writes, and `schema.sql` are unchanged. The one intentional Function change is `functions/api/community/profile.js`, which removes the owner-scoped weekly activity scan and duplicate allowlist lookup from the profile GET path.
- No new API route, table, index, migration, binding, or recurring network poll is introduced. The existing bio/banner lookup remains, but is cached for 60 seconds at the edge and five minutes in the browser.
- `pantheon-intelligence.js` remains a static browser-side calculation over data already loaded in the current tab. The five-minute refresh only runs that local calculation when Overview is visible.
- The release marker, document title, and `version.json` all identify `1.7.0-r02`. The existing single-source release guard derives the running build from `PANTHEON_TOOLS_VERSION`, waits for pending Tracker edits, and pauses rather than looping when an edge serves stale HTML.

## Deployment consistency

Deploy `index.html`, `pantheon-intelligence.js`, and `version.json` together as one Pages release. Do not mix files from earlier release drafts. Keep the existing Pages project, D1 database, `PANTHEON_DB` binding, Discord OAuth configuration, and secrets. Do not clear browser storage, reset D1, or run destructive SQL.

## Validation performed

- All 13 automated regression test files passed, including 16 test cases for member Tracker preview, weighted task gravity, low-exposure fairness, tie suppression, live-week progression, momentum-window normalization, carousel refresh-state preservation, profile D1 read budgets (including middleware session lookup), release marker consistency, and session/reset safeguards.
- The regression case reproducing the hour-72 mismatch confirms that a 24-hour prior window and 48-hour recent window are normalized before momentum classification. A second case confirms equal per-day pace remains steady despite different raw totals.
- The local read-budget tests verify the intelligence helper contains no network or D1 access, the Overview refresh is local and throttled to five minutes, and the profile endpoint no longer scans character/task cells. The integrated profile-path test expects three D1 statements on a fully cold edge (session, shared directory, bio/banner) and zero additional statements when all short caches are warm.
- All Cloudflare Pages Function JavaScript files and all inline application scripts passed syntax checks.
- `schema.sql` and all Cloudflare Functions except `functions/api/community/profile.js` remain unchanged from the preceding package. Live Discord OAuth, production D1 billing/Insights, and browser visual behavior were not tested during packaging.


## Follow-up refinements (still v1.7.0-r02)

- Outlier diagnostics now explain why no reliable outlier was declared: insufficient comparable archived history, tied lowest scores, a gap below the materiality threshold, or insufficient repeated-week support. The current reset week remains a separate live-progress signal and is not misrepresented as a completed historical week.
- Member Tracker Preview is now a wider, one-page report layout with compact overall KPIs, next focus, and concise per-character progress. Task breakdowns are generated only when a viewer expands that character, reducing initial DOM size and rendering work for large rosters.
- The Online Roster button remains on the left navigation rail (Guild Presence icon). The panel-header × now closes/hides the entire roster, matching an unchecked toggle rather than leaving a narrow collapsed strip.
- No additional backend Functions, D1 schema, authentication, session, or API changes were made for the left-rail UI correction.


### Member profile D1 read hotfix

The member profile GET endpoint no longer queries `character_owners`/`character_task_cells` to calculate weekly activity on every profile open. Activity and next focus are calculated locally from the Tracker snapshot already loaded in the browser. The GET route also relies on the existing authenticated Pages middleware rather than repeating an enabled-user lookup, and profile bio/banner data is cached for 60 seconds at each edge and five minutes in the browser. Profile-table DDL remains restricted to the profile save path. The integrated regression test covers middleware session validation as well: a completely cold edge uses at most three D1 statements (session, shared directory, bio/banner), while a fully warm repeat uses zero additional statements.

This closes an avoidable row-read amplifier on the Online member profile path. It does not prove the live database's complete read usage; confirm D1 Insights after deploying the complete package.
