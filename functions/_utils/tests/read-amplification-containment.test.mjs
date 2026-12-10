import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { onRequestGet as getStatus } from '../../api/cloud/b/[id]/status.js';
import { onRequestGet as getPresence } from '../../api/presence.js';
import { onRequestGet as getChanges } from '../../api/cloud/b/[id]/changes.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');
const statusSource = readFileSync(resolve(root, 'functions/api/cloud/b/[id]/status.js'), 'utf8');
const presenceSource = readFileSync(resolve(root, 'functions/api/presence.js'), 'utf8');
const changesSource = readFileSync(resolve(root, 'functions/api/cloud/b/[id]/changes.js'), 'utf8');
const authSource = readFileSync(resolve(root, 'functions/_utils/auth.js'), 'utf8');
const communitySource = readFileSync(resolve(root, 'functions/_utils/community.js'), 'utf8');

assert.match(index, /lastRemoteRefreshAttemptAt < 60000/, 'manual focus/navigation refreshes are throttled to one per 60 seconds');
assert.match(index, /isTrackerPageCurrentlyVisible\(\)\?120000:300000/, 'shared revision polling is 120 seconds in Tracker and 300 seconds elsewhere');
assert.match(index, /function setOnlinePresencePanelOpen\(isOpen\)/, 'roster refresh lifecycle is tied to explicit panel visibility');
assert.match(index, /if \(!isOpen\) return;[\s\S]*?refreshOnlinePresence\(false, true\)/, 'opening the roster performs the first list refresh');
assert.match(index, /if \(pane && !pane\.hidden && document\.visibilityState === 'visible'\) refreshOnlinePresence\(false\)/, 'periodic roster refreshes only run while the panel is open');
const presenceStart = index.match(/function startOnlinePresence\(\) \{([\s\S]*?)\n        \}/)?.[1] || '';
assert.doesNotMatch(presenceStart, /refreshOnlinePresence\(false|onlinePresenceListTimer\s*=\s*setInterval/, 'sign-in does not load or poll the full roster when the panel is closed');
assert.match(index, /if \(!pane \|\| pane\.hidden\) return Promise\.resolve\(false\)/, 'focus/visibility resume does not fetch a closed roster');
assert.match(index, /window\.setOnlinePresencePanelOpen\?\.\(isOpen\)/, 'left-rail open/close action controls list polling');
assert.match(index, /lastPresenceFetchAt < 240000/, 'focus bursts cannot force repeated member-list scans');
assert.match(index, /localResetLastAttemptAt[\s\S]*?sinceAttempt < 30000/, 'reset retries are bounded to a minimum 30-second interval');
assert.match(index, /const delay = Math\.max\(30000,[\s\S]*?300000\)/, 'reset failures use a bounded exponential backoff');
assert.match(index, /localResetReconciledBoundary >= dueBoundary/, 'already-reconciled resets return without another full-record read');
assert.match(index, /if \(resetChanged\)[\s\S]*?fetchRemoteRecord/, 'full Tracker confirmation is reserved for an actual reset/archive change');
assert.match(statusSource, /Cache-Control':'public, s-maxage=30'/, 'staggered shared revision polls are coalesced for 30 seconds');
assert.match(presenceSource, /Cache-Control':'public, s-maxage=300'/, 'the shared authenticated member directory is edge-cached for five minutes');
assert.match(statusSource, /requestedId === 'pantheon-main' \? 'pantheon-main'/, 'canonical Tracker status polls skip an unnecessary alias lookup');
assert.match(changesSource, /tracker-changes\/\$\{MAIN_ID\}\/\$\{sinceRevision\}/, 'identical incremental deltas share a short edge cache');
assert.match(changesSource, /s-maxage=15/, 'incremental delta cache is deliberately short');
assert.match(authSource, /__pantheon-cache\/session\/\$\{tokenHash\}/, 'session lookups use token-hash keyed edge caching');
assert.match(authSource, /s-maxage=15/, 'session revocation changes propagate within 15 seconds');
assert.match(communitySource, /community-directory-v1/, 'Forum, Messages, Presence and Profiles share a common directory cache');
assert.match(communitySource, /s-maxage=300/, 'directory projection is cached for five minutes to reduce repeated main-record reads');
assert.doesNotMatch(communitySource, /cells:|scholarship:/, 'shared directory cache does not include private cells or ledger data');
assert.match(index, /onlinePresenceTimer = setInterval\(\(\) => refreshOnlinePresence\(true\), 300000\)/, 'presence heartbeat is reduced to five minutes');
assert.match(index, /lastPresenceHeartbeatAt < 240000/, 'focus and duplicate tabs are coalesced locally for four minutes');
assert.match(presenceSource, /MIN_HEARTBEAT_WRITE_INTERVAL_MS = 270_000/, 'server-side presence upsert throttles duplicate tabs to one write per 4.5 minutes');
assert.match(presenceSource, /last_seen_at <= excluded\.last_seen_at - \?/, 'the database suppresses redundant heartbeat writes');
assert.match(presenceSource, /ONLINE_WINDOW_MS = 11 \* 60_000/, 'online state tolerates delayed five-minute heartbeats');
assert.doesNotMatch(presenceSource, /DROP INDEX/i, 'presence request setup never drops existing indexes');
assert.match(index, /lastRemoteRefreshAttemptAt < 60000/, 'focus and navigation refreshes are coalesced');

const originalCaches = globalThis.caches;
try {
  let statusDbCalls = 0;
  globalThis.caches = { default: { match: async () => new Response(JSON.stringify({ metadata:{ updatedAt:10, serverTime:0 } })) } };
  const statusResponse = await getStatus({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/status'),
    env:{ PANTHEON_DB:{ prepare(){ statusDbCalls++; throw new Error('cache should satisfy this read'); } } },
    data:{ session:{ discordId:'member-1' } }
  });
  assert.equal(statusResponse.status, 200);
  assert.equal(statusDbCalls, 0, 'status cache hits do not query D1');
  assert.equal(statusResponse.headers.get('X-Pantheon-D1-Cache'), 'HIT');
  const statusPayload = await statusResponse.json();
  assert.ok(statusPayload.metadata.serverTime > 0, 'cached revision results still receive a fresh server clock timestamp');

  const writtenCacheResponses = [];
  globalThis.caches = { default: {
    match: async () => null,
    put: async (_key, response) => { writtenCacheResponses.push(response.clone()); }
  } };
  const statusMissResponse = await getStatus({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/status'),
    waitUntil: promise => promise,
    data:{ session:{ discordId:'member-1' } },
    env:{ PANTHEON_DB:{ prepare(sql){
      const query = String(sql);
      const statement = { bind(){ return statement; }, first: async () => {
        if (query.includes('SELECT updated_at FROM data_records')) return { updated_at:1234 };
        if (query.includes('SELECT tracking_started_at FROM character_activity_meta')) return { tracking_started_at:1000 };
        if (query.includes('SELECT migration_complete')) return { migration_complete:1, migration_in_progress:0, migration_lock_until:0, updated_at:1200, revision:4 };
        throw new Error(`Unexpected status query: ${query}`);
      } };
      return statement;
    } } }
  });
  assert.equal(statusMissResponse.status, 200);
  assert.equal(statusMissResponse.headers.get('X-Pantheon-D1-Cache'), 'MISS');
  assert.ok(writtenCacheResponses.some(response => response.headers.get('Cache-Control') === 'public, s-maxage=30'),
    'a cold status read writes the shared 30-second edge cache');

  let presenceDbCalls = 0;
  globalThis.caches = { default: { match: async () => new Response(JSON.stringify({ users:[{ id:'member-1', label:'Member One' }] })) } };
  const presenceResponse = await getPresence({
    request:new Request('https://dntrckr.pages.dev/api/presence'),
    data:{ session:{ discordId:'member-1' } },
    env:{ PANTHEON_DB:{ batch(){ presenceDbCalls++; throw new Error('cache should satisfy this read'); }, prepare(){ presenceDbCalls++; throw new Error('cache should satisfy this read'); } } }
  });
  assert.equal(presenceResponse.status, 200);
  assert.equal(presenceDbCalls, 0, 'presence cache hits skip all D1 directory queries');
  assert.equal(presenceResponse.headers.get('X-Pantheon-D1-Cache'), 'HIT');

  let changeDbCalls = 0;
  globalThis.caches = { default: { match: async () => new Response(JSON.stringify({ metadata:{ characterStorageRevision:22, sinceRevision:20 }, cells:[{ characterName:'Test', taskName:'Weekly', state:'done' }], timing:[], activityEvents:[] })) } };
  const changeResponse = await getChanges({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/changes?sinceRevision=20'),
    data:{ session:{ discordId:'member-1' } },
    env:{ PANTHEON_DB:{ prepare(){ changeDbCalls++; throw new Error('cache should satisfy this read'); } } }
  });
  assert.equal(changeResponse.status, 200);
  assert.equal(changeDbCalls, 0, 'incremental delta cache hits skip storage revision and cell queries');
  assert.equal(changeResponse.headers.get('X-Pantheon-D1-Cache'), 'HIT');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}

console.log('D1 read-amplification containment tests passed');
