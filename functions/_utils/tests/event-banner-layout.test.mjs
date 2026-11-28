import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, '../../../index.html'), 'utf8');
const style = html.match(/<style id="pantheon-r69-grouped-events-banner">([\s\S]*?)<\/style>/)?.[1] || '';

test('global Events banner is present outside page panels', () => {
  assert.match(html, /id="overview-event-notice"/);
  assert.match(html, /pantheon-r69-grouped-events-banner/);
  assert.match(html, /pantheon-r69-event-banner-layout-measure/);
  assert.match(html, /pantheon-r69-event-banner-sidebar-offset/);
  assert.ok(html.indexOf('id="overview-event-notice"') < html.indexOf('<main id="overview-page"'));
});

test('banner occupies only a thin overlay strip and does not move the workspace', () => {
  assert.match(style, /position:\s*fixed\s*!important/);
  assert.match(style, /top:\s*var\(--pantheon-toolbar-height,\s*72px\)\s*!important/);
  assert.match(style, /height:\s*24px\s*!important/);
  assert.match(style, /min-height:\s*24px\s*!important/);
  assert.match(style, /max-height:\s*24px\s*!important/);
  assert.match(style, /pointer-events:\s*none\s*!important/);
  assert.match(style, /left:\s*var\(--pantheon-event-left,\s*334px\)\s*!important/);
  assert.match(style, /width:\s*auto\s*!important/);
  assert.doesNotMatch(style, /body(?:\s*,|\s*\{)[\s\S]*?padding-top/);
  assert.doesNotMatch(style, /margin-top:\s*24px|padding-top:\s*96px|50px/);
  assert.match(style, /height:\s*22px\s*!important/);
});

test('toolbar and sidebar offsets respond to actual layout changes', () => {
  const toolbarBlock = html.match(/<script id="pantheon-r69-event-banner-layout-measure">([\s\S]*?)<\/script>/)?.[1] || '';
  assert.match(toolbarBlock, /new ResizeObserver/);
  assert.match(toolbarBlock, /getBoundingClientRect\(\)\.height/);
  assert.match(toolbarBlock, /addEventListener\('resize'/);
  assert.match(toolbarBlock, /addEventListener\('orientationchange'/);

  const sidebarBlock = html.match(/<script id="pantheon-r69-event-banner-sidebar-offset">([\s\S]*?)<\/script>/)?.[1] || '';
  assert.match(sidebarBlock, /getBoundingClientRect\(\)/);
  assert.match(sidebarBlock, /workspaceRect\.left/);
  assert.match(sidebarBlock, /pantheon-r20-workspace/);
  assert.match(sidebarBlock, /new ResizeObserver/);
  assert.match(sidebarBlock, /observer\.observe\(workspace\)/);
  assert.match(sidebarBlock, /new MutationObserver/);
  assert.match(sidebarBlock, /matchMedia\('\(min-width: 1200px\)'\)/);
});

test('all eligible event messages remain together and do not rotate', () => {
  assert.match(html, /const groupText = list => list\.map\(item => item\.message\)\.join\('  ·  '\)/);
  assert.match(html, /\.filter\(Boolean\)\.join\(' \| '\)/);
  assert.equal((html.match(/id="overview-event-notice-live-label"/g) || []).length, 1, 'LIVE EVENT label appears only once');
  assert.equal((html.match(/id="overview-event-notice-upcoming-label"/g) || []).length, 1, 'UP NEXT label appears only once');
  assert.match(html, /window\.setInterval\(updateOverviewEventNotice, 30000\)/);
  assert.doesNotMatch(html, /overviewEventRotationTimer|overviewEventRotationIndex/);
  assert.doesNotMatch(html, /window\.start - now\) > 7 \* 24 \* 60 \* 60 \* 1000/, 'future events are not hidden by a seven-day cutoff');
  assert.match(html, /liveMessage\.title = liveText/);
  assert.match(html, /upcomingMessage\.title = upcomingText/);
  assert.doesNotMatch(html, /setInterval\([^\n]*updateOverviewEventNotice\([^\n]*true/);
});
