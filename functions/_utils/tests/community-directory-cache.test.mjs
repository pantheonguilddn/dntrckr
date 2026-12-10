import assert from 'node:assert/strict';
import { loadCommunityDirectory } from '../community.js';

const oldCaches = globalThis.caches;
const store = new Map();
let d1Reads = 0;
globalThis.caches = { default: {
  async match(key) { return store.get(key.url)?.clone(); },
  async put(key, response) { store.set(key.url, response.clone()); }
} };

const record = {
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
} finally {
  if (oldCaches === undefined) delete globalThis.caches;
  else globalThis.caches = oldCaches;
}

console.log('Shared community directory cache tests passed');
