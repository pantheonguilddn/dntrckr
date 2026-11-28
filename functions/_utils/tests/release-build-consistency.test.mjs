import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(root, 'version.json'), 'utf8'));

const title = index.match(/<title>Pantheon Tools (v\d+\.\d+\.\d+-r\d+)<\/title>/)?.[1];
const appVersion = index.match(/PANTHEON_TOOLS_VERSION = '(v\d+\.\d+\.\d+-r\d+)'/)?.[1];

assert.ok(title, 'document title contains a parseable release version');
assert.ok(appVersion, 'application release marker exists');
assert.equal(title, manifest.version, 'document title matches manifest display version');
assert.equal(appVersion, manifest.version, 'application marker matches manifest display version');
assert.equal(manifest.build, manifest.version.replace(/^v/, ''), 'manifest build and display version agree');
assert.match(index, /const CURRENT_BUILD = typeof PANTHEON_TOOLS_VERSION === 'string' \? PANTHEON_TOOLS_VERSION\.replace\(\/\^v\/, ''\) : '';/, 'auto-refresh version derives from the app marker instead of a duplicated literal');
assert.doesNotMatch(index, /const CURRENT_BUILD = ['"]/,'auto-refresh marker must not duplicate a hard-coded release string');
assert.match(index, /requestedReloadBuild/, 'reload loop guard is present');
assert.match(index, /Automatic reload paused to prevent a refresh loop/, 'stale-edge loop guard notice is present');

console.log(`${manifest.version} release marker consistency and single-source refresh tests passed`);
