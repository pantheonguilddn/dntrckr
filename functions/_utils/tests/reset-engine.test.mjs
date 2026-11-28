import assert from 'node:assert/strict';
import {
  DAY_MS, WEEK_MS, getGuildResetBoundaries,
  buildResetTaskCatalog, buildCharacterResetPatches,
  buildWeeklyCharacterArchive
} from '../reset-engine.js';

const ts = value => Date.parse(value);
const sat = ts('2026-11-21T01:00:00.000Z');

// Saturday boundary is exact and independent of machine timezone.
assert.deepEqual(getGuildResetBoundaries(sat - 1), {
  dailyBoundary: ts('2026-11-20T01:00:00.000Z'), // Prior daily boundary is Friday 01:00 UTC.
  weeklyBoundary: sat - WEEK_MS
});
assert.deepEqual(getGuildResetBoundaries(sat), {
  dailyBoundary: sat,
  weeklyBoundary: sat
});
const friday = getGuildResetBoundaries(ts('2026-11-27T23:59:00.000Z'));
assert.equal(friday.dailyBoundary, ts('2026-11-27T01:00:00.000Z'));
assert.equal(friday.weeklyBoundary, sat);
const sunday = getGuildResetBoundaries(ts('2026-11-22T02:00:00.000Z'));
assert.equal(sunday.dailyBoundary, ts('2026-11-22T01:00:00.000Z'));
assert.equal(sunday.weeklyBoundary, sat);

const settings = {
  categories: [
    { name: 'Daily Tasks', group: 'Dailies', tasks: ['Daily Dungeon', 'Bounty Board 1'] },
    { name: 'Weekly Tasks', group: 'Weeklies', tasks: ['Weekly Raid', 'Weekly Challenge', 'Bounty Claim'] },
    { name: 'Bounty Notes', group: 'Other', tasks: ['Bounty Claim'] }
  ],
  defaultExcludedTasks: ['Weekly Challenge']
};
const catalog = buildResetTaskCatalog(settings);
assert.deepEqual(catalog.dailyTasks.map(x => x.taskName), ['Daily Dungeon']);
assert.deepEqual(catalog.weeklyTasks.map(x => x.taskName), ['Weekly Raid', 'Weekly Challenge', 'Bounty Claim']);
assert.equal(catalog.bountyTasks.has('bounty claim'), true);

const cells = [
  { task_key: 'daily dungeon', state: 'done', note: '', updated_at: sat - DAY_MS },
  { task_key: 'weekly raid', state: 'done', note: '', updated_at: sat - DAY_MS },
  { task_key: 'weekly challenge', state: 'open', note: '', updated_at: sat - DAY_MS },
  { task_key: 'bounty claim', state: 'done', note: 'need 3 claims', updated_at: sat - DAY_MS },
  { task_key: 'new weekly task', state: 'done', note: '', updated_at: sat + 1000 }
];
const patches = buildCharacterResetPatches({
  cells,
  dailyBoundary: sat,
  weeklyBoundary: sat,
  dailyTasks: catalog.dailyTasks,
  weeklyTasks: catalog.weeklyTasks,
  bountyTasks: catalog.bountyTasks,
  settings
});
const patchByKey = new Map(patches.map(p => [p.taskKey, p]));
assert.equal(patchByKey.get('daily dungeon')?.state, 'open');
assert.equal(patchByKey.get('weekly raid')?.state, 'open');
assert.equal(patchByKey.get('weekly challenge')?.state, 'excluded');
assert.equal(patchByKey.get('bounty claim')?.state, 'open');
assert.equal(patchByKey.get('bounty claim')?.note, '');
assert.equal(patchByKey.has('new weekly task'), false, 'post-boundary work must not be reset');
assert.equal(patchByKey.has('weekly challenge'), true, 'default-excluded cells are reset only when a persisted row exists');
const missingDefaultExcluded = buildCharacterResetPatches({
  cells:[], dailyBoundary:sat, weeklyBoundary:sat, dailyTasks:[],
  weeklyTasks:[{taskName:'Weekly Challenge',taskKey:'weekly challenge'}],
  bountyTasks:new Set(), settings
});
assert.equal(missingDefaultExcluded.length, 0, 'never create reset rows for cells that are already at their default state');

const archive = buildWeeklyCharacterArchive({
  characterName: 'Mysteln', weekKey: String(sat), cells,
  weeklyTasks: catalog.weeklyTasks,
  bountyTasks: catalog.bountyTasks,
  settings,
  captureAllowed: true,
  hasPostBoundaryCell: false
});
assert.equal(archive.characterName, 'Mysteln');
assert.equal(archive.completionRate, 100, 'bounty tasks are excluded from completion denominator');
assert.equal(archive.stateCodes, 'dxd');
assert.equal(archive.taskOrder.length, 3);
assert.equal(buildWeeklyCharacterArchive({
  characterName: 'Mysteln', weekKey: String(sat), cells,
  weeklyTasks: catalog.weeklyTasks, bountyTasks: catalog.bountyTasks,
  settings, captureAllowed: true, hasPostBoundaryCell: true
}), null, 'ambiguous partial new-week state must not produce a previous-week archive');
assert.equal(buildWeeklyCharacterArchive({
  characterName: 'Mysteln', weekKey: String(sat), cells,
  weeklyTasks: catalog.weeklyTasks, bountyTasks: catalog.bountyTasks,
  settings, captureAllowed: false
}), null, 'first installation must not fabricate a historical archive');

console.log('reset-engine tests passed');
