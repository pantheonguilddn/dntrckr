import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const routes = [
  ['../../api/cloud/b/[id].js', 'invalidateCommunityDirectoryCache(context.request)', 'canonical member-directory writes'],
  ['../../api/admin/characters.js', 'invalidateCommunityDirectoryCache(context.request)', 'admin character profile writes'],
  ['../../api/admin/character-storage/owners.js', 'invalidateCommunityDirectoryCache(request)', 'owner-link and registered-character writes'],
  ['../../api/profile/name.js', 'invalidateCommunityDirectoryCache(context.request)', 'self-service member profile writes'],
  ['../../api/admin/allowlist.js', 'invalidatePresenceCache(context.request)', 'allowlist add/enable/disable writes']
];
for (const [relative, call, label] of routes) {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8');
  assert.ok(source.includes(call), `${label} must invalidate the relevant edge cache`);
  assert.match(source, /_utils\/community\.js/, `${label} must use the shared invalidation helper`);
}

const community = await readFile(new URL('../community.js', import.meta.url), 'utf8');
assert.match(community, /const keys = \[COMMUNITY_DIRECTORY_CACHE_KEY\]/, 'canonical member cache key is included for deletion');
assert.match(community, /if \(presenceKey\) keys\.push\(presenceKey\)/, 'derived online roster cache key is included for deletion');
assert.match(community, /Promise\.all\(keys\.map\(key => edgeCache\.delete\(key\)\)\)/, 'both caches are deleted after a canonical roster write');
console.log('Community directory and online roster invalidation coverage passed');
