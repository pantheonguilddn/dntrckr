(function (root) {
  'use strict';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));

  function median(values) {
    const sorted = (Array.isArray(values) ? values : [])
      .map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return 0;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  // Difficulty/effort is the primary weight. Loot and configured activity value
  // make modest adjustments; neither can turn a farm task into an endgame task.
  function taskGravity({
    demand = 'farm',
    lootWeight = 3,
    activityMultiplier = 1,
    minutes = 0,
    groupDependent = false
  } = {}) {
    const difficulty = {
      farm: 1.00,
      medium: 1.30,
      high: 1.65,
      endgame: 2.10
    }[String(demand).toLowerCase()] || 1.00;

    const reward = 0.90 + ((clamp(lootWeight, 1, 5) - 1) * 0.05);
    const activity = clamp(activityMultiplier, 0.85, 1.20);
    const effort = 1 + (Math.min(120, Math.max(0, Number(minutes) || 0) / 120) * 0.20);
    const party = groupDependent ? 1.05 : 1;

    return Math.round(clamp(difficulty * reward * activity * effort * party, 0.80, 2.80) * 100) / 100;
  }

  function analyzeRoster({
    names = [],
    archives = [],
    taskWeight = () => 1,
    isExcludedTask = () => false,
    minWeeks = 2,
    minTotalEligible = 8,
    minAverageExposure = 4,
    relativeExposureFloor = 0.50,
    outlierGap = 15
  } = {}) {
    const uniqueNames = [...new Set((Array.isArray(names) ? names : [])
      .map(name => String(name || '').trim()).filter(Boolean))];
    const weeks = (Array.isArray(archives) ? archives : []).slice(-3);
    const rows = [];

    for (const name of uniqueNames) {
      let weightedDone = 0;
      let weightedEligible = 0;
      let rawEligible = 0;
      let weeksObserved = 0;
      let eligibleByWeek = [];

      for (const entry of weeks) {
        const archive = Array.isArray(entry) ? entry[1] : entry;
        if (!archive || typeof archive !== 'object') continue;
        const order = Array.isArray(archive.taskOrder) ? archive.taskOrder : [];
        const codes = String(archive.states && archive.states[name] || '');
        let weekEligible = 0;

        order.forEach((task, index) => {
          if (isExcludedTask(task)) return;
          const code = codes[index] || '';
          // N/A (x), missing, and legacy unknown codes are not evidence either way.
          if (code !== 'd' && code !== 'm') return;
          const weight = clamp(taskWeight(task), 0.25, 4);
          weightedEligible += weight;
          rawEligible += 1;
          weekEligible += 1;
          if (code === 'd') weightedDone += weight;
        });

        if (weekEligible > 0) {
          weeksObserved += 1;
          eligibleByWeek.push(weekEligible);
        }
      }

      rows.push({
        name,
        weightedDone,
        weightedEligible,
        weightedRate: weightedEligible ? Math.round(weightedDone / weightedEligible * 100) : null,
        rawEligible,
        weeksObserved,
        averageExposure: eligibleByWeek.length
          ? eligibleByWeek.reduce((sum, value) => sum + value, 0) / eligibleByWeek.length
          : 0
      });
    }

    const rosterExposure = median(rows.filter(row => row.rawEligible > 0).map(row => row.averageExposure));
    const exposureFloor = Math.max(minAverageExposure, rosterExposure * relativeExposureFloor);

    rows.forEach(row => {
      row.lowExposure = row.weeksObserved >= minWeeks && row.rawEligible > 0 && row.averageExposure < exposureFloor;
      row.comparable = row.weeksObserved >= minWeeks
        && row.rawEligible >= minTotalEligible
        && row.averageExposure >= exposureFloor
        && Number.isFinite(row.weightedRate);
    });

    const comparable = rows.filter(row => row.comparable);
    const ordered = [...comparable].sort((a, b) =>
      a.weightedRate - b.weightedRate || a.name.localeCompare(b.name));
    const cohortMedian = median(comparable.map(row => row.weightedRate));
    let outlier = null;

    // Require a real comparison cohort and a material weighted gap. A small
    // task sample, sparse rotation, or single bad week cannot create an outlier.
    if (comparable.length >= 3 && ordered.length) {
      const candidate = ordered[0];
      const gap = Math.round(cohortMedian - candidate.weightedRate);
      if (gap >= outlierGap) {
        outlier = {
          ...candidate,
          gap,
          cohortMedian: Math.round(cohortMedian),
          confidence: candidate.weeksObserved >= 3 && candidate.rawEligible >= 12
            ? 'High'
            : 'Moderate'
        };
      }
    }

    const lowExposure = rows
      .filter(row => row.lowExposure)
      .sort((a, b) => a.averageExposure - b.averageExposure || a.name.localeCompare(b.name));

    return {
      rows,
      outlier,
      lowExposure,
      comparableCount: comparable.length,
      cohortMedian: Math.round(cohortMedian),
      medianExposure: Math.round(rosterExposure * 10) / 10,
      exposureFloor: Math.round(exposureFloor * 10) / 10
    };
  }

  function insightKind(title) {
    const value = String(title || '').toLowerCase();
    if (value.includes('next best move')) return 'next-action';
    if (value.includes('deadline focus')) return 'deadline';
    if (value.includes('current week activity')) return 'current-activity';
    if (value.includes('weighted performance')) return 'performance';
    if (value.includes('roster exposure')) return 'exposure';
    if (value.includes('character attention')) return 'roster-comparison';
    if (value.includes('rotation check-in')) return 'rotation';
    if (value.includes('activity rhythm') || value.includes('late-week concentration')) return 'timing';
    if (value.includes('weekly pattern')) return 'trend';
    if (value.includes('last week recap')) return 'recap';
    if (value.includes('building your baseline')) return 'baseline';
    return `other:${value}`;
  }

  function insightPriority(title) {
    const kind = insightKind(title);
    return ({
      deadline: 100,
      'next-action': 96,
      'current-activity': 88,
      performance: 84,
      exposure: 78,
      trend: 74,
      'roster-comparison': 66,
      timing: 62,
      recap: 56,
      rotation: 52,
      baseline: 5
    })[kind] ?? 30;
  }

  // Select the strongest insights while ensuring the first pass contains no
  // repeated format/category. Fill remaining slots only after that diversity pass.
  function selectDiverseInsights(slides, limit = 6) {
    const ranked = (Array.isArray(slides) ? slides : [])
      .map((item, index) => ({
        ...item,
        kind: insightKind(item.title),
        priority: Number.isFinite(Number(item.priority))
          ? Number(item.priority)
          : insightPriority(item.title),
        index
      }))
      .sort((a, b) => b.priority - a.priority || a.index - b.index);

    const selected = [];
    const seenKinds = new Set();
    for (const item of ranked) {
      if (selected.length >= limit) break;
      if (seenKinds.has(item.kind)) continue;
      selected.push(item);
      seenKinds.add(item.kind);
    }

    if (selected.length < limit) {
      for (const item of ranked) {
        if (selected.length >= limit) break;
        if (!selected.includes(item)) selected.push(item);
      }
    }
    return selected;
  }

  root.PantheonIntelligence = Object.freeze({
    taskGravity,
    analyzeRoster,
    selectDiverseInsights
  });
})(typeof window !== 'undefined' ? window : globalThis);
