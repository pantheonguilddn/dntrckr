import assert from 'node:assert/strict';
import { invalidateCommunityDirectoryCache, loadCommunityDirectory } from '../community.js';

const oldCaches = globalThis.caches;
const store = new Map();
let d1Reads = 0;
globalThis.caches = { default: {
  async match(key) { return store.get(key.url)?.clone(); },
  async put(key, response) { store.set(key.url, response.clone()); },
  async delete(key) { return store.delete(key.url); }
} };

let record = {
  settings: {
    memberDirectory: [{ id:'m1', name:'Member One', profileConfirmedDiscordId:'discord-1', characters:['Char One'] }],
    categories: [{ name:'Weeklies', group:'Weeklies', tasks:['Task A'] }],
    extraDungeonTasks:['Extra A'],
    lootWeights:{ 'Task A':4 },
    scholarship:{ privateLedger:'must-not-be-cached' }
  },
  cells:{ 'Char One':{ 'Task A':{ state:'done', note:'private note' } } }
};
const env = { PANTHEON_DB:{ prepare(sql) { return { bind() { return this; }, async first() { d1Reads++; return { record_json:JSON.stringify(record) }; } }; } } };
try {
  const first = await loadCommunityDirectory(env);
  assert.equal(d1Reads, 1, 'first directory load performs one canonical main-row read');
  assert.equal(first.members.length, 1);
  assert.equal(first.record.settings.categories[0].tasks[0], 'Task A');
  assert.equal(first.record.settings.lootWeights['Task A'], 4);
  assert.equal('cells' in first.record, false, 'private Tracker cells are not included in the directory cache projection');
  assert.equal('scholarship' in first.record.settings, false, 'private ledger data is not included in the directory cache projection');

  const second = await loadCommunityDirectory({ PANTHEON_DB:{ prepare(){ throw new Error('warm directory cache must avoid D1'); } } });
  assert.equal(second.members[0].name, 'Member One');
  assert.equal(d1Reads, 1, 'subsequent endpoint in the same edge uses cached directory without a D1 read');
  const cached = [...store.values()][0];
  assert.equal(cached.headers.get('Cache-Control'), 'public, s-maxage=300');

  // A successful member-registration write must invalidate both the shared
  // directory projection and the derived presence list in the current colo.
  const presenceKey = 'https://dntrckr.pages.dev/__pantheon-cache/presence-v1';
  store.set(presenceKey, new Response(JSON.stringify({ users:[{ id:'discord-1', pantheonName:'Old Name' }] })));
  record = { settings:{ memberDirectory:[{ id:'m1', name:'Updated Member', profileConfirmedDiscordId:'discord-1', characters:['Char One','New Alt'] }], categories:[], extraDungeonTasks:[], lootWeights:{} } };
  assert.equal(await invalidateCommunityDirectoryCache(new Request('https://dntrckr.pages.dev/api/cloud/b/pantheon-main')), true);
  assert.equal(store.has('https://pantheon-cache.internal/community-directory-v1'), false, 'directory cache is deleted after a member write');
  assert.equal(store.has(presenceKey), false, 'presence list cache is deleted after a member write');
  const refreshed = await loadCommunityDirectory(env);
  assert.equal(refreshed.members[0].name, 'Updated Member', 'next directory read sees the committed member update');
  assert.equal(refreshed.members[0].characters.length, 2, 'next directory read sees newly registered characters');
  assert.equal(d1Reads, 2, 'cache invalidation causes exactly one fresh canonical row read');
} finally {
  if (oldCaches === undefined) delete globalThis.caches;
  else globalThis.caches = oldCaches;
}

console.log('Shared community directory cache tests passed');
