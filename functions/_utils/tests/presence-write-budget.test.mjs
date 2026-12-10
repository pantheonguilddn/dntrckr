import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { onRequestGet, onRequestPost } from '../../api/presence.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const presenceSource = readFileSync(resolve(root, 'functions/api/presence.js'), 'utf8');
const schemaSource = readFileSync(resolve(root, 'schema.sql'), 'utf8');
const storageSource = readFileSync(resolve(root, 'functions/_utils/character-storage.js'), 'utf8');

assert.ok(presenceSource.includes('ONLINE_WINDOW_MS = 11 * 60_000'));
assert.ok(presenceSource.includes('MIN_HEARTBEAT_WRITE_INTERVAL_MS = 270_000'));
assert.ok(presenceSource.includes('WHERE user_presence.last_seen_at <= excluded.last_seen_at - ?'));
assert.match(presenceSource, /COALESCE\(p\.avatar, ''\) AS avatar/);
assert.doesNotMatch(presenceSource, /SELECT s\.avatar FROM sessions/,
  'presence listing must not execute a correlated latest-session query for each guild member');
assert.match(presenceSource, /presence-heartbeat\/\$\{await sha256/,
  'same-colo duplicate tabs share a short heartbeat lease');
assert.match(presenceSource, /s-maxage=270/);
assert.match(presenceSource, /s-maxage=300/);
assert.match(presenceSource, /__pantheon-cache\/presence-v1/);
assert.doesNotMatch(presenceSource, /CREATE INDEX|ALTER TABLE|DROP INDEX/,
  'presence request handlers do not run schema DDL or rebuild indexes');

// The established r58 indexes stay in the deployed schema. Newer code must not drop them.
for (const preserved of [
  'idx_user_presence_seen', 'idx_allowed_users_enabled', 'idx_sessions_user', 'idx_sessions_user_created',
  'idx_character_task_cells_updated', 'idx_character_timing_week', 'idx_character_timing_character_at',
  'idx_character_timing_at', 'idx_character_activity_week', 'idx_character_activity_character_at',
  'idx_character_activity_at'
]) {
  assert.ok(schemaSource.includes(preserved), `${preserved} from the r58 schema remains present`);
}
for (const preserved of [
  'idx_character_task_cells_updated', 'idx_character_timing_week', 'idx_character_timing_character_at',
  'idx_character_timing_at', 'idx_character_activity_week', 'idx_character_activity_character_at',
  'idx_character_activity_at'
]) {
  assert.ok(storageSource.includes(preserved), `${preserved} is preserved by the additive storage upgrade`);
}
assert.doesNotMatch(storageSource + presenceSource, /DROP INDEX/i,
  'no deployment or runtime path drops/rebuilds existing indexes');

const calls = [];
function makeDb({ fail = false } = {}) {
  return {
    calls,
    prepare(sql) {
      return {
        sql,
        bind(...values) { this.values = values; return this; },
        async run() {
          calls.push({ type:'run', sql:this.sql, values:this.values || [] });
          if (fail) throw new Error('D1 should not be called after heartbeat lease is set');
          return { success:true, meta:{ changes:1 } };
        },
        async all() {
          calls.push({ type:'all', sql:this.sql, values:this.values || [] });
          return { results:[{ id:'member-123', label:'Member', username:'Member', discordName:'Member', avatar:'avatar-hash', role:'member', lastSeenAt:Date.now(), online:1 }] };
        }
      };
    },
    async batch() { throw new Error('Presence handlers must not run schema DDL batches.'); }
  };
}

const previousCaches = globalThis.caches;
try {
  const cacheStore = new Map();
  globalThis.caches = { default:{
    async match(key) { return cacheStore.get(key.url)?.clone() || undefined; },
    async put(key, response) { cacheStore.set(key.url, response.clone()); return true; }
  } };

  // First heartbeat does one owner-row upsert; a second tab/member page in the same
  // Cloudflare colo is acknowledged without performing another D1 read/write.
  const firstHeartbeat = await onRequestPost({
    request:new Request('https://dntrckr.pages.dev/api/presence', { method:'POST' }),
    env:{ PANTHEON_DB:makeDb() },
    data:{ session:{ discordId:'member-123', username:'Member', avatar:'avatar-hash' } }
  });
  assert.equal(firstHeartbeat.status, 200);
  const upsert = calls.find(call => call.type === 'run' && call.sql.includes('INSERT INTO user_presence'));
  assert.ok(upsert, 'first heartbeat performs the single-member upsert');
  assert.ok(upsert.sql.includes('ON CONFLICT(discord_id) DO UPDATE'));
  assert.ok(upsert.sql.includes('WHERE user_presence.last_seen_at <= excluded.last_seen_at - ?'));
  assert.equal(upsert.values.at(-1), 270000,
    'database guard suppresses cross-colo or cache-race duplicate updates for 4.5 minutes');
  const runCountAfterFirst = calls.filter(call => call.type === 'run').length;
  const duplicateHeartbeat = await onRequestPost({
    request:new Request('https://dntrckr.pages.dev/api/presence', { method:'POST' }),
    env:{ PANTHEON_DB:makeDb({ fail:true }) },
    data:{ session:{ discordId:'member-123', username:'Member', avatar:'avatar-hash' } }
  });
  assert.equal(duplicateHeartbeat.status, 200);
  assert.equal((await duplicateHeartbeat.json()).deduplicated, true);
  assert.equal(calls.filter(call => call.type === 'run').length, runCountAfterFirst,
    'duplicate same-colo heartbeat is served without touching D1');

  // The guild directory is identical for authorized members. A warm edge response
  // returns without touching the D1 directory or community record.
  const presenceCacheKey = 'https://dntrckr.pages.dev/__pantheon-cache/presence-v1';
  cacheStore.set(presenceCacheKey, new Response(JSON.stringify({ users:[{ id:'member-123', label:'Member' }] })));
  const beforeGet = calls.length;
  const cachedPresence = await onRequestGet({
    request:new Request('https://dntrckr.pages.dev/api/presence'),
    data:{ session:{ discordId:'member-123' } },
    env:{ PANTHEON_DB:makeDb({ fail:true }) }
  });
  assert.equal(cachedPresence.status, 200);
  assert.equal(cachedPresence.headers.get('X-Pantheon-D1-Cache'), 'HIT');
  assert.equal(calls.length, beforeGet, 'presence-list cache hit performs zero D1 queries');

  // A cache miss executes one bounded directory query, no session subquery and one
  // indexed main-row directory lookup. The response is then cached for 60 seconds.
  cacheStore.clear();
  const listCalls = [];
  const listDb = {
    prepare(sql) {
      return {
        sql,
        bind(...values) { this.values=values; return this; },
        async all() { listCalls.push({sql:this.sql,values:this.values}); return {results:[]}; },
        async first() { listCalls.push({sql:this.sql,values:this.values}); return {record_json:JSON.stringify({settings:{memberDirectory:[]}})}; }
      };
    }
  };
  const miss = await onRequestGet({
    request:new Request('https://dntrckr.pages.dev/api/presence'),
    data:{ session:{ discordId:'member-123' } },
    env:{ PANTHEON_DB:listDb }
  });
  assert.equal(miss.status, 200);
  assert.equal(miss.headers.get('X-Pantheon-D1-Cache'), 'MISS');
  assert.equal(cacheStore.get(presenceCacheKey).headers.get('Cache-Control'), 'public, s-maxage=300',
    'a guild-wide roster result is shared at the edge for five minutes to collapse member fan-out');
  assert.equal(listCalls.length, 2, 'cache miss uses one indexed member-list query and one canonical directory-row query');
  assert.doesNotMatch(listCalls[0].sql, /FROM sessions/i, 'no session rows are scanned for member avatars');
  assert.ok(cacheStore.has(presenceCacheKey), 'result is cached for subsequent members in the same colo');
} finally {
  if (previousCaches === undefined) delete globalThis.caches;
  else globalThis.caches = previousCaches;
}

console.log('Presence read/write budget tests passed');
