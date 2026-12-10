import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { onRequestGet as getMemberProfile } from '../../api/community/profile.js';
import { getSession, makeSessionCookie } from '../auth.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const profileSource = readFileSync(resolve(root, 'functions/api/community/profile.js'), 'utf8');
const indexSource = readFileSync(resolve(root, 'index.html'), 'utf8');

// The profile GET endpoint must never scan owner-scoped task cells. Member activity
// is calculated from the Tracker snapshot already hydrated in the authenticated tab.
assert.doesNotMatch(profileSource, /loadWeeklyActivity|FROM\s+character_task_cells|JOIN\s+character_task_cells/i,
  'member profile GET does not scan per-character task progress');
assert.match(profileSource, /Cloudflare's \/api middleware has already authenticated this session/,
  'the duplicate enabled-user lookup is removed only because middleware has already enforced it');
assert.match(indexSource, /function getGuildMemberLocalActivity\(profile\)/,
  'profile activity is calculated locally from the in-memory Tracker');
assert.match(indexSource, /const guildMemberExtrasCache = new Map\(\)/,
  'reopening the same member profile does not repeat the profile request in this browser session');

const originalCaches = globalThis.caches;
const cacheStore = new Map();
const directoryPayload = {
  record: { settings: { categories: [] } },
  members: [
    { id:'viewer-member', name:'Viewer', profileConfirmedDiscordId:'viewer-discord' },
    { id:'target-member', name:'Target', profileConfirmedDiscordId:'target-discord' }
  ]
};
let dbStatements = [];
try {
  globalThis.caches = {
    default: {
      async match(request) {
        if (request.url.includes('community-directory-v1')) return new Response(JSON.stringify(directoryPayload));
        const cached = cacheStore.get(request.url);
        return cached ? cached.clone() : undefined;
      },
      async put(request, response) {
        cacheStore.set(request.url, response.clone());
      }
    }
  };
  const env = {
    PANTHEON_DB: {
      prepare(sql) {
        dbStatements.push(String(sql));
        return {
          bind() { return this; },
          async first() { return { bio:'hello', banner_data_url:'', banner_text_mode:'light', updated_at:123 }; },
          async run() { throw new Error('GET must not execute DDL or writes'); },
          async all() { throw new Error('GET must not scan task rows'); }
        };
      }
    }
  };
  const request = () => new Request('https://dntrckr.pages.dev/api/community/profile?memberId=target-member');
  const context = () => ({ request:request(), env, data:{ session:{ discordId:'viewer-discord' } } });

  const first = await getMemberProfile(context());
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('X-Pantheon-D1-Cache'), 'MISS');
  const firstPayload = await first.json();
  assert.equal(firstPayload.bio, 'hello');
  assert.equal(firstPayload.activitySnapshot, null);
  assert.equal(firstPayload.nextFocus, null);
  assert.equal(dbStatements.length, 1, 'cold profile fetch performs only one D1 read for the bio/banner row');
  assert.match(dbStatements[0], /FROM\s+guild_member_profiles/i);
  assert.doesNotMatch(dbStatements[0], /allowed_users|character_task_cells|data_records/i);

  const second = await getMemberProfile(context());
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('X-Pantheon-D1-Cache'), 'HIT');
  assert.equal(dbStatements.length, 1, 'warm profile fetch is served from edge cache without another profile-row read');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}

// End-to-end API-path simulation: include the Pages auth middleware lookup as well.
// A cold edge may need one session lookup and one public-profile row lookup when the
// shared directory is already cached; repeated requests within TTLs must add no reads.
const integratedCaches = new Map();
const integratedStatements = [];
try {
  globalThis.caches = {
    default: {
      async match(request) {
        const cached = integratedCaches.get(request.url);
        return cached ? cached.clone() : undefined;
      },
      async put(request, response) { integratedCaches.set(request.url, response.clone()); }
    }
  };
  const integratedEnv = {
    PANTHEON_DB: {
      prepare(sql) {
        const statement = String(sql);
        integratedStatements.push(statement);
        return {
          bind() { return this; },
          async first() {
            if (/FROM\s+sessions\s+s/i.test(statement)) return {
              discord_id:'viewer-discord', username:'Viewer', avatar:'', expires_at:Date.now()+20*86400000, role:'member', label:'Viewer'
            };
            if (/SELECT\s+record_json\s+FROM\s+data_records/i.test(statement)) return { record_json:JSON.stringify({ settings:{ memberDirectory:directoryPayload.members, categories:[], extraDungeonTasks:[], lootWeights:{} } }) };
            if (/FROM\s+guild_member_profiles/i.test(statement)) return {
              bio:'hello', banner_data_url:'', banner_text_mode:'light', updated_at:123
            };
            throw new Error(`Unexpected D1 read: ${statement}`);
          },
          async run() { throw new Error('Read path must not perform D1 writes or DDL'); },
          async all() { throw new Error('Read path must not scan D1 row sets'); }
        };
      }
    }
  };
  const fullRequest = () => new Request('https://dntrckr.pages.dev/api/community/profile?memberId=target-member', {
    headers:{ Cookie:makeSessionCookie('member-profile-budget-test-token') }
  });
  async function fullProfileRequest() {
    const request = fullRequest();
    const session = await getSession(request, integratedEnv);
    assert.ok(session, 'middleware authenticates the profile request');
    return getMemberProfile({ request, env:integratedEnv, data:{ session } });
  }

  const cold = await fullProfileRequest();
  assert.equal(cold.status, 200);
  assert.equal(integratedStatements.length, 3, 'cold full request performs one session lookup, one shared directory read, and one profile-row read');
  assert.match(integratedStatements[0], /FROM\s+sessions\s+s/i);
  assert.match(integratedStatements[1], /SELECT\s+record_json\s+FROM\s+data_records/i);
  assert.match(integratedStatements[2], /FROM\s+guild_member_profiles/i);
  assert.ok(integratedStatements.every(sql => !/character_task_cells|character_owners/i.test(sql)), 'no character progress table or repeated allowlist query is used by member profile path');

  const warm = await fullProfileRequest();
  assert.equal(warm.status, 200);
  assert.equal(warm.headers.get('X-Pantheon-D1-Cache'), 'HIT');
  assert.equal(integratedStatements.length, 3, 'warm session, directory, and profile caches prevent any additional D1 reads');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}

console.log('Member profile D1 read-budget tests passed');
