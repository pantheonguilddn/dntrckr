import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const helper = readFileSync(resolve(root, 'pantheon-intelligence.js'), 'utf8');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');

assert.doesNotMatch(helper, /\bfetch\s*\(|XMLHttpRequest|WebSocket|indexedDB|caches\.default|PANTHEON_DB|prepare\s*\(/,
  'the intelligence helper is a pure in-memory calculator and cannot add network/D1 reads');
assert.match(index, /function getPantheonInsightTaskWeight\(taskName\)/,
  'the app supplies task metadata to the helper');
assert.match(index, /currentWeek:\{[\s\S]*?states:insightCurrentStates[\s\S]*?completedAt:insightCurrentDoneAt/,
  'live-week analysis is derived from the already hydrated Tracker snapshot');
assert.match(index, /script src="\.\/pantheon-intelligence\.js"/,
  'the local helper is loaded as a static asset');
assert.match(index, /selectDiverseInsights\(insightSlides, 6\)/,
  'the carousel uses the helper’s local insight selection');
assert.match(index, /recentWeightPer24h|recentWindowHours/,
  'momentum compares normalized observed windows rather than raw unequal-duration totals');
assert.match(index, /overviewInsightsRefreshTimer = window\.setInterval\(\(\) => refreshLiveOverviewInsights\(false\), 5 \* 60 \* 1000\)/,
  'live insights refresh on a five-minute local timer while Overview is visible');
assert.match(index, /getState\(\)[\s\S]*?paused[\s\S]*?name/,
  'the insights carousel exposes its current slide and pause state for safe rerenders');
assert.match(index, /initOverviewInsightsCarousel\(cont\.querySelector\('\.pt-overview-carousel'\), previousCarouselState\)/,
  'local insight refresh preserves carousel state instead of jumping back to the first slide');


assert.match(index, /weightedDone\+\+|weightedDone\s*\+=\s*weight/, 'the previous-week summary aggregates weighted task completion when archive states are available');
assert.match(index, /trendWeeks\s*=\s*\(weightedHistory\?\.weeks\s*\|\|\s*\[\]\)/, 'the weekly trend narrative uses the weighted multi-week series');
assert.match(index, /lateWeekComparisons/, 'the live-week helper exposes late-week personal-baseline comparisons');
assert.doesNotMatch(index, /otherClearCount|enoughEvidence\s*=.*nonNaObservations/, 'unfinished cells are not interpreted as attempted failures');

console.log('Activity Insights read-budget regression tests passed');
