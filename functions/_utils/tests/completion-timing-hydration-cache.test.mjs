import assert from 'node:assert/strict';
import { hydrateCharacterProgress } from '../character-storage.js';
import { onRequestGet as getLatestSnapshot } from '../../api/cloud/b/[id]/latest.js';

const originalCaches = globalThis.caches;
const cacheStore = new Map();
let storageRevision = 20;
let timingQueryCount = 0;
let timingQueryText = '';
let trackingMetaReads = 0;

function makeEnv() {
  return {
    PANTHEON_DB: {
      prepare(sql) {
        const query = String(sql);
        const statement = {
          bind(...args) { this.args = args; return this; },
          async first() {
            if (query.includes('SELECT migration_complete')) {
              return {
                migration_complete:1,
                revision:storageRevision,
                updated_at:storageRevision * 100,
                migration_at:1000,
                analytics_history_cleared_at:0
              };
            }
            if (query.includes('SELECT tracking_started_at')) {
              trackingMetaReads++;
              return { tracking_started_at:12345 };
            }
            if (query.includes('SELECT id, name, record_json, created_at, updated_at FROM data_records')) {
              return {
                id:'pantheon-main', name:'Pantheon',
                record_json:JSON.stringify({ schemaVersion:1, settings:{ memberDirectory:[], analyticsHistoryClearedAt:0 } }),
                created_at:1, updated_at:2
              };
            }
            throw new Error(`Unexpected D1 first() query: ${query}`);
          },
          async all() {
            if (query.includes('FROM character_task_cells')) return { results:[] };
            if (query.includes('FROM character_completion_timing')) {
              timingQueryCount++;
              timingQueryText = query;
              return { results:[{
                character_name:'Mysteln', week_key:'1765000000000', task_key:'weekly-one',
                task_name:'Weekly One', state:'done', at:Date.now()-1000, owner_key:'member-one'
              }] };
            }
            if (query.includes('FROM character_activity_events')) return { results:[] };
            if (query.includes('FROM character_weekly_archives')) return { results:[] };
            throw new Error(`Unexpected D1 all() query: ${query}`);
          }
        };
        return statement;
      }
    }
  };
}

try {
  globalThis.caches = {
    default: {
      async match(request) {
        const cached = cacheStore.get(request.url);
        return cached ? cached.clone() : undefined;
      },
      async put(request, response) {
        cacheStore.set(request.url, response.clone());
      }
    }
  };

  const env = makeEnv();
  const firstRecord = await hydrateCharacterProgress(env, { settings:{} });
  assert.equal(timingQueryCount, 1, 'the first full snapshot reads the timing window from D1 once');
  assert.equal(firstRecord.__pantheonCharacterStorageRevision, 20);
  assert.equal(firstRecord.__pantheonTimingHydrationCacheHit, false);
  assert.equal(firstRecord.completionTiming['1765000000000'].Mysteln['Weekly One'].state, 'done');
  assert.match(timingQueryText, /WHERE\s+t\.at\s*>=\s*\?/i, 'the range scan has one consolidated lower bound');
  assert.doesNotMatch(timingQueryText, /t\.at\s*>=\s*\?\s+AND\s+t\.at\s*>=/i, 'the redundant duplicate timestamp predicate is gone');
  assert.doesNotMatch(timingQueryText, /ORDER\s+BY/i, 'the full-history query does not sort rows it immediately folds into an object map');

  // A newer storage revision appears before the edge cache expires. The hydrated
  // timing slice remains at revision 20 and that older cursor lets /changes replay
  // any writes made after the cached slice was captured.
  storageRevision = 21;
  const secondRecord = await hydrateCharacterProgress(env, { settings:{} });
  assert.equal(timingQueryCount, 1, 'a warm edge cache prevents another timing-table scan');
  assert.equal(secondRecord.__pantheonTimingHydrationCacheHit, true);
  assert.equal(secondRecord.__pantheonCharacterStorageRevision, 20, 'the cached revision is preserved so incremental sync can catch up');
  assert.equal(secondRecord.completionTiming['1765000000000'].Mysteln['Weekly One'].state, 'done');

  const latestResponse = await getLatestSnapshot({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/latest'),
    env,
    data:{ session:{ discordId:'viewer-1' } }
  });
  assert.equal(latestResponse.status, 200);
  assert.equal(latestResponse.headers.get('X-Pantheon-Timing-Snapshot-Cache'), 'HIT',
    'the full /latest route exposes a diagnostic header proving timing-cache reuse');
  const latestPayload = await latestResponse.json();
  assert.equal(latestPayload.metadata.characterStorageRevision, 20,
    'the full snapshot publishes the cache revision as its incremental-sync cursor');
  assert.equal(timingQueryCount, 1, 'a further full /latest request does not rescan timing history');

  const cachedEntry = [...cacheStore.entries()].find(([key]) => key.includes('completion-timing-hydration'));
  assert.ok(cachedEntry, 'the guild-wide timing slice is stored in the edge cache');
  const cacheResponse = cachedEntry[1];
  assert.equal(cacheResponse.headers.get('Cache-Control'), 'public, s-maxage=300');

  console.log('Completion timing hydration cache/read-budget tests passed');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}
