# Pantheon Tools v1.6.9-r58

## Owner-controlled Tracker progress

This release removes the administrator role's ability to edit another member's Tracker checkboxes and bounty notes. Pantheon administration is now an observer/management role, not a second owner of member activity.

### Permission behavior

- Every character's live task states and bounty notes can be changed only by the authenticated Discord account linked to that character's Member Roster owner.
- The bootstrap administrator remains an ordinary Tracker participant for their own registered characters. Their personal-owner fallback is accepted only for the configured bootstrap owner and only when there is no conflicting Discord link.
- The administrator can still view every member's progress and use the existing Admin tools, such as Member Roster administration, Dungeon Registration, shared settings, and other guild configuration.
- Admin View no longer grants checkbox or bounty-note editing rights for other members. View As remains read-only, including for the administrator's own displayed tracker while previewing another member.
- The browser UI checks ownership before enabling controls. The D1 character-cell API enforces the same rule and ignores the former `X-Pantheon-Admin-Mode` override for progress writes.
- The legacy whole-record sync path also preserves other members' live cells, weekly archives, timing history, and per-member reset markers. Guild-wide reset boundaries remain system-managed. Foreign cell-write intents are rejected when that legacy path is still active.

### Save and cache safety

- Pending checkbox writes left by older Admin View builds are filtered against the authenticated owner's registered character list at startup. Unconfirmed edits to other members' characters are discarded locally and are not sent again.
- When such obsolete pending writes are removed, the client performs a canonical remote sync so stale local checkbox values are replaced with authoritative server data.
- Ordinary saves still use the existing per-character queue and owner-scoped D1 rows. The change does not introduce shared whole-roster checkbox writes.
- The backend rejects a non-owner write with HTTP 403 even if an older browser still sends the Admin View header.

### Automatic reset behavior

- Daily and weekly catch-up resets now run only for the authenticated account's own registered characters, regardless of whether Admin View is enabled or another member is being previewed.
- Reset helpers require an explicit owner-scoped character list. They no longer have a fallback that could reset every known character.
- Existing timestamp guards remain in place: values saved at or after the Manila reset boundary are preserved. Reset mutations continue through the normal per-character save queue.
- Each participant's missed-reset catch-up runs when that participant next opens/synchronizes Pantheon. This build deliberately removes the previous administrator-session path that reset the whole guild's cells. It does not add a scheduled server-side cron reset, so another member's old cell values may remain visible in aggregate views until that member next synchronizes.

### Preserved features

- r57 Activity Insights and timestamped Manila-time completion-event tracking remain included.
- r56 forum GIF rendering/retrieval fixes and the Salary Calculator Clear button remain included.
- r54 missed-week owner catch-up and protection of post-boundary check-ins remain included.
- Forum content, D1 records, existing character task rows, archives, OAuth setup, and app configuration are preserved.

## Validation performed

- JavaScript syntax checks passed for all 7 inline scripts in `index.html`, all 3 inline scripts in `admin.html`, and all Worker modules.
- Per-character D1 endpoint tests confirmed that an administrator with the former Admin View header receives HTTP 403 when attempting to change another member's character, while an administrator can still change their own registered character.
- Bootstrap administrator personal-owner fallback test passed for an unlinked bootstrap owner record with no conflicting Discord ID.
- Legacy whole-record API test confirmed the administrator's own character update is retained while another member's live cell, weekly archive rates/states, and completion timing remain unchanged.
- Frontend permission tests confirmed own-character editing, foreign-character read-only behavior, and read-only View As behavior.
- Reset tests confirmed only the authenticated owner's character list is passed to the reset functions and reset logic no longer branches on Admin View. Reset helpers fail closed when no explicit character list is supplied.
- Package structure and ZIP integrity checks passed.

No live Cloudflare deployment or production D1 test was performed while preparing this package.
