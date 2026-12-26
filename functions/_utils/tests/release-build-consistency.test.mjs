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
const deploymentBuild = index.match(/PANTHEON_DEPLOYMENT_BUILD = '(\d+\.\d+\.\d+-r\d+)'/)?.[1];
const deploymentId = index.match(/PANTHEON_DEPLOYMENT_ID = '([^']+)'/)?.[1];

assert.ok(title, 'document title contains a parseable release version');
assert.ok(appVersion, 'application release marker exists');
assert.equal(title, manifest.version, 'document title matches manifest display version');
assert.equal(appVersion, manifest.version, 'application marker matches manifest display version');
assert.notEqual(manifest.build, manifest.version.replace(/^v/, ''), 'internal deployment build is independent of visible release version');
assert.equal(deploymentBuild, manifest.build, 'HTML internal build matches manifest build');
assert.equal(deploymentId, manifest.deploymentId, 'HTML deployment ID matches manifest deployment ID');
assert.match(index, /const CURRENT_BUILD = typeof PANTHEON_DEPLOYMENT_BUILD === 'string' \? PANTHEON_DEPLOYMENT_BUILD : '';/, 'auto-refresh uses the internal deployment build, not the visible release label');
assert.match(index, /const CURRENT_DEPLOYMENT_ID = typeof PANTHEON_DEPLOYMENT_ID === 'string' \? PANTHEON_DEPLOYMENT_ID : '';/, 'auto-refresh verifies the unique deployment identity');
assert.match(index, /const remoteDeploymentId=String\(data\.deploymentId\|\|''\)\.trim\(\);/, 'manifest deployment identity is read by the update checker');
assert.match(index, /remoteDeploymentId && remoteDeploymentId === CURRENT_DEPLOYMENT_ID/, 'matching deployment does not trigger a reload loop');

const parse = value => {
  const match = String(value).match(/^(\d+)\.(\d+)\.(\d+)-r(\d+)$/);
  return match ? match.slice(1).map(Number) : null;
};
const oldClient = parse('1.7.0-r01');
const newManifest = parse(manifest.build);
assert.ok(oldClient && newManifest && newManifest[3] > oldClient[3], 'the already-deployed R01 auto-updater recognizes this package as newer');
assert.equal(manifest.build, '1.7.0-r07', 'this package increments the internal deployment build');
assert.match(index, /requestedReloadBuild/, 'reload loop guard is present');
assert.match(index, /Automatic reload paused to prevent a refresh loop/, 'stale-edge loop guard notice is present');

console.log(`${manifest.version} display label / ${manifest.build} deployment build / ${manifest.deploymentId} deployment ID consistency and backward-compatible auto-refresh tests passed`);
