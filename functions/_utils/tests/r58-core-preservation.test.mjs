import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const cells = read('functions/api/cloud/b/[id]/cells.js');
const storage = read('functions/_utils/character-storage.js');
const index = read('index.html');
const auth = read('functions/_utils/auth.js');
const forum = read('functions/api/forum.js');
const latest = read('functions/api/cloud/b/[id]/latest.js');
const cloudRecord = read('functions/api/cloud/b/[id].js');
const community = read('functions/_utils/community.js');

// r58's core data-safety model remains the foundation: owner-scoped, bounded per-character writes.
assert.ok(cells.includes('FROM character_owners WHERE character_key = ? LIMIT 1'));
assert.ok(cells.includes('ownsByDiscordId'));
assert.ok(cells.includes('ownsBootstrapPersonalRoster'));
assert.ok(cells.includes('Administrator status does not grant checkbox-editing access'));
assert.ok(cells.includes('edits.length > 40'));
assert.ok(cells.includes('await env.PANTHEON_DB.batch(statements)'));
assert.ok(cells.includes('json_each(?)'));
assert.ok(!cells.includes('X-Pantheon-Admin-Mode'));
assert.ok(index.includes('localStorage.setItem(PENDING_CELL_WRITES_KEY'));
assert.ok(index.includes('acknowledgePendingCellWrites'));
assert.ok(index.includes('lastRemoteRefreshAttemptAt < 60000'));
assert.ok(index.includes('isTrackerPageCurrentlyVisible()?120000:300000'));
assert.ok(auth.includes('SESSION_TTL_SECONDS = 30 * 24 * 60 * 60'));

// Later functionality is retained without changing the storage ownership model.
assert.ok(index.includes('completionEvents'));
assert.ok(index.includes('LIVE EVENT'));
assert.ok(index.includes('UP NEXT'));
assert.ok(index.includes('clearSalaryCalculator()'));
assert.ok(forum.includes("mime === 'image/gif'"));
assert.ok(forum.includes('guild_forum_attachment_chunks'));
assert.ok(storage.includes('character_weekly_archives'));
assert.ok(storage.includes('tracker_storage_changes'));
// Canonical main-record requests must not reread record aliases or decode the full
// Tracker merely to decide whether the request targets the separate revision journal.
assert.ok(latest.includes('const isCanonicalMain = requestedId === MAIN_ID'));
assert.ok(latest.includes("WHERE id = ? LIMIT 1').bind(MAIN_ID).first()"));
assert.ok(cloudRecord.includes('const isCanonicalMain = requestedId === MAIN_ID'));
assert.ok(community.includes("WHERE id = ? LIMIT 1').bind('pantheon-main').first()"));
// Missing roster recovery waits for ordinary sync; reset reconciliation does not fetch
// another revision or full Tracker snapshot on every focus/resume.
assert.ok(index.includes('never read D1 here'));
assert.ok(index.includes('localResetReconciledBoundary >= dueBoundary'));
assert.ok(index.includes('if (resetChanged)'));
assert.ok(!/DROP INDEX/i.test(storage));
console.log('r58 core preservation tests passed');
