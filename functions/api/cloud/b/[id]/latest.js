import { getRecord, jsonResponse, resolveRecordId } from '../../../../_utils/auth.js';
import { decodePantheonCompactRecord, encodePantheonCompactRecord } from '../../../../_utils/compact.js';
import {
  getCharacterActivityTrackingStartedAt,
  getCharacterStorageState,
  hydrateCharacterProgress
} from '../../../../_utils/character-storage.js';
import { denyNonAdminRevisionJournalAccess } from '../../../../_utils/admin-tool-access.js';
import { resolveDiscordOwnerMember } from '../../../../_utils/registration-guard.js';

const MAIN_ID = 'pantheon-main';
const LEDGER_OWNER_NAMES = new Set(['bio', 'cheean', 'cho']);
const latestSnapshotInFlight = new Map();
const COMPACT_MARKER = '__pantheonCompactV1';
const SCHOLARSHIP_KEY = '~T';

function normalizeOwner(value) { return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }
function hasLedgerAccess(session, record) {
  if (!session?.discordId) return false;
  const candidates = [session.label, session.username].map(normalizeOwner).filter(Boolean);
  const members = Array.isArray(record?.settings?.memberDirectory) ? record.settings.memberDirectory : [];
  const confirmedOwner = resolveDiscordOwnerMember(session, members);
  if (confirmedOwner && (confirmedOwner.ledgerAccess === true || LEDGER_OWNER_NAMES.has(normalizeOwner(confirmedOwner.name)))) return true;
  for (const candidate of candidates) {
    if (!LEDGER_OWNER_NAMES.has(candidate)) continue;
    const matchingMember = members.find(member => normalizeOwner(member?.name) === candidate);
    if (matchingMember?.profileConfirmedDiscordId && String(matchingMember.profileConfirmedDiscordId) !== String(session.discordId)) continue;
    return true;
  }
  return false;
}
function accessDirectory(record) {
  const members = Array.isArray(record?.settings?.memberDirectory) ? record.settings.memberDirectory : [];
  return members.map(member => ({
    name:String(member?.name || '').slice(0, 80),
    profileConfirmedDiscordId:String(member?.profileConfirmedDiscordId || '').slice(0, 100),
    ledgerAccess:member?.ledgerAccess === true
  }));
}
function redactPackedLedgerRecord(packed) {
  if (!packed || typeof packed !== 'object') return packed;
  // The compact wire format has already reduced the large cells payload. Clone only
  // the root and scholarship property rather than decoding/re-encoding the whole record.
  if (packed[COMPACT_MARKER] === 1 && packed.payload && typeof packed.payload === 'object') {
    return { ...packed, payload:{ ...packed.payload, [SCHOLARSHIP_KEY]:{} } };
  }
  return { ...packed, scholarship:{} };
}
function hydrationCacheKey(origin, { recordUpdatedAt, storageState, activityTrackingStartedAt }) {
  const state = storageState || {};
  const parts = [
    Number(recordUpdatedAt) || 0,
    Number(state.migration_at) || 0,
    Number(state.full_revision) || 0,
    Number(state.analytics_history_cleared_at) || 0,
    Number(activityTrackingStartedAt) || 0
  ];
  return new Request(`${origin}/__pantheon-cache/latest-snapshot/v2/${MAIN_ID}/${parts.join('/')}`);
}
function metadataCacheKey(origin, snapshotKey) {
  return new Request(`${snapshotKey.url}/access-directory`);
}
function withCacheHeader(response, status) {
  const headers = new Headers(response.headers);
  headers.set('X-Pantheon-Full-Snapshot-Cache', status);
  return new Response(response.body, { status:response.status, statusText:response.statusText, headers });
}

export async function onRequestGet(context) {
  const { params, env, request, data } = context;
  const requestedId = String(params.id || '');
  const isCanonicalMain = requestedId === MAIN_ID;
  if (!isCanonicalMain) {
    const denied = await denyNonAdminRevisionJournalAccess(context, requestedId);
    if (denied) return denied;
  }

  if (!isCanonicalMain) {
    const row = await getRecord(env, requestedId);
    if (!row) return jsonResponse({ message:'Record not found.' },404);
    try {
      const packed = JSON.parse(row.record_json);
      const resolvedId = await resolveRecordId(env, requestedId);
      const decoded = decodePantheonCompactRecord(packed);
      const responseRecord = resolvedId === MAIN_ID
        ? (hasLedgerAccess(data?.session, decoded) ? encodePantheonCompactRecord(decoded) : redactPackedLedgerRecord(packed))
        : packed;
      return jsonResponse({ metadata:{ id:requestedId, name:row.name, private:true, updatedAt:row.updated_at, recordUpdatedAt:Number(row.updated_at)||0 }, record:responseRecord });
    } catch (_) { return jsonResponse({ message:'Stored record is corrupt.' },500); }
  }

  const db = env?.PANTHEON_DB;
  if (!db) return jsonResponse({ message:'The Pantheon D1 binding is unavailable.' },503);

  try {
    // Read only the small revision column first. A warm final-snapshot cache can then
    // answer without selecting, parsing, decoding, hydrating, or re-encoding record_json.
    const revisionRow = await db.prepare('SELECT updated_at FROM data_records WHERE id = ? LIMIT 1').bind(MAIN_ID).first();
    if (!revisionRow) return jsonResponse({ message:'Record not found.' },404);
    const [storageState, activityTrackingStartedAt] = await Promise.all([
      getCharacterStorageState(env).catch(() => null),
      getCharacterActivityTrackingStartedAt(env).catch(() => 0)
    ]);
    const origin = new URL(request.url).origin;
    const cache = globalThis.caches?.default;
    let key = hydrationCacheKey(origin, { recordUpdatedAt:revisionRow.updated_at, storageState, activityTrackingStartedAt });
    let accessMembers = null;

    if (cache) {
      try {
        const accessResponse = await cache.match(metadataCacheKey(origin, key));
        if (accessResponse) accessMembers = await accessResponse.json();
      } catch (_) { accessMembers = null; }
    }

    let packedRow = null;
    let decoded = null;
    if (!accessMembers) {
      packedRow = await db.prepare('SELECT id, name, record_json, created_at, updated_at FROM data_records WHERE id = ? LIMIT 1').bind(MAIN_ID).first();
      if (!packedRow) return jsonResponse({ message:'Record not found.' },404);
      const packed = JSON.parse(packedRow.record_json);
      decoded = decodePantheonCompactRecord(packed);
      accessMembers = accessDirectory(decoded);
      if (cache) {
        try {
          await cache.put(metadataCacheKey(origin, key), new Response(JSON.stringify(accessMembers), {
            headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
          }));
        } catch (_) { /* Access metadata is safe to recompute on the next cold request. */ }
      }
      // A concurrent whole-record write can race the small revision read. Use the exact
      // version we selected so the response never gets cached under the previous version.
      if ((Number(packedRow.updated_at)||0) !== (Number(revisionRow.updated_at)||0)) {
        key = hydrationCacheKey(origin, { recordUpdatedAt:packedRow.updated_at, storageState, activityTrackingStartedAt });
        if (cache) {
          try {
            await cache.put(metadataCacheKey(origin, key), new Response(JSON.stringify(accessMembers), {
              headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
            }));
          } catch (_) { /* The new-version access metadata can be recomputed later. */ }
        }
      }
    }

    const accessRecord = { settings:{ memberDirectory:Array.isArray(accessMembers) ? accessMembers : [] } };
    const ledgerAllowed = hasLedgerAccess(data?.session, accessRecord);
    const responseCacheKey = new Request(`${key.url}/${ledgerAllowed ? 'ledger' : 'public'}`);
    if (cache) {
      try {
        const cached = await cache.match(responseCacheKey);
        if (cached) return withCacheHeader(cached, 'HIT');
      } catch (_) { /* Rebuild from the authoritative record on cache failure. */ }
    }

    const flightKey = responseCacheKey.url;
    const existingFlight = latestSnapshotInFlight.get(flightKey);
    if (existingFlight) {
      const shared = await existingFlight;
      return withCacheHeader(shared.clone(), 'COALESCED');
    }

    const flight = (async () => {
      if (!packedRow) {
        packedRow = await db.prepare('SELECT id, name, record_json, created_at, updated_at FROM data_records WHERE id = ? LIMIT 1').bind(MAIN_ID).first();
        if (!packedRow) throw new Error('Record not found.');
        decoded = decodePantheonCompactRecord(JSON.parse(packedRow.record_json));
        // Refresh the access-directory cache if it was missing or the record raced a write.
        const actualMembers = accessDirectory(decoded);
        if (cache) {
          try {
            await cache.put(metadataCacheKey(origin, key), new Response(JSON.stringify(actualMembers), {
              headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
            }));
          } catch (_) { /* The snapshot remains valid without the access cache. */ }
        }
      }
      decoded = decoded || decodePantheonCompactRecord(JSON.parse(packedRow.record_json));
      await hydrateCharacterProgress(env, decoded, { storageState, activityTrackingStartedAt });
      const characterStorageUpdatedAt = Number(decoded?.__pantheonCharacterStorageUpdatedAt) || 0;
      const characterStorageRevision = Number(decoded?.__pantheonCharacterStorageRevision) || 0;
      const baseRecord = encodePantheonCompactRecord(decoded);
      const responseRecord = ledgerAllowed ? baseRecord : redactPackedLedgerRecord(baseRecord);
      const payload = {
        metadata:{
          id:MAIN_ID,
          name:packedRow.name,
          private:true,
          updatedAt:packedRow.updated_at,
          recordUpdatedAt:Number(packedRow.updated_at)||0,
          characterStorageUpdatedAt,
          characterStorageRevision
        },
        record:responseRecord
      };
      const response = jsonResponse(payload,200,{
        'X-Pantheon-Progress-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
        'X-Pantheon-Cells-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
        'X-Pantheon-Timing-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
        'X-Pantheon-Activity-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
        'X-Pantheon-Full-Snapshot-Cache':'MISS'
      });
      if (cache) {
        try {
          await cache.put(responseCacheKey, new Response(response.clone().body, {
            status:200,
            headers:{
              'Content-Type':'application/json; charset=utf-8',
              'Cache-Control':'public, s-maxage=60',
              'X-Pantheon-Progress-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
              'X-Pantheon-Cells-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
              'X-Pantheon-Timing-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
              'X-Pantheon-Activity-Snapshot-Cache':String(decoded?.__pantheonProgressHydrationCacheStatus || 'MISS'),
              'X-Pantheon-Full-Snapshot-Cache':'MISS'
            }
          }));
        } catch (_) { /* D1 response remains usable if Cache API storage is unavailable. */ }
      }
      return response;
    })();

    latestSnapshotInFlight.set(flightKey, flight);
    try {
      const response = await flight;
      return withCacheHeader(response.clone(), 'MISS');
    } finally {
      if (latestSnapshotInFlight.get(flightKey) === flight) latestSnapshotInFlight.delete(flightKey);
    }
  } catch (_) {
    return jsonResponse({ message:'Stored record could not be loaded. The last local Tracker snapshot remains unchanged.' },503);
  }
}
