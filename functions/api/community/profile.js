import { jsonResponse, sha256 } from '../../_utils/auth.js';
import { loadCommunityDirectory, findConfirmedMemberByDiscordId, findUniqueMemberById } from '../../_utils/community.js';

let profileSchemaPromise = null;
async function ensureProfileTable(env) {
  if (!profileSchemaPromise) {
    profileSchemaPromise = env.PANTHEON_DB.prepare(`CREATE TABLE IF NOT EXISTS guild_member_profiles (
      discord_id TEXT PRIMARY KEY,
      bio TEXT NOT NULL DEFAULT '',
      banner_data_url TEXT NOT NULL DEFAULT '',
      banner_text_mode TEXT NOT NULL DEFAULT 'light',
      updated_at INTEGER NOT NULL DEFAULT 0
    )`).run().then(async () => {
      // Existing r60+ profile tables are upgraded in place. Duplicate-column errors
      // are expected when another Cloudflare isolate performs the same first-use setup.
      for (const statement of [
        "ALTER TABLE guild_member_profiles ADD COLUMN banner_data_url TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE guild_member_profiles ADD COLUMN banner_text_mode TEXT NOT NULL DEFAULT 'light'"
      ]) {
        try { await env.PANTHEON_DB.prepare(statement).run(); }
        catch (error) { if (!/duplicate column name/i.test(String(error?.message || error))) throw error; }
      }
      return true;
    }).catch(error => { profileSchemaPromise = null; throw error; });
  }
  return profileSchemaPromise;
}

async function getLinked(env, session) {
  const discordId = String(session?.discordId || '').trim();
  if (!discordId) return { error:'Authentication required.', status:401 };
  // Cloudflare's /api middleware has already authenticated this session through
  // sessions JOIN allowed_users with a.enabled = 1. Do not repeat that D1 read here.
  const directory = await loadCommunityDirectory(env);
  const members = directory.members;
  const member = findConfirmedMemberByDiscordId(members, discordId);
  if (!member) return { error:'Your Discord account is not linked to one unique Pantheon member profile.', status:409 };
  return { discordId, members, record:directory.record, member };
}

function memberProfileCacheKey(origin, discordId) {
  return sha256(discordId).then(hash => new Request(`${origin}/__pantheon-cache/member-profile/${hash}`));
}

async function loadPublicProfileFields({ request, env, discordId, waitUntil }) {
  const edgeCache = globalThis.caches?.default;
  const cacheKey = edgeCache ? await memberProfileCacheKey(new URL(request.url).origin, discordId) : null;
  if (edgeCache && cacheKey) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const payload = await cached.json();
        if (payload && typeof payload === 'object') return { payload, cacheHit:true };
      }
    } catch (_) { /* Fall through to the authoritative profile row. */ }
  }

  // This is intentionally the only profile-specific D1 read on the GET path.
  // Weekly activity is calculated from the already-hydrated Tracker snapshot in
  // the browser; scanning character_task_cells here duplicated the Tracker read.
  const row = await env.PANTHEON_DB.prepare(
    'SELECT bio, banner_data_url, banner_text_mode, updated_at FROM guild_member_profiles WHERE discord_id = ? LIMIT 1'
  ).bind(discordId).first();
  const payload = {
    bio:String(row?.bio || ''),
    bannerDataUrl:String(row?.banner_data_url || ''),
    bannerTextMode:String(row?.banner_text_mode || 'light') === 'dark' ? 'dark' : 'light',
    bioUpdatedAt:Number(row?.updated_at) || 0
  };
  if (edgeCache && cacheKey) {
    try {
      const write = edgeCache.put(cacheKey, new Response(JSON.stringify(payload), {
        headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=60' }
      }));
      if (typeof waitUntil === 'function') waitUntil(write); else await write;
    } catch (_) { /* Profile data remains available even when edge caching is unavailable. */ }
  }
  return { payload, cacheHit:false };
}

export async function onRequestGet(context) {
  const { request, env, data, waitUntil } = context;
  try {
    const linked = await getLinked(env, data?.session);
    if (linked.error) return jsonResponse({ error:linked.error }, linked.status);
    const memberId = String(new URL(request.url).searchParams.get('memberId') || '').trim();
    const target = memberId ? findUniqueMemberById(linked.members, memberId) : linked.member;
    if (!target) return jsonResponse({ error:'Member profile not found.' }, 404);
    const targetDiscordId = String(target.profileConfirmedDiscordId || '').trim();
    if (!targetDiscordId || linked.members.filter(item => String(item.profileConfirmedDiscordId || '').trim() === targetDiscordId).length !== 1) {
      return jsonResponse({ error:'This member has not linked one unique Discord account.' }, 409);
    }
    const { payload, cacheHit } = await loadPublicProfileFields({ request, env, discordId:targetDiscordId, waitUntil });
    return jsonResponse({
      ok:true,
      memberId:String(target.id || ''),
      ...payload,
      // Progress is intentionally omitted from this endpoint. The authenticated
      // Tracker already contains the shared read-only cell snapshot; the browser
      // calculates activity locally rather than scanning D1 for every profile open.
      activitySnapshot:null,
      nextFocus:null,
      isOwn:String(targetDiscordId) === linked.discordId
    }, 200, { 'X-Pantheon-D1-Cache':cacheHit ? 'HIT' : 'MISS' });
  } catch (error) {
    return jsonResponse({ error:`Could not load member details: ${String(error?.message || error).slice(0,180)}` }, 503);
  }
}

export async function onRequestPut({ request, env, data }) {
  try {
    const linked = await getLinked(env, data?.session);
    if (linked.error) return jsonResponse({ error:linked.error }, linked.status);
    await ensureProfileTable(env);
    let body;
    try { body = await request.json(); } catch (_) { return jsonResponse({ error:'Expected a JSON profile body.' }, 400); }
    const bio = String(body?.bio || '').normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    if ([...bio].length > 240) return jsonResponse({ error:'Your bio must be 240 characters or fewer.' }, 400);
    const bannerDataUrl = String(body?.bannerDataUrl || '').trim();
    if (bannerDataUrl.length > 190000) return jsonResponse({ error:'The compressed profile banner is too large. Choose a simpler image.' }, 413);
    if (bannerDataUrl && !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(bannerDataUrl)) {
      return jsonResponse({ error:'Profile banners must be compressed WebP images.' }, 400);
    }
    const bannerTextMode = body?.bannerTextMode === 'dark' ? 'dark' : 'light';
    const now = Date.now();
    await env.PANTHEON_DB.prepare(`
      INSERT INTO guild_member_profiles (discord_id, bio, banner_data_url, banner_text_mode, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(discord_id) DO UPDATE SET
        bio = excluded.bio,
        banner_data_url = excluded.banner_data_url,
        banner_text_mode = excluded.banner_text_mode,
        updated_at = excluded.updated_at
    `).bind(linked.discordId, bio, bannerDataUrl, bannerTextMode, now).run();
    // Refresh this edge's public-profile cache immediately after a successful save.
    const edgeCache = globalThis.caches?.default;
    if (edgeCache) {
      try {
        const key = await memberProfileCacheKey(new URL(request.url).origin, linked.discordId);
        await edgeCache.put(key, new Response(JSON.stringify({ bio, bannerDataUrl, bannerTextMode, bioUpdatedAt:now }), {
          headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=60' }
        }));
      } catch (_) { /* The authoritative D1 write already succeeded. */ }
    }
    return jsonResponse({ ok:true, bio, bannerDataUrl, bannerTextMode, updatedAt:now });
  } catch (error) {
    return jsonResponse({ error:`Could not save your bio: ${String(error?.message || error).slice(0,180)}` }, 503);
  }
}
