import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(root, 'version.json'), 'utf8'));

assert.match(index, /<title>Pantheon Tools v1\.6\.9-r66<\/title>/, 'document title matches r66');
assert.match(index, /PANTHEON_TOOLS_VERSION = 'v1\.6\.9-r66'/, 'release modal marker matches r66');
assert.match(index, /CURRENT_BUILD = '1\.6\.9-r66'/, 'auto-refresh marker matches r66');
assert.equal(manifest.build, '1.6.9-r66', 'manifest build matches r66');
assert.equal(manifest.version, 'v1.6.9-r66', 'manifest display version matches r66');
assert.match(index, /requestedReloadBuild/, 'reload loop guard is present');
assert.match(index, /Automatic reload paused to prevent a refresh loop/, 'stale-edge loop guard notice is present');

console.log('r66 release marker consistency and refresh-loop guard tests passed');
