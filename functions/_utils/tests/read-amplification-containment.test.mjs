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
assert.match(index, /onlinePresenceListTimer = setInterval\(\(\) => refreshOnlinePresence\(false\), 300000\)/, 'presence directory polling is reduced to five minutes');
assert.match(index, /lastPresenceFetchAt < 240000/, 'focus bursts cannot force repeated member-list scans');
assert.match(index, /localResetLastAttemptAt[\s\S]*?sinceAttempt < 30000/, 'reset retries are bounded to a minimum 30-second interval');
assert.match(index, /const delay = Math\.max\(30000,[\s\S]*?300000\)/, 'reset failures use a bounded exponential backoff');
assert.match(index, /localResetReconciledBoundary >= dueBoundary/, 'already-reconciled resets return without another full-record read');
assert.match(index, /if \(resetChanged\)[\s\S]*?fetchRemoteRecord/, 'full Tracker confirmation is reserved for an actual reset/archive change');
assert.match(statusSource, /Cache-Control':'public, s-maxage=10'/, 'the identical revision snapshot is briefly cached at each edge');
assert.match(presenceSource, /Cache-Control':'public, s-maxage=60'/, 'the shared authenticated member directory is edge-cached for 60 seconds');
assert.match(statusSource, /requestedId === 'pantheon-main' \? 'pantheon-main'/, 'canonical Tracker status polls skip an unnecessary alias lookup');
assert.match(changesSource, /tracker-changes\/\$\{MAIN_ID\}\/\$\{sinceRevision\}/, 'identical incremental deltas share a short edge cache');
assert.match(changesSource, /s-maxage=15/, 'incremental delta cache is deliberately short');
assert.match(authSource, /__pantheon-cache\/session\/\$\{tokenHash\}/, 'session lookups use token-hash keyed edge caching');
assert.match(authSource, /s-maxage=15/, 'session revocation changes propagate within 15 seconds');
assert.match(communitySource, /community-directory-v1/, 'Forum, Messages, Presence and Profiles share a common directory cache');
assert.match(communitySource, /s-maxage=30/, 'directory projection is cached for only 30 seconds');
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
