# Pantheon Tools v1.6.9-r57

## Overview Activity Insights: character activity distribution

This release expands the Overview carousel from basic weekly progress into a timestamp-based view of how the member's own registered characters receive attention during the week.

### New insights

- **Activity Rhythm:** identifies the busiest Manila-time day of the current weekly cycle, shows the distribution across active days, and names the characters with the most check-ins on the peak day.
- **Character Attention:** compares the percentage of eligible weekly tasks checked per character. It uses each character's own eligible task count rather than comparing raw checkbox totals. Zero-activity characters are included only after 72 hours and only when their prior activity shows an established pattern. Text remains neutral; lower activity is not automatically called neglect.
- **Late-week Concentration:** once a complete event-tracked weekly cycle is available, flags a strong concentration of check-ins in the final 24 or 48 hours and identifies the characters with the largest late-week clusters.
- **Last Week Activity Rhythm:** after a full cycle has been tracked, summarizes the prior week's peak day and whether activity was back-loaded.

### Activity data handling

- A completed eligible weekly checkbox records its timestamp, character, task, and guild-week key.
- All day and reset calculations use the guild's Manila schedule: Saturday 09:00 Manila (01:00 UTC). They do not use the member's browser timezone.
- Events are stored in a separate additive D1 table with a 42-day retention window. Existing cell data and weekly archives are not rewritten by this feature.
- Events are accepted only for the character's confirmed Discord owner and active Tracker registration. Administrator edits to another member's characters are not attributed to that member.
- Event logging is separate from the legacy group-run timing analytics preference.
- The local pending-save outbox retains activity timestamps through browser restarts, unchecks, and reset catch-up until the server confirms the save. D1 inserts are idempotent.
- Repeated uncheck/recheck actions for one character/task do not inflate the number of unique weekly tasks in the carousel; the latest recorded completion time is used for that task's day distribution.

### First-cycle limitations

- The event-level tracking baseline starts when the new activity tables are first prepared after deployment.
- For the current week only, older checkmarks from the previous release may use the latest saved cell timestamp as an explicitly labelled estimate. It is not guaranteed to be the exact time the checkbox was first marked.
- The carousel does not make a cramming claim or publish a full previous-week rhythm until event-level tracking has covered the entire weekly cycle. No historical timestamps are invented for prior weeks.
- The displayed timestamps represent when checkboxes were marked, not actual game session duration or proof of why a character was prioritized.

## Preserved features

- r56 forum GIF rendering/retrieval fixes and the Salary Calculator Clear button are retained.
- r54 missed-week reset recovery remains included.
- Existing forum content, character progress, and D1 data are preserved.

## Validation

- JavaScript syntax checks passed for all inline browser scripts and changed Worker modules.
- `schema.sql` executes against SQLite; the new activity event table, JSON bulk insert, incremental change marker join, and duplicate-event primary-key behavior passed local SQL checks.
- Activity normalization passed checks for valid Saturday 01:00 UTC week boundaries, duplicate events, invalid weekly boundaries, and future timestamps.
- Pending activity events passed checks for browser-outbox reload and preservation when the cell is later unchecked/reset before sync.
- Source package structure and ZIP integrity were checked.
- No live Cloudflare deployment or production D1 test was performed.
