import { jsonResponse, sha256 } from '../_utils/auth.js';
import { loadCommunityDirectory, findConfirmedMemberByDiscordId, publicMemberProfile } from '../_utils/community.js';

// The client heartbeats every five minutes. Eleven minutes tolerates one delayed
// background-tab heartbeat plus network jitter without writing presence rows constantly.
const ONLINE_WINDOW_MS = 11 * 60_000;
const MIN_HEARTBEAT_WRITE_INTERVAL_MS = 270_000;
async function listAuthorizedUsers(env, now = Date.now()) {
  const cutoff = now - ONLINE_WINDOW_MS;
  // The latest heartbeat carries the Discord avatar. Using it avoids one correlated
  // sessions-table lookup per allowed member on every directory refresh. Offline cards
  // retain the last known avatar; it updates the next time that member is active.
  const result = await env.PANTHEON_DB.prepare(`
    SELECT a.discord_id AS id,
           COALESCE(NULLIF(a.label, ''), NULLIF(p.username, ''), 'Discord member') AS label,
           COALESCE(NULLIF(p.username, ''), NULLIF(a.label, ''), '') AS username,
           COALESCE(p.username, a.label, 'Discord member') AS discordName,
           COALESCE(p.avatar, '') AS avatar,
           a.role AS role,
           COALESCE(p.last_seen_at, 0) AS lastSeenAt,
           CASE WHEN p.last_seen_at >= ? THEN 1 ELSE 0 END AS online
    FROM allowed_users a
    LEFT JOIN user_presence p ON p.discord_id = a.discord_id
    WHERE a.enabled = 1
    ORDER BY online DESC, label COLLATE NOCASE ASC
    LIMIT 100
  `).bind(cutoff).all();

  let members = [];
  try { members = (await loadCommunityDirectory(env)).members; } catch (_) {}
  return (result.results || []).map(row => {
    const discordId = String(row.id || '');
    const member = findConfirmedMemberByDiscordId(members, discordId);
    const profile = publicMemberProfile(member, String(row.label || row.discordName || row.username || 'Discord member'));
    const label = String(profile?.pantheonName || row.label || row.discordName || row.username || 'Discord member');
    return {
      id: discordId,
      label,
      username: String(row.username || row.discordName || ''),
      discordName: String(row.discordName || row.label || row.username || 'Discord member'),
      avatar: String(row.avatar || ''),
      role: row.role === 'admin' ? 'admin' : 'member',
      lastSeenAt: Number(row.lastSeenAt) || 0,
      online: Number(row.online) === 1,
      ...(profile || {}),
      canMessage: !!(member && String(member.profileConfirmedDiscordId || '') === discordId)
    };
  });
}

export async function onRequestGet(context) {
  const { env, data, request } = context;
  if (!data?.session) return jsonResponse({ error: 'Authentication required.' }, 401);
  // Every authenticated member sees the same guild presence/profile list. Cache it
  // briefly at each Cloudflare edge after middleware authentication so a whole guild
  // of open tabs does not rescan allowed_users + sessions + the main directory row.
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(`${new URL(request.url).origin}/__pantheon-cache/presence-v1`);
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) return jsonResponse(await cached.json(), 200, { 'X-Pantheon-D1-Cache':'HIT' });
    } catch (_) { /* Fall through to D1 when the cache is unavailable. */ }
  }
  try {
    const payload = { users: await listAuthorizedUsers(env) };
    if (edgeCache) {
      try {
        const cacheResponse = new Response(JSON.stringify(payload), { headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' } });
        const write = edgeCache.put(cacheKey, cacheResponse);
        if (typeof context.waitUntil === 'function') context.waitUntil(write); else await write;
      } catch (_) { /* The live D1 result is still returned if caching fails. */ }
    }
    return jsonResponse(payload, 200, { 'X-Pantheon-D1-Cache':'MISS' });
  } catch (_) {
    return jsonResponse({ error: 'Could not read member presence.' }, 503);
  }
}

export async function onRequestPost(context) {
  const { env, data, request } = context;
  const session = data?.session;
  if (!session?.discordId) return jsonResponse({ error: 'Authentication required.' }, 401);
  try {
    const now = Date.now();
    // Multiple open tabs for one member share a short per-edge heartbeat lease. This
    // skips duplicate D1 upserts (and their row reads) in the same Cloudflare colo.
    // The lease is shorter than the 11-minute online window, so absence still ages out.
    const edgeCache = globalThis.caches?.default;
    const heartbeatKey = edgeCache
      ? new Request(`${new URL(request.url).origin}/__pantheon-cache/presence-heartbeat/${await sha256(String(session.discordId))}`)
      : null;
    if (edgeCache && heartbeatKey) {
      try { if (await edgeCache.match(heartbeatKey)) return jsonResponse({ ok:true, serverTime:now, deduplicated:true }); }
      catch (_) { /* Cache failure falls back to the guarded D1 upsert. */ }
    }
    await env.PANTHEON_DB.prepare(`
      INSERT INTO user_presence (discord_id, username, last_seen_at, avatar) VALUES (?, ?, ?, ?)
      ON CONFLICT(discord_id) DO UPDATE SET
        username = excluded.username,
        last_seen_at = excluded.last_seen_at,
        avatar = excluded.avatar
      WHERE user_presence.last_seen_at <= excluded.last_seen_at - ?
    `).bind(
      String(session.discordId),
      String(session.username || session.label || '').slice(0,100),
      now,
      String(session.avatar || '').slice(0,200),
      MIN_HEARTBEAT_WRITE_INTERVAL_MS
    ).run();
    if (edgeCache && heartbeatKey) {
      try {
        await edgeCache.put(heartbeatKey, new Response('1', { headers:{ 'Cache-Control':'public, s-maxage=270' } }));
      } catch (_) { /* The D1 heartbeat already succeeded. */ }
    }
    // No roster scan here. Heartbeats only update this member's own presence row.
    return jsonResponse({ ok: true, serverTime: now });
  } catch (_) {
    return jsonResponse({ error: 'Could not update member presence.' }, 503);
  }
}
