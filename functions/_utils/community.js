import { decodePantheonCompactRecord } from './compact.js';

const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const arr = value => Array.isArray(value) ? value : [];

const COMMUNITY_DIRECTORY_CACHE_KEY = new Request('https://pantheon-cache.internal/community-directory-v1');

function presenceCacheKey(request) {
  try { return new Request(`${new URL(request.url).origin}/__pantheon-cache/presence-v1`); }
  catch (_) { return null; }
}

// Cache API entries are local to a Cloudflare data centre. Invalidate the current
// colo immediately after a canonical member/allowlist write; untouched colos keep
// the bounded five-minute TTL and then refresh from D1.
export async function invalidatePresenceCache(request) {
  const edgeCache = globalThis.caches?.default;
  const key = presenceCacheKey(request);
  if (!edgeCache || !key || typeof edgeCache.delete !== 'function') return false;
  try { await edgeCache.delete(key); return true; }
  catch (_) { return false; }
}

export async function invalidateCommunityDirectoryCache(request) {
  const edgeCache = globalThis.caches?.default;
  if (!edgeCache || typeof edgeCache.delete !== 'function') return false;
  const keys = [COMMUNITY_DIRECTORY_CACHE_KEY];
  const presenceKey = presenceCacheKey(request);
  if (presenceKey) keys.push(presenceKey);
  try {
    await Promise.all(keys.map(key => edgeCache.delete(key)));
    return true;
  } catch (_) { return false; }
}

export async function loadCommunityDirectory(env) {
  // Presence, Forum, Messages and Profiles all need the same shared roster. Cache
  // only the small fields those endpoints consume; never put private cells, notes,
  // forum content, or message history in this shared cache. Cache API entries are
  // local to a Cloudflare data centre and expire quickly so admin roster edits become
  // visible without waiting for a full session or page reload.
  const edgeCache = globalThis.caches?.default;
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(COMMUNITY_DIRECTORY_CACHE_KEY);
      if (cached) {
        const payload = await cached.json();
        if (payload && Array.isArray(payload.members) && payload.record && typeof payload.record === 'object') return payload;
      }
    } catch (_) { /* A cache failure falls through to the authoritative D1 row. */ }
  }

  const row = await env.PANTHEON_DB.prepare('SELECT record_json FROM data_records WHERE id = ? LIMIT 1').bind('pantheon-main').first();
  if (!row?.record_json) return { record: null, members: [] };
  let decoded;
  try { decoded = decodePantheonCompactRecord(JSON.parse(row.record_json)); }
  catch (_) { throw new Error('The shared Pantheon member directory could not be read.'); }
  const settings = obj(decoded?.settings);
  const members = arr(settings.memberDirectory);
  // Member profile calculation only needs weekly category/task definitions and
  // loot weights. Return a compact projection rather than caching the full Tracker.
  const record = { settings: {
    memberDirectory: members,
    categories: arr(settings.categories),
    extraDungeonTasks: arr(settings.extraDungeonTasks),
    lootWeights: obj(settings.lootWeights)
  } };
  const payload = { record, members };
  if (edgeCache) {
    try {
      await edgeCache.put(COMMUNITY_DIRECTORY_CACHE_KEY, new Response(JSON.stringify(payload), {
        headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
      }));
    } catch (_) { /* Directory remains correct if this data-centre cache is unavailable. */ }
  }
  return payload;
}

export function findConfirmedMemberByDiscordId(members, discordId) {
  const id = String(discordId || '').trim();
  if (!id) return null;
  const matches = arr(members).filter(member => String(member?.profileConfirmedDiscordId || '').trim() === id);
  return matches.length === 1 ? matches[0] : null;
}

export function findUniqueMemberById(members, memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const matches = arr(members).filter(member => String(member?.id || '').trim() === id);
  return matches.length === 1 ? matches[0] : null;
}

export function publicMemberProfile(member, registeredName = '') {
  if (!member) return null;
  const rawProfiles = arr(member.characterProfiles);
  const rawNames = arr(member.characters).map(value => String(typeof value === 'object' ? (value?.name || value?.ign || '') : value || '').trim()).filter(Boolean);
  const seen = new Set();
  const characters = [...rawProfiles.map(profile => ({
    name: String(profile?.name || profile?.ign || '').trim(),
    job: String(profile?.job || '').trim(),
    isMain: profile?.isMain === true
  })), ...rawNames.map(name => ({ name, job: '', isMain: false }))]
    .filter(item => item.name && !seen.has(item.name.toLocaleLowerCase()) && seen.add(item.name.toLocaleLowerCase()))
    .slice(0, 100);
  const mainCharacter = characters.find(item => item.isMain) || null;
  const otherCharacters = characters.filter(item => !mainCharacter || item.name !== mainCharacter.name);
  return {
    memberId: String(member.id || ''),
    pantheonName: String(member.name || 'Pantheon Member').trim().slice(0, 60),
    registeredName: String(registeredName || member.registeredName || member.originalName || member.name || 'Discord member').trim().slice(0, 100),
    mainCharacter,
    otherCharacters,
    characterCount: characters.length
  };
}
