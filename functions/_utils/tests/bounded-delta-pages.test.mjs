import assert from 'node:assert/strict';
import { onRequestGet as getChanges } from '../../api/cloud/b/[id]/changes.js';

const originalCaches = globalThis.caches;
const highWater = 1000;
const pageRows = 301;
let splitBoundaryRevision = false;
const makeRows = (query, sinceRevision) => {
  const rows = [];
  for (let i = 1; i <= pageRows; i++) {
    const revision = splitBoundaryRevision && i === pageRows
      ? sinceRevision + pageRows - 1
      : sinceRevision + i;
    const common = {
      change_revision:revision,
      character_name:'Mysteln',
      week_key:'1765000000000',
      task_key:`task-${sinceRevision + i}`,
      task_name:`Task ${sinceRevision + i}`,
      at:Date.now() - 1000,
      owner_key:'member-1',
      definition_name:`Task ${i}`
    };
    if (query.includes('JOIN character_task_cells')) {
      rows.push({ ...common, state:'done', note:'', updated_at:Date.now(), device_id:'device-1' });
    } else if (query.includes('JOIN character_completion_timing')) {
      rows.push({ ...common, state:'done' });
    } else {
      rows.push(common);
    }
  }
  return rows;
};

async function requestChanges(sinceRevision) {
  const statements = [];
  const env = { PANTHEON_DB:{ prepare(sql) {
    const query = String(sql);
    const statement = {
      args:[],
      bind(...args) { this.args = args; return this; },
      async first() {
        if (query.includes('SELECT tracking_started_at')) return { tracking_started_at:1234 };
        if (query.includes('SELECT migration_complete')) return {
          migration_complete:1,
          revision:highWater,
          updated_at:highWater * 10,
          migration_at:1000,
          analytics_history_cleared_at:0,
          full_revision:5
        };
        if (query.includes("change_type = 'feed'")) return { revision:highWater };
        if (query.includes("change_type = 'full'")) return null;
        throw new Error(`Unexpected first() SQL: ${query}`);
      },
      async all() {
        statements.push({ query, args:[...this.args] });
        if (query.includes('JOIN character_task_cells') || query.includes('JOIN character_completion_timing') || query.includes('JOIN character_activity_events')) {
          return { results:makeRows(query, Number(this.args[0]) || 0) };
        }
        throw new Error(`Unexpected all() SQL: ${query}`);
      }
    };
    return statement;
  } } };

  const response = await getChanges({
    params:{ id:'pantheon-main' },
    request:new Request(`https://dntrckr.pages.dev/api/cloud/b/pantheon-main/changes?sinceRevision=${sinceRevision}`),
    data:{ session:{ discordId:'member-1' } },
    env
  });
  return { response, statements };
}

try {
  globalThis.caches = { default:{ match:async () => undefined, put:async () => true } };
  const { response, statements } = await requestChanges(0);
  assert.equal(response.status,200);
  const payload = await response.json();
  assert.equal(payload.fullSnapshotRequired, undefined, 'a normal backlog is paginated rather than forced into an expensive full snapshot');
  assert.equal(payload.cells.length,300);
  assert.equal(payload.timing.length,300);
  assert.equal(payload.activityEvents.length,300);
  assert.equal(payload.metadata.characterStorageRevision,300,
    'the cursor advances through the last complete revision when the overflow sentinel belongs to the next revision');
  assert.equal(payload.metadata.serverHighWaterRevision,highWater);
  assert.equal(payload.metadata.hasMore,true);
  assert.equal(statements.length,3);
  for (const item of statements) {
    assert.match(item.query,/LIMIT\s+\?/i);
    assert.equal(item.args.at(-1),301,'each feed reads at most page size + one overflow sentinel');
  }

  // A second page must make progress instead of replaying the same 300 records.
  const second = await requestChanges(payload.metadata.characterStorageRevision);
  assert.equal(second.response.status,200);
  const secondPayload = await second.response.json();
  assert.equal(secondPayload.metadata.characterStorageRevision,600);
  assert.equal(secondPayload.cells[0].taskName,'Task 301');

  // Revision-only pagination cannot split a single revision containing more than the
  // page size. The route must fail closed instead of silently advancing or looping.
  splitBoundaryRevision = true;
  const oversized = await requestChanges(0);
  assert.equal(oversized.response.status,503);
  assert.equal((await oversized.response.json()).code,'DELTA_PAGE_BOUNDARY_TOO_LARGE');

  console.log('Bounded incremental-delta pagination tests passed');
} finally {
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
}
