const SESSION_COOKIE = '__Host-pantheon_session';
const STATE_COOKIE = '__Host-pantheon_oauth_state';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
const SESSION_RENEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export function makeSessionCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; Secure; SameSite=Lax`;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  });
}

export function redirectResponse(url, cookies = []) {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

export function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

export async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function randomToken() {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
}

export const sessionCookie = SESSION_COOKIE;
export const stateCookie = STATE_COOKIE;

export async function getSession(request, env, waitUntil) {
  if (!env?.PANTHEON_DB) return null;
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Date.now();
  // Every protected API request passes through middleware. A tiny per-edge cache
  // prevents repeated indexed session/allowlist reads during frequent Tracker calls.
  // Revocation/role changes propagate within at most 15 seconds; saves still reach
  // D1 and the cache is never used for writes or session creation/deletion.
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(`${new URL(request.url).origin}/__pantheon-cache/session/${tokenHash}`);
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const session = await cached.json();
        if (session && Number(session.expiresAt) > now) return session;
      }
    } catch (_) { /* An unavailable edge cache falls through to authoritative D1. */ }
  }
  const row = await env.PANTHEON_DB.prepare(`
    SELECT s.discord_id, s.username, s.avatar, s.expires_at, a.role, a.label
    FROM sessions s
    JOIN allowed_users a ON a.discord_id = s.discord_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND a.enabled = 1
    LIMIT 1
  `).bind(tokenHash, now).first();
  if (!row) return null;
  const discordId = String(row.discord_id);
  const isBootstrapAdmin = discordId === String(env.BOOTSTRAP_ADMIN_DISCORD_ID || '').trim();
  let expiresAt = Number(row.expires_at) || 0;
  let renewalCookie = '';
  // Rolling 30-day sessions prevent weekly participants from having to repeat Discord
  // OAuth each week. Renew only during the last 14 days. A failed renewal never denies
  // a session that is still valid in D1.
  if (expiresAt - now <= SESSION_RENEW_WINDOW_MS) {
    const renewedExpiry = now + SESSION_TTL_MS;
    try {
      await env.PANTHEON_DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ?')
        .bind(renewedExpiry, tokenHash, now).run();
      expiresAt = renewedExpiry;
      renewalCookie = makeSessionCookie(token, SESSION_TTL_SECONDS);
    } catch (_) { /* Retry renewal on the next request while the existing session remains valid. */ }
  }
  const session = {
    discordId,
    username: String(row.username || row.label || 'Discord member'),
    label: String(row.label || ''),
    avatar: String(row.avatar || ''),
    role: row.role === 'admin' ? 'admin' : 'member',
    // The bootstrap administrator is one authenticated Discord identity with two modes.
    // Personal View is Cho by default; the separate UI toggle activates Admin View.
    isBootstrapAdmin,
    personalOwnerName: isBootstrapAdmin ? String(env.BOOTSTRAP_ADMIN_PERSONAL_OWNER_NAME || 'Cho').trim().slice(0, 60) : '',
    expiresAt,
    renewalCookie
  };
  if (edgeCache) {
    try {
      const cacheResponse = new Response(JSON.stringify(session), { headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=15' } });
      const write = edgeCache.put(cacheKey, cacheResponse);
      if (typeof waitUntil === 'function') waitUntil(write); else await write;
    } catch (_) { /* Session authorization remains valid if edge caching is unavailable. */ }
  }
  return session;
}

export async function requireAdmin(context) {
  const session = context.data?.session || await getSession(context.request, context.env);
  if (!session) return jsonResponse({ error: 'Authentication required.' }, 401);
  if (session.role !== 'admin') return jsonResponse({ error: 'Administrator access required.' }, 403);
  context.data.session = session;
  return null;
}

export async function resolveRecordId(env, requestedId) {
  const id = String(requestedId || '').trim();
  if (!id || id.length > 200) return '';
  const alias = await env.PANTHEON_DB.prepare('SELECT target_id FROM record_aliases WHERE alias_id = ? LIMIT 1').bind(id).first();
  return String(alias?.target_id || id);
}

export async function storeRecord(env, id, record, name = '') {
  const now = Date.now();
  const recordJson = JSON.stringify(record);
  if (recordJson.length > 2_000_000) throw new Error('Record is too large for the Pantheon storage API.');
  await env.PANTHEON_DB.prepare(`
    INSERT INTO data_records (id, name, record_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, record_json = excluded.record_json, updated_at = excluded.updated_at
  `).bind(id, String(name || ''), recordJson, now, now).run();
}

export async function getRecord(env, requestedId) {
  const id = await resolveRecordId(env, requestedId);
  if (!id) return null;
  return env.PANTHEON_DB.prepare('SELECT id, name, record_json, created_at, updated_at FROM data_records WHERE id = ? LIMIT 1').bind(id).first();
}
