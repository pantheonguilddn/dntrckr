import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, '../../../index.html'), 'utf8');

test('global Events banner is present outside page panels', () => {
  assert.match(html, /id="overview-event-notice"/);
  assert.match(html, /pantheon-r66-global-event-banner-visibility/);
  assert.match(html, /pantheon-r66-event-banner-toolbar-measure/);
  assert.ok(html.indexOf('id="overview-event-notice"') < html.indexOf('<main id="overview-page"'));
});

test('Events banner is pinned below toolbar and cannot be covered by it', () => {
  const block = html.match(/<style id="pantheon-r66-global-event-banner-visibility">([\s\S]*?)<\/style>/)?.[1] || '';
  assert.match(block, /top:\s*calc\(var\(--pantheon-toolbar-height,\s*72px\) \+ 6px\)\s*!important/);
  assert.match(block, /z-index:\s*1190\s*!important/);
  assert.match(block, /padding-top:\s*calc\(var\(--pantheon-toolbar-height,\s*72px\) \+ 50px\)\s*!important/);
});

test('toolbar measurement responds to actual layout changes', () => {
  const block = html.match(/<script id="pantheon-r66-event-banner-toolbar-measure">([\s\S]*?)<\/script>/)?.[1] || '';
  assert.match(block, /new ResizeObserver/);
  assert.match(block, /getBoundingClientRect\(\)\.height/);
  assert.match(block, /addEventListener\('resize'/);
  assert.match(block, /addEventListener\('orientationchange'/);
});
