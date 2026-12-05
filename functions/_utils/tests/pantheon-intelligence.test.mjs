import assert from 'node:assert/strict';
import '../../../pantheon-intelligence.js';

const engine = globalThis.PantheonIntelligence;
assert.ok(engine, 'PantheonIntelligence exports its pure helpers');

assert.ok(engine.taskGravity({ demand: 'endgame' }) > engine.taskGravity({ demand: 'farm' }),
  'endgame tasks carry more weight than farm tasks');
assert.ok(engine.taskGravity({ demand: 'high', minutes: 60, groupDependent: true }) >
  engine.taskGravity({ demand: 'high' }),
  'effort and group dependency modestly increase task gravity');

const taskOrder = [
  'Farm A', 'Farm B', 'Farm C', 'Farm D',
  'Medium A', 'Medium B', 'High A', 'BDN HC'
];
const archives = [0, 1, 2].map(week => ({
  taskOrder,
  states: {
    Main: 'dddddddm',
    Secondary: 'ddddddmm',
    Utility: 'ddddddmm',
    Bench: 'dmmxxxxx'
  }
}));

// Replace the examples with a clear underperformance signal and a low-exposure
// character who only has three eligible tasks each week.
archives.forEach(archive => {
  archive.states.Main = 'dmmmmmmm';
  archive.states.Secondary = 'dddddddm';
  archive.states.Utility = 'ddddddmm';
  archive.states.Bench = 'dmmxxxxx';
});

const result = engine.analyzeRoster({
  names: ['Main', 'Secondary', 'Utility', 'Bench'],
  archives,
  taskWeight: task => task === 'BDN HC' ? 2.8 :
    task.startsWith('High') ? 1.65 :
    task.startsWith('Medium') ? 1.3 : 1,
  isExcludedTask: () => false
});

assert.equal(result.lowExposure.length, 1, 'three eligible tasks per week are identified as low exposure');
assert.equal(result.lowExposure[0].name, 'Bench', 'low-exposure character is identified');
assert.ok(result.outlier, 'a sufficiently exposed character can be identified as a real outlier');
assert.equal(result.outlier.name, 'Main', 'weighted comparison identifies the persistently low performer');
assert.equal(result.outlier.weeksObserved, 3, 'outlier requires repeated weekly evidence');

// N/A is excluded from both the numerator and denominator.
const naResult = engine.analyzeRoster({
  names: ['A', 'B', 'C'],
  archives: [{
    taskOrder: ['Hard task', 'Easy task'],
    states: {
      A: 'dx',
      B: 'dd',
      C: 'md'
    }
  }, {
    taskOrder: ['Hard task', 'Easy task'],
    states: {
      A: 'dx',
      B: 'dd',
      C: 'md'
    }
  }],
  taskWeight: () => 1,
  isExcludedTask: () => false,
  minAverageExposure: 1,
  relativeExposureFloor: 0
});
assert.equal(naResult.rows.find(row => row.name === 'A').rawEligible, 2,
  'N/A cells do not count as unfinished opportunities');

// Too few comparable characters must not produce a roster outlier.
const smallCohort = engine.analyzeRoster({
  names: ['A', 'B'],
  archives: archives.slice(0, 2),
  taskWeight: () => 1
});
assert.equal(smallCohort.outlier, null, 'two-character samples are not enough to call an outlier');

// Slide selection prioritizes important content and avoids duplicate formats.
const slides = [
  { title: 'Last week recap', html: 'recap' },
  { title: 'Activity rhythm', html: 'rhythm' },
  { title: 'Late-week concentration', html: 'late' },
  { title: 'Next best move', html: 'next' },
  { title: 'Weighted performance', html: 'performance' },
  { title: 'Roster exposure', html: 'exposure' },
  { title: 'Weekly pattern', html: 'trend' }
];
const selected = engine.selectDiverseInsights(slides, 5);
assert.equal(selected[0].html, 'next', 'the next action receives high priority');
assert.equal(new Set(selected.map(item => item.kind)).size, selected.length,
  'first selection pass avoids repeated insight categories');
assert.ok(!selected.some(item => item.html === 'late') || !selected.some(item => item.html === 'rhythm'),
  'only one activity-timing format is selected');

console.log('Pantheon intelligence helper tests passed');
