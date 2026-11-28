import assert from 'node:assert/strict';
import { getSession, makeSessionCookie, SESSION_TTL_SECONDS } from '../auth.js';
import { onRequest } from '../../api/_middleware.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
assert.equal(SESSION_TTL_SECONDS, 30 * 24 * 60 * 60, 'new Discord sessions last 30 days');
assert.match(makeSessionCookie('abc'), /Max-Age=2592000/, 'browser cookie receives matching 30-day lifetime');

function createDb(expiresAt) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              calls.push({ sql, args, type:'first' });
              if (/SELECT s\.discord_id/.test(sql)) return { discord_id:'12345678901234567', username:'Test Member', avatar:'', expires_at:expiresAt, role:'member', label:'Test' };
              return null;
            },
            async run() { calls.push({ sql, args, type:'run' }); return { success:true, meta:{ changes:1 } }; }
          };
        }
      };
    }
  };
}

const now = Date.now();
const db = createDb(now + 5 * DAY);
const request = new Request('https://dntrckr.pages.dev/api/session', { headers:{ Cookie:'__Host-pantheon_session=sample-token' } });
const session = await getSession(request, { PANTHEON_DB:db, BOOTSTRAP_ADMIN_DISCORD_ID:'00000000000000000' });
assert.equal(session?.discordId, '12345678901234567');
assert.match(session?.renewalCookie || '', /Max-Age=2592000/, 'a valid legacy 7-day session receives a rolling 30-day cookie');
const update = db.calls.find(call => call.type === 'run' && /UPDATE sessions SET expires_at/.test(call.sql));
assert.ok(update, 'expiry is persisted in D1');
assert.ok(update.args[0] > now + 29 * DAY && update.args[0] < now + 31 * DAY, 'D1 expiry is extended by approximately 30 days');

const freshDb = createDb(now + 25 * DAY);
const freshSession = await getSession(request, { PANTHEON_DB:freshDb });
assert.equal(freshSession?.renewalCookie, '', 'sessions with more than 14 days remaining are not needlessly renewed');
assert.equal(freshDb.calls.some(call => /UPDATE sessions SET expires_at/.test(call.sql)), false);
console.log('Discord session renewal tests passed');

const middlewareDb = createDb(Date.now() + 5 * DAY);
const middlewareResponse = await onRequest({
  request:new Request('https://dntrckr.pages.dev/api/presence', { headers:{ Cookie:'__Host-pantheon_session=sample-token' } }),
  env:{ PANTHEON_DB:middlewareDb, BOOTSTRAP_ADMIN_DISCORD_ID:'00000000000000000' },
  data:{},
  next:async()=>new Response('ok', { status:200 })
});
assert.match(middlewareResponse.headers.get('set-cookie') || '', /Max-Age=2592000/, 'API middleware propagates the sliding cookie renewal');
const callbackSource = readFileSync(fileURLToPath(new URL('../../auth/discord/callback.js', import.meta.url)), 'utf8');
assert.match(callbackSource, /SESSION_TTL_SECONDS \* 1000/, 'new OAuth sessions use the same 30-day database lifetime');
console.log('Discord session middleware/callback checks passed');
