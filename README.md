# Pantheon intelligence upgrade patch

Target base: `cloudflare-secure` at `b2f3a2fb593a586da9608131159eef568667a632` (r01 source reviewed).

## Contents
- `pantheon-intelligence.js`: weighted, participation-aware roster scoring and diverse insight selection.
- `index.html.patch`: focused edits to r01's `index.html`.
- `functions/_utils/tests/pantheon-intelligence.test.mjs`: regression tests for task gravity, N/A handling, low exposure, cohort minimums, and insight diversity.

## What this changes
1. Outlier identification uses up to three saved weekly archives, a task-gravity weight, N/A exclusion, a minimum evidence threshold, a minimum three-character comparison cohort, and a material gap from the cohort median.
2. Characters with low eligible exposure are explicitly surfaced as low exposure and excluded from the outlier comparison, rather than being labelled poor performers.
3. BDN utility fit requires sufficient participation exposure, preventing a three-task weekly rotation from being mistaken for strong sustained activity.
4. Repeated unfinished `m` cells no longer reduce high-end character-fit scores. The current Tracker does not distinguish an unattempted activity from an attempted failure.
5. Activity Insights are selected by relevance and category diversity rather than taking the first six slides in construction order. New weighted-performance and roster-exposure slides are available when evidence supports them.

## Important limitation
This patch does **not** claim to learn actual failed attempts or the reason a character was benched. The existing weekly archive stores `done`, `missed`, and `N/A`-like states, but does not store attempt outcome or party-demand reason. The safe correction here is to stop treating unfinished as a failed attempt. A future explicit outcome field (for example: cleared, attempted-failed, not attempted, role not needed, benched) plus persistence and history UI is required before the system can reliably learn gear/readiness from failures.

## Apply and test
The GitHub connection available in this session currently has read-only repository permission. The attempted branch creation was rejected with HTTP 403 (`Resource not accessible by integration`), so no repository file or production deployment was changed.

After granting the GitHub connection **Contents: Read and write** permission, the patch can be applied to a new branch and tested before merging. Do not deploy this to production until the automated helper tests and browser smoke tests pass.
