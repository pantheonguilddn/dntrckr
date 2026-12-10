import { jsonResponse, resolveRecordId } from '../../../../_utils/auth.js';
import { denyNonAdminRevisionJournalAccess } from '../../../../_utils/admin-tool-access.js';
import { getCharacterStorageState, getCharacterActivityTrackingStartedAt } from '../../../../_utils/character-storage.js';

// Lightweight revision check. Do not SELECT or transmit record_json unless the
// caller detects a changed revision and fetches /latest.
export async function onRequestGet(context) {
  const { params, env, request } = context;
  const requestedId = String(params.id || '');
  // The main Tracker ID is canonical. Avoid an alias-table read on every poll.
  const targetId = requestedId === 'pantheon-main' ? 'pantheon-main' : await resolveRecordId(env, requestedId);
  if (!targetId) return jsonResponse({ message: 'Invalid record ID.' }, 400);
  // The main tracker is the normal polling target. Skip the revision-journal access
  // helper for it because that helper reads and decodes the entire main record to
  // discover the separate journal ID. Only non-main records need that restriction.
  if (targetId !== 'pantheon-main') {
    const denied = await denyNonAdminRevisionJournalAccess(context, requestedId);
    if (denied) return denied;
  }
  // Revision metadata is identical for every authenticated guild member. A short shared per-edge cache collapses staggered member-tab status polls
  // without caching the full Tracker record or any user-specific response. Middleware still authenticates
  // every caller before this function runs.
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(`${new URL(request.url).origin}/__pantheon-cache/tracker-status/${encodeURIComponent(targetId)}`);
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const payload = await cached.json();
        if (payload?.metadata) payload.metadata.serverTime = Date.now();
        return jsonResponse(payload, 200, { 'X-Pantheon-D1-Cache':'HIT' });
      }
    } catch (_) { /* A cache miss must never block the authoritative D1 read. */ }
  }
  const row = await env.PANTHEON_DB.prepare('SELECT updated_at FROM data_records WHERE id = ? LIMIT 1').bind(targetId).first();
  if (!row) return jsonResponse({ message: 'Record not found.' }, 404);
  const recordUpdatedAt = Number(row.updated_at) || 0;
  let characterStorageUpdatedAt = 0;
  let characterStorageRevision = 0;
  let characterStorageReady = false;
  let characterStorageMigrating = false;
  let activityTrackingStartedAt = 0;
  if (targetId === 'pantheon-main') {
    try { activityTrackingStartedAt = await getCharacterActivityTrackingStartedAt(env); } catch (_) { /* Insights may be unavailable while the independent activity table is prepared. */ }
    try {
      const storage = await getCharacterStorageState(env);
      characterStorageReady = Number(storage?.migration_complete) === 1;
      characterStorageMigrating = Number(storage?.migration_in_progress) === 1 && Number(storage?.migration_lock_until) > Date.now();
      if (characterStorageReady) { characterStorageUpdatedAt = Number(storage.updated_at) || 0; characterStorageRevision = Number(storage.revision) || 0; }
    } catch (_) { /* Legacy status remains readable until the additive migration is installed. */ }
  }
  const updatedAt = Math.max(recordUpdatedAt, characterStorageUpdatedAt);
  const payload = { metadata: { id: requestedId, updatedAt, recordUpdatedAt, characterStorageUpdatedAt, characterStorageRevision, activityTrackingStartedAt, serverTime: Date.now(), characterStorageReady, characterStorageMigrating } };
  if (edgeCache) {
    try {
      const cachePayload = { ...payload, metadata:{ ...payload.metadata, serverTime:0 } };
      const cacheResponse = new Response(JSON.stringify(cachePayload), { headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=30' } });
      const write = edgeCache.put(cacheKey, cacheResponse);
      if (typeof context.waitUntil === 'function') context.waitUntil(write); else await write;
    } catch (_) { /* Caching is an optimization only; the fresh response is still valid. */ }
  }
  return jsonResponse(payload, 200, { 'X-Pantheon-D1-Cache':'MISS' });
}
