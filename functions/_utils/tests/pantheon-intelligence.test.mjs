import assert from 'node:assert/strict';
import '../../../pantheon-intelligence.js';

const engine = globalThis.PantheonIntelligence;
assert.ok(engine, 'PantheonIntelligence exports the shared scoring helpers');

const jellyWeight = engine.taskGravity({ demand:'farm', lootWeight:1, activityMultiplier:1, minutes:2, groupDependent:false });
const endgameWeight = engine.taskGravity({ demand:'endgame', lootWeight:3, activityMultiplier:1, minutes:50, groupDependent:true });
assert.ok(endgameWeight >= jellyWeight * 2, 'endgame group activity has materially more gravity than a short menial farm task');
assert.ok(engine.taskGravity({ demand:'high', minutes:60, groupDependent:true }) > engine.taskGravity({ demand:'high' }),
  'duration and group dependency raise a task weight modestly');

// A small four-task character has one unfinished low-value activity. The main
// character has a much larger eligible pool and repeatedly misses higher-value
// tasks. The smaller pool must be separated from outlier scoring.
const taskOrder = [
  'Theme Park Jelly', 'Daily Farm', 'Guardian Nest', 'BDN HC',
  ...Array.from({length:16}, (_, index) => `Routine Task ${index + 1}`)
];
const archives = Array.from({length:3}, (_, week) => ({
  weekKey:String(1000 + week),
  taskOrder,
  states:{
    SmallPool:'mddd' + 'x'.repeat(16),
    Main:'ddmm' + 'm'.repeat(16),
    Secondary:'d'.repeat(18) + 'mm',
    Utility:'d'.repeat(17) + 'mmm',
    Alt:'d'.repeat(16) + 'mmmm'
  }
}));
const weights = task => {
  if (task === 'Theme Park Jelly') return jellyWeight;
  if (task === 'BDN HC') return endgameWeight;
  if (task === 'Guardian Nest') return 1.35;
  return 1;
};
const analysis = engine.analyzeRoster({
  names:['SmallPool','Main','Secondary','Utility','Alt'],
  archives,
  taskWeight:weights,
  isExcludedTask:task => /bounty/i.test(task),
  maxHistoryWeeks:5,
  minWeeks:2,
  minTotalEligible:8,
  minAverageExposure:4,
  relativeExposureFloor:0.5,
  outlierGap:12,
  minSupportingWeeks:2
});
assert.equal(analysis.lowExposure.length, 1, 'a four-task character is identified as a smaller task-pool case against a much larger roster baseline');
assert.equal(analysis.lowExposure[0].name, 'SmallPool');
assert.equal(analysis.rows.find(row => row.name === 'SmallPool').comparable, false, 'a four-task sample is not compared against broad main-character pools');
assert.ok(analysis.outlier, 'the helper identifies a sustained weighted outlier among comparable characters');
assert.equal(analysis.outlier.name, 'Main', 'the character missing most of its eligible task pool is the outlier, not the four-task character missing one low-value task');
assert.equal(analysis.outlier.supportingWeeks, 3, 'outlier requires repeated weekly evidence');
assert.equal(analysis.outlierStatus, 'reliable-outlier', 'the helper exposes a positive evidence status when the thresholds are met');
assert.ok(analysis.outlier.weightedRate < analysis.outlier.cohortMedian);

// N/A / opt-out is excluded from the denominator, not counted as a missed task.
const naAnalysis = engine.analyzeRoster({
  names:['A','B','C'],
  archives:[0,1].map(index => ({
    weekKey:`na-${index}`,
    taskOrder:['Hard Activity','Easy Activity','Optional Activity','Theme Park Jelly'],
    states:{ A:'dxdd', B:'dddd', C:'dmdm' }
  })),
  taskWeight:task => task === 'Hard Activity' ? 2 : task === 'Theme Park Jelly' ? jellyWeight : 1,
  isExcludedTask:() => false,
  minAverageExposure:1,
  relativeExposureFloor:0
});
assert.equal(naAnalysis.rows.find(row => row.name === 'A').rawEligible, 6,
  'N/A cells are removed from the eligible denominator');
assert.equal(naAnalysis.rows.find(row => row.name === 'A').weeks[0].excludedCount, 1);

// Small samples do not manufacture an outlier or a four-way tie.
const smallCohort = engine.analyzeRoster({
  names:['A','B'],
  archives:archives.slice(0,1),
  taskWeight:weights
});
assert.equal(smallCohort.outlier, null, 'one saved week is not enough evidence for an outlier');
assert.equal(smallCohort.outlierStatus, 'insufficient-comparable-roster', 'the helper explains when the archived comparison cohort is too small');

// The live-week pulse changes as new current checkmarks arrive, but it is never
// merged into completed-week history or labelled a failed-attempt result.
const baselineArchives = [0,1].map(index => ({
  weekKey:`baseline-${index}`,
  taskOrder:['Theme Park Jelly','Guardian Nest','BDN HC','Routine'],
  states:{ Player:'dddd' }
}));
const liveWeek = state => ({
  taskOrder:['Theme Park Jelly','Guardian Nest','BDN HC','Routine'],
  states:{ Player:state },
  completedAt:{ Player:{
    'Theme Park Jelly':1_000_000 + 1_000,
    'Guardian Nest':1_000_000 + 2_000,
    'BDN HC':1_000_000 + 3_000,
    'Routine':1_000_000 + 4_000
  } },
  weekStart:1_000_000,
  now:1_000_000 + 144 * 60 * 60 * 1000
});
const earlyPulse = engine.analyzeRoster({
  names:['Player'], archives:baselineArchives, currentWeek:liveWeek('dmmm'),
  taskWeight:weights, isExcludedTask:() => false, minAverageExposure:1, relativeExposureFloor:0
});
const laterPulse = engine.analyzeRoster({
  names:['Player'], archives:baselineArchives, currentWeek:liveWeek('dddm'),
  taskWeight:weights, isExcludedTask:() => false, minAverageExposure:1, relativeExposureFloor:0
});
assert.equal(earlyPulse.currentWeek.stage, 'Final stretch');
assert.ok(laterPulse.currentWeek.weightedRate > earlyPulse.currentWeek.weightedRate,
  'the live weighted progress pulse updates when the member completes another task');
assert.equal(earlyPulse.outlier, null, 'a partial current week does not overwrite or fabricate historical outlier evidence');
assert.ok(earlyPulse.currentWeek.lateWeekComparisons[0].delta < 0,
  'late-week progress can be compared with the character’s own completed-week baseline');

// Slide selection prefers actionable/live insights without repeating a category.
const selected = engine.selectDiverseInsights([
  { title:'Last week recap', html:'recap' },
  { title:'Activity rhythm', html:'rhythm' },
  { title:'Late-week concentration', html:'late' },
  { title:'Next best move', html:'next' },
  { title:'Weighted performance', html:'performance' },
  { title:'Roster exposure', html:'exposure' },
  { title:'Current week momentum', html:'live' },
  { title:'Weekly pattern', html:'trend' }
], 6);
assert.equal(selected[0].html, 'next', 'the strongest next action is first');
assert.ok(selected.some(item => item.html === 'live'), 'live-week progress is prioritized in the carousel');
assert.equal(new Set(selected.map(item => item.kind)).size, selected.length,
  'the first selection pass avoids repeated insight categories');
assert.ok(!selected.some(item => item.html === 'late') || !selected.some(item => item.html === 'rhythm'),
  'activity-timing insights do not duplicate one another');


// Four characters with the same weighted result remain a tie, never a named outlier.
const tiedArchives = Array.from({length:3}, (_, index) => ({
  weekKey:`tie-${index}`,
  taskOrder:['Theme Park Jelly','Guardian Nest','BDN HC','Routine A','Routine B','Routine C','Routine D','Routine E'],
  states:{ A:'ddmmmmmm', B:'ddmmmmmm', C:'ddmmmmmm', D:'ddmmmmmm' }
}));
const tiedResult = engine.analyzeRoster({
  names:['A','B','C','D'],
  archives:tiedArchives,
  taskWeight:weights,
  minAverageExposure:4,
  relativeExposureFloor:0
});
assert.equal(tiedResult.outlier, null, 'a four-way tie cannot be presented as a unique outlier');
assert.equal(tiedResult.tiedLowestCount, 4, 'the helper reports the size of the lowest-score tie');
assert.equal(tiedResult.outlierStatus, 'tied-lowest', 'the helper explains why a tied lowest score is not a unique outlier');

// The historical model learns a multi-week slope rather than relying only on the latest swing.
const trendArchives = [
  { weekKey:'trend-1', taskOrder:['A','B','C','D'], states:{ Player:'mmmm' } },
  { weekKey:'trend-2', taskOrder:['A','B','C','D'], states:{ Player:'ddmm' } },
  { weekKey:'trend-3', taskOrder:['A','B','C','D'], states:{ Player:'dddd' } }
];
const trendResult = engine.analyzeRoster({
  names:['Player'], archives:trendArchives,
  taskWeight:() => 1,
  minAverageExposure:1,
  relativeExposureFloor:0
});
assert.ok(trendResult.rows[0].trendSlope > 0, 'multi-week history learns an improving weighted trend');
assert.equal(trendResult.rows[0].weeksObserved, 3);


// A majority of smaller alts must not lower the reference pool enough to
// turn a four-task week into a comparable sample beside broad main-character pools.
const mixedPoolArchives = Array.from({length:3}, (_, index) => ({
  weekKey:`mixed-pool-${index}`,
  taskOrder:Array.from({length:20}, (_, taskIndex) => `Task ${taskIndex + 1}`),
  states:{
    SmallA:'dddd' + 'x'.repeat(16),
    SmallB:'dddm' + 'x'.repeat(16),
    SmallC:'dddd' + 'x'.repeat(16),
    SmallD:'dddd' + 'x'.repeat(16),
    Main:'dddd' + 'm'.repeat(16)
  }
}));
const mixedPoolResult = engine.analyzeRoster({
  names:['SmallA','SmallB','SmallC','SmallD','Main'],
  archives:mixedPoolArchives,
  taskWeight:() => 1
});
assert.equal(mixedPoolResult.lowExposure.length, 4, 'four-task characters are kept out of the broad-pool comparison even when they are the majority');
assert.equal(mixedPoolResult.outlier, null, 'a lone broad-pool character cannot be falsely labelled against small-pool characters');

console.log('Pantheon weighted activity intelligence tests passed');

// At hour 72, the prior comparison window has only 24 observed hours while
// the current window has 48. Normalize both totals to a 24-hour pace so the
// shorter prior window cannot make current activity look artificially stronger.
const momentumStart = 2_000_000;
const makeMomentumWeek = ({ priorDone, recentDone, nowHours = 72 }) => {
  const taskOrder = Array.from({length:priorDone + recentDone}, (_, index) => `Momentum ${index + 1}`);
  const times = {};
  let cursor = 0;
  [
    ...Array.from({length:priorDone}, (_, index) => 3 + index * 5),
    ...Array.from({length:recentDone}, (_, index) => 27 + index * 10)
  ].forEach(hours => { times[taskOrder[cursor++]] = momentumStart + hours * 60 * 60 * 1000; });
  return {
    taskOrder,
    states:{ Player:'d'.repeat(taskOrder.length) },
    completedAt:{ Player:times },
    weekStart:momentumStart,
    durationMs:7 * 24 * 60 * 60 * 1000,
    now:momentumStart + nowHours * 60 * 60 * 1000
  };
};
const normalizedCooling = engine.analyzeRoster({
  names:['Player'], archives:[], currentWeek:makeMomentumWeek({priorDone:4,recentDone:3}),
  taskWeight:() => 2, isExcludedTask:() => false
}).currentWeek;
assert.equal(normalizedCooling.priorWindowHours, 24, 'the prior comparison window records its actual 24-hour exposure at week-hour 72');
assert.equal(normalizedCooling.recentWindowHours, 48, 'the recent comparison window records 48 observed hours');
assert.equal(normalizedCooling.priorWeightPer24h, 8, 'the prior observed weight is normalized to a 24-hour rate');
assert.equal(normalizedCooling.recentWeightPer24h, 3, 'the recent observed weight is normalized to a 24-hour rate');
assert.equal(normalizedCooling.momentum, 'Cooling', 'a higher raw recent total over 48h does not mask a lower normalized pace than the preceding 24h');

const normalizedSteady = engine.analyzeRoster({
  names:['Player'], archives:[], currentWeek:makeMomentumWeek({priorDone:2,recentDone:4}),
  taskWeight:() => 2, isExcludedTask:() => false
}).currentWeek;
assert.equal(normalizedSteady.priorWeightPer24h, normalizedSteady.recentWeightPer24h,
  'matching per-day rates remain equal even when the observed window durations differ');
assert.equal(normalizedSteady.momentum, 'Steady', 'equal normalized pace does not produce a false pickup signal');

const noRecentActivity = engine.analyzeRoster({
  names:['Player'], archives:[], currentWeek:{
    taskOrder:['Old 1','Old 2','Old 3','Old 4'],
    states:{Player:'dddd'},
    completedAt:{Player:{
      'Old 1':momentumStart + 2 * 60 * 60 * 1000,
      'Old 2':momentumStart + 7 * 60 * 60 * 1000,
      'Old 3':momentumStart + 13 * 60 * 60 * 1000,
      'Old 4':momentumStart + 20 * 60 * 60 * 1000
    }},
    weekStart:momentumStart,
    durationMs:7 * 24 * 60 * 60 * 1000,
    now:momentumStart + 120 * 60 * 60 * 1000
  }, taskWeight:() => 1, isExcludedTask:() => false
}).currentWeek;
assert.equal(noRecentActivity.momentum, 'No recent activity',
  'an empty pair of observed windows is not mislabeled as a steady pace when earlier-week activity exists');

console.log('Pantheon momentum-window normalization tests passed');
