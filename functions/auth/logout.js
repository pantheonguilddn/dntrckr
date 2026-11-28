import { getCookie, jsonResponse, sha256, sessionCookie } from '../_utils/auth.js';

export async function onRequestPost({ request, env }) {
  const token = getCookie(request, sessionCookie);
  if (token && env.PANTHEON_DB) {
    const hash = await sha256(token);
    await env.PANTHEON_DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    // Remove this browser's short-lived edge session cache immediately on logout.
    try {
      const edgeCache = globalThis.caches?.default;
      if (edgeCache) await edgeCache.delete(new Request(`${new URL(request.url).origin}/__pantheon-cache/session/${hash}`));
    } catch (_) { /* The browser cookie is still cleared even if edge-cache invalidation is unavailable. */ }
  }
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': `${sessionCookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
}
