import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, '../../../index.html'), 'utf8');

const style = html.match(/<style id="pantheon-r67-compact-global-event-banner">([\s\S]*?)<\/style>/)?.[1] || '';

test('global Events banner is present outside page panels', () => {
  assert.match(html, /id="overview-event-notice"/);
  assert.match(html, /pantheon-r67-compact-global-event-banner/);
  assert.match(html, /pantheon-r67-event-banner-toolbar-measure/);
  assert.ok(html.indexOf('id="overview-event-notice"') < html.indexOf('<main id="overview-page"'));
});

test('banner occupies only a thin overlay strip and does not move the workspace', () => {
  assert.match(style, /position:\s*fixed\s*!important/);
  assert.match(style, /top:\s*var\(--pantheon-toolbar-height,\s*72px\)\s*!important/);
  assert.match(style, /height:\s*24px\s*!important/);
  assert.match(style, /min-height:\s*24px\s*!important/);
  assert.match(style, /max-height:\s*24px\s*!important/);
  assert.match(style, /width:\s*100%\s*!important/);
  assert.match(style, /pointer-events:\s*none\s*!important/);
  assert.doesNotMatch(style, /body(?:\s*,|\s*\{)[\s\S]*?padding-top/);
  assert.doesNotMatch(style, /margin-top:\s*24px|padding-top:\s*96px|50px/);
  assert.match(style, /height:\s*22px\s*!important/);
});

test('toolbar measurement responds to actual layout changes', () => {
  const block = html.match(/<script id="pantheon-r67-event-banner-toolbar-measure">([\s\S]*?)<\/script>/)?.[1] || '';
  assert.match(block, /new ResizeObserver/);
  assert.match(block, /getBoundingClientRect\(\)\.height/);
  assert.match(block, /addEventListener\('resize'/);
  assert.match(block, /addEventListener\('orientationchange'/);
});
