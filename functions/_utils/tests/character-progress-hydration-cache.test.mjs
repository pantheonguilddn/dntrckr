import assert from 'node:assert/strict';
import { hydrateCharacterProgress } from '../character-storage.js';
import { onRequestGet as getLatestSnapshot } from '../../api/cloud/b/[id]/latest.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const cloudWriteSource = readFileSync(resolve(here, '../../api/cloud/b/[id].js'), 'utf8');
const adminCharactersSource = readFileSync(resolve(here, '../../api/admin/characters.js'), 'utf8');
assert.match(cloudWriteSource, /bumpCharacterStorageRevision\(env, savedAt\)/, 'whole-record changes that rebuild the owner/task index invalidate cached full snapshots');
assert.match(adminCharactersSource, /bumpCharacterStorageRevision\(context\.env, now\)/, 'admin character registration changes invalidate cached full snapshots');

const originalCaches = globalThis.caches;
const cacheStore = new Map();
let storageRevision = 20;
let fullRevision = 5;
let clearedAt = 0;
let activityTrackingStartedAt = 12345;
const queryCounts = { cells:0, timing:0, activity:0, archives:0 };
const queryTexts = {};
let latestMetadataReads = 0;
let latestFullRecordReads = 0;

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
                analytics_history_cleared_at:clearedAt,
                full_revision:fullRevision
              };
            }
            if (query.includes('SELECT tracking_started_at')) return { tracking_started_at:activityTrackingStartedAt };
            if (query.includes('SELECT updated_at FROM data_records')) {
              latestMetadataReads++;
              return { updated_at:2 };
            }
            if (query.includes('SELECT id, name, record_json, created_at, updated_at FROM data_records')) {
              latestFullRecordReads++;
              return {
                id:'pantheon-main', name:'Pantheon',
                record_json:JSON.stringify({ schemaVersion:1, settings:{ memberDirectory:[], analyticsHistoryClearedAt:clearedAt } }),
                created_at:1, updated_at:2
              };
            }
            throw new Error(`Unexpected D1 first() query: ${query}`);
          },
          async all() {
            queryTexts[Object.keys(queryCounts).find(key => query.includes(`FROM character_${key === 'cells' ? 'task_cells' : key === 'timing' ? 'completion_timing' : key === 'activity' ? 'activity_events' : 'weekly_archives'}`)) || 'other'] = query;
            if (query.includes('FROM character_task_cells')) {
              queryCounts.cells++;
              return { results:[{
                character_name:'Mysteln', task_key:'weekly-one', task_name:'Weekly One',
                state:'done', note:'', updated_at:1000, device_id:'device-one', definition_name:'Weekly One'
              }] };
            }
            if (query.includes('FROM character_completion_timing')) {
              queryCounts.timing++;
              return { results:[{
                character_name:'Mysteln', week_key:'1765000000000', task_key:'weekly-one',
                task_name:'Weekly One', state:'done', at:Date.now()-1000, owner_key:'member-one'
              }] };
            }
            if (query.includes('FROM character_activity_events')) {
              queryCounts.activity++;
              return { results:[{
                character_name:'Mysteln', week_key:'1765000000000', task_key:'weekly-one',
                task_name:'Weekly One', at:Date.now()-500, owner_key:'member-one'
              }] };
            }
            if (query.includes('FROM character_weekly_archives')) {
              queryCounts.archives++;
              return { results:[] };
            }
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
  assert.deepEqual({ cells:queryCounts.cells, timing:queryCounts.timing, activity:queryCounts.activity },
    { cells:1, timing:1, activity:1 }, 'the first full snapshot reads each hydration dataset once');
  assert.equal(firstRecord.__pantheonCharacterStorageRevision, 20);
  assert.equal(firstRecord.__pantheonProgressHydrationCacheStatus, 'MISS');
  assert.equal(firstRecord.cells.Mysteln['Weekly One'].state, 'done');
  assert.equal(firstRecord.completionTiming['1765000000000'].Mysteln['Weekly One'].state, 'done');
  assert.equal(firstRecord.completionEvents.length, 1);

  assert.match(queryTexts.cells, /ORDER\s+BY\s+o\.character_name/i, 'the established cell row ordering is preserved');
  assert.match(queryTexts.timing, /WHERE\s+t\.at\s*>=\s*\?/i, 'timing rows use one consolidated lower bound');
  assert.doesNotMatch(queryTexts.timing, /t\.at\s*>=\s*\?\s+AND\s+t\.at\s*>=/i, 'the duplicate timestamp predicate is removed');
  assert.match(queryTexts.timing, /ORDER\s+BY\s+t\.week_key/i, 'the established timing row ordering is preserved');
  assert.match(queryTexts.activity, /WHERE\s+e\.at\s*>=\s*\?/i, 'activity rows use one consolidated lower bound');
  assert.doesNotMatch(queryTexts.activity, /e\.at\s*>=\s*\?\s+AND\s+e\.at\s*>=/i, 'the duplicate activity timestamp predicate is removed');

  // New cell/timing/activity edits must be replayed from the older shared snapshot
  // cursor via /changes; they must not invalidate this cache on every checkbox save.
  storageRevision = 21;
  const secondRecord = await hydrateCharacterProgress(env, { settings:{} });
  assert.equal(queryCounts.cells, 1, 'a warm cache avoids another full character_task_cells scan');
  assert.equal(queryCounts.timing, 1, 'a warm cache avoids another completion-timing scan');
  assert.equal(queryCounts.activity, 1, 'a warm cache avoids another activity-events scan');
  assert.equal(secondRecord.__pantheonProgressHydrationCacheStatus, 'HIT');
  assert.equal(secondRecord.__pantheonCharacterStorageRevision, 20, 'the cached revision is preserved for incremental catch-up');

  const latestResponse = await getLatestSnapshot({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/latest'),
    env,
    data:{ session:{ discordId:'viewer-1' } }
  });
  assert.equal(latestResponse.status, 200);
  assert.equal(latestResponse.headers.get('X-Pantheon-Progress-Snapshot-Cache'), 'HIT');
  assert.equal(latestResponse.headers.get('X-Pantheon-Cells-Snapshot-Cache'), 'HIT');
  assert.equal(latestResponse.headers.get('X-Pantheon-Timing-Snapshot-Cache'), 'HIT');
  assert.equal(latestResponse.headers.get('X-Pantheon-Activity-Snapshot-Cache'), 'HIT');
  const latestPayload = await latestResponse.json();
  assert.equal(latestPayload.metadata.characterStorageRevision, 20,
    'the full snapshot publishes the cache revision as its incremental-sync cursor');
  assert.equal(latestResponse.headers.get('X-Pantheon-Full-Snapshot-Cache'), 'MISS');
  const fullReadsAfterColdSnapshot = latestFullRecordReads;
  const cachedLatestResponse = await getLatestSnapshot({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/latest'),
    env,
    data:{ session:{ discordId:'viewer-2' } }
  });
  assert.equal(cachedLatestResponse.status, 200);
  assert.equal(cachedLatestResponse.headers.get('X-Pantheon-Full-Snapshot-Cache'), 'HIT');
  assert.equal(latestFullRecordReads, fullReadsAfterColdSnapshot,
    'a warm final-snapshot cache avoids selecting and parsing the large record_json field');

  // Ordinary checkbox revisions intentionally do not invalidate the full snapshot cache;
  // its older cursor lets /changes replay writes without rebuilding the guild-wide object.
  storageRevision = 22;
  const ordinaryWriteCachedResponse = await getLatestSnapshot({
    params:{ id:'pantheon-main' },
    request:new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main/latest'),
    env,
    data:{ session:{ discordId:'viewer-3' } }
  });
  assert.equal(ordinaryWriteCachedResponse.headers.get('X-Pantheon-Full-Snapshot-Cache'), 'HIT');
  assert.equal((await ordinaryWriteCachedResponse.json()).metadata.characterStorageRevision, 20,
    'ordinary cell writes retain the prior snapshot cursor for incremental replay');

  const cachedEntry = [...cacheStore.entries()].find(([key]) => key.includes('progress-hydration/v2'));
  assert.ok(cachedEntry, 'the combined guild-wide progress snapshot is stored in the edge cache');
  assert.equal(cachedEntry[1].headers.get('Cache-Control'), 'public, s-maxage=300');

  // Structural changes update the full-invalidation marker and therefore force a
  // fresh complete snapshot instead of returning old owner/task labels indefinitely.
  fullRevision = 6;
  const structurallyFresh = await hydrateCharacterProgress(env, { settings:{} });
  assert.equal(structurallyFresh.__pantheonProgressHydrationCacheStatus, 'MISS');
  assert.equal(structurallyFresh.__pantheonCharacterStorageRevision, 22);
  assert.equal(queryCounts.cells, 2);
  assert.equal(queryCounts.timing, 2);
  assert.equal(queryCounts.activity, 2);

  // Clearing analytics history also gets a separate cache key and a clean snapshot.
  clearedAt = Date.now() - 100;
  const afterClear = await hydrateCharacterProgress(env, { settings:{ analyticsHistoryClearedAt:clearedAt } });
  assert.equal(afterClear.__pantheonProgressHydrationCacheStatus, 'MISS');
  assert.equal(queryCounts.cells, 3);
  assert.equal(queryCounts.timing, 3);
  assert.equal(queryCounts.activity, 3);


  console.log('Full progress hydration cache/read-budget tests passed');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}
