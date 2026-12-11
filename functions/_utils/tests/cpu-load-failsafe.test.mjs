import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const index = readFileSync(resolve(root, 'index.html'),'utf8');
const adminStorage = readFileSync(resolve(root, 'functions/api/admin/character-storage.js'),'utf8');
const latest = readFileSync(resolve(root, 'functions/api/cloud/b/[id]/latest.js'),'utf8');
const changes = readFileSync(resolve(root, 'functions/api/cloud/b/[id]/changes.js'),'utf8');

assert.match(index,/fetchWithTimeout\('\/api\/admin\/character-storage'[\s\S]*?10000\)/,
  'administrator storage readiness cannot leave browser startup waiting forever');
assert.match(index,/if \(!hadLocalSnapshot\)[\s\S]*?fetchRemoteRecord\(getCloudConfig\(\)\)/,
  'a known local snapshot avoids a second expensive full read when storage setup is failing');
assert.match(index,/remoteRefreshFailureCount[\s\S]*?remoteRefreshRetryAfterAt[\s\S]*?Math\.min\(300000/,
  'failed sync requests use bounded exponential backoff');
assert.match(index,/Live · last checked/,
  'a refresh skipped by cooldown restores a truthful live status instead of leaving a spinner');
assert.match(index,/Could not check · retrying in/,
  'failed sync requests visibly exit the checking state');
assert.doesNotMatch(adminStorage,/COUNT\(\*\) FROM character_task_cells|COUNT\(\*\) FROM character_completion_timing/,
  'the routine admin readiness check no longer scans whole progress tables for counts');
assert.match(latest,/latest-snapshot\/v2/,
  'the complete hydrated snapshot is cached by record and structural revision');
assert.match(latest,/X-Pantheon-Full-Snapshot-Cache/,
  'full-snapshot cache hits are observable in response headers');
assert.match(changes,/const PAGE_LIMIT = 300/,
  'each incremental response has a bounded page size');
assert.match(changes,/change_revision/,
  'incremental pages retain the revision boundary needed for safe cursor advancement');
assert.match(changes,/metadata:\{ characterStorageRevision:nextRevision/,
  "a paged delta does not advance the client cursor beyond returned changes");

const routeStart = index.indexOf('function handlePageRoute(');
const routeEnd = index.indexOf('function loadCloudForm(',routeStart);
const route = routeStart >= 0 && routeEnd > routeStart ? index.slice(routeStart,routeEnd) : '';
assert.ok(route,'could locate the navigation handler');
assert.doesNotMatch(route,/setTrackerLiveSyncNote\('checking'/,
  'navigation does not show checking unless an actual network check is about to run');

console.log('CPU/loading-state fail-safe tests passed');
