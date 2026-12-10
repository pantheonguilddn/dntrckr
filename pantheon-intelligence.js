(function (root) {
  'use strict';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : 0));
  const safeArray = value => Array.isArray(value) ? value : [];
  const safeObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const median = values => {
    const sorted = safeArray(values).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return 0;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const mean = values => {
    const list = safeArray(values).map(Number).filter(Number.isFinite);
    return list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : 0;
  };
  const round = (value, places = 1) => {
    const factor = 10 ** places;
    return Math.round((Number(value) || 0) * factor) / factor;
  };

  // The demand tier is the main signal. Loot value and activity-specific effort
  // make controlled adjustments, so one menial farm task cannot outweigh a raid.
  function taskGravity({
    demand = 'farm',
    lootWeight = 3,
    activityMultiplier = 1,
    minutes = 0,
    groupDependent = false
  } = {}) {
    const tiers = { farm: 1.00, medium: 1.30, high: 1.65, endgame: 2.10 };
    const tier = tiers[String(demand || 'farm').toLowerCase()] || tiers.farm;
    const reward = 0.90 + ((clamp(lootWeight, 1, 5) - 1) * 0.05);
    const activity = clamp(activityMultiplier, 0.85, 1.20);
    const effort = 1 + (Math.min(120, Math.max(0, Number(minutes) || 0) / 120) * 0.20);
    const party = groupDependent ? 1.05 : 1;
    return round(clamp(tier * reward * activity * effort * party, 0.80, 2.80), 2);
  }

  function readCharacterWeek(archive, characterName, taskWeight, isExcludedTask, weekKey = '') {
    if (!archive || typeof archive !== 'object') return null;
    const order = safeArray(archive.taskOrder);
    const stateMap = safeObject(archive.states);
    const codes = String(stateMap[characterName] || '');
    let doneWeight = 0, eligibleWeight = 0, doneCount = 0, eligibleCount = 0, excludedCount = 0;
    const taskRows = [];

    order.forEach((task, index) => {
      const taskName = String(task || '').trim();
      if (!taskName || isExcludedTask(taskName)) return;
      const code = codes[index] || '';
      if (code === 'x') { excludedCount++; return; }
      // Only explicit done/missed states are evidence. Missing legacy codes are
      // unknown, not failures and not eligible opportunities.
      if (code !== 'd' && code !== 'm') return;
      const weight = clamp(taskWeight(taskName), 0.25, 4);
      eligibleWeight += weight;
      eligibleCount++;
      if (code === 'd') { doneWeight += weight; doneCount++; }
      taskRows.push({ task: taskName, state: code, weight });
    });

    return {
      weekKey: String(weekKey || archive.weekKey || archive.createdAt || ''),
      doneWeight,
      eligibleWeight,
      doneCount,
      eligibleCount,
      excludedCount,
      weightedRate: eligibleWeight ? (doneWeight / eligibleWeight) * 100 : null,
      taskRows
    };
  }

  function linearSlope(values) {
    const points = safeArray(values).map((value, index) => ({ x:index, y:Number(value) }))
      .filter(point => Number.isFinite(point.y));
    if (points.length < 2) return null;
    const xMean = mean(points.map(point => point.x));
    const yMean = mean(points.map(point => point.y));
    let numerator = 0, denominator = 0;
    points.forEach(point => {
      numerator += (point.x - xMean) * (point.y - yMean);
      denominator += (point.x - xMean) ** 2;
    });
    return denominator ? numerator / denominator : 0;
  }

  function readCurrentWeek(currentWeek, characterName, taskWeight, isExcludedTask, now) {
    if (!currentWeek || typeof currentWeek !== 'object') return null;
    const order = safeArray(currentWeek.taskOrder);
    const codes = String(safeObject(currentWeek.states)[characterName] || '');
    const times = safeObject(safeObject(currentWeek.completedAt)[characterName]);
    let doneWeight = 0, eligibleWeight = 0, doneCount = 0, eligibleCount = 0, excludedCount = 0;
    let recent48Weight = 0, prior48Weight = 0, timestampedDoneCount = 0;
    let lastCompletionAt = 0;
    const completionDays = new Set();
    const hourMs = 60 * 60 * 1000;
    const windowMs = 48 * hourMs;
    const weekStart = Number(currentWeek.weekStart) || 0;
    const weekDuration = Number(currentWeek.durationMs) || (7 * 24 * hourMs);
    const weekEnd = weekStart ? weekStart + weekDuration : 0;
    const observedEnd = weekStart ? Math.max(weekStart, Math.min(now, weekEnd)) : 0;
    // Compare equal-duration rates, not raw totals. At hour 72, for example,
    // the prior window contains only 24 observed hours while the recent window
    // contains 48. Both weights are normalized to a 24-hour pace below.
    const recentWindowStart = weekStart ? Math.max(weekStart, observedEnd - windowMs) : 0;
    const priorWindowStart = weekStart ? Math.max(weekStart, observedEnd - 2 * windowMs) : 0;
    const recentWindowHours = weekStart ? Math.max(0, (observedEnd - recentWindowStart) / hourMs) : 0;
    const priorWindowHours = weekStart ? Math.max(0, (recentWindowStart - priorWindowStart) / hourMs) : 0;

    order.forEach((task, index) => {
      const taskName = String(task || '').trim();
      if (!taskName || isExcludedTask(taskName)) return;
      const code = codes[index] || '';
      if (code === 'x') { excludedCount++; return; }
      if (code !== 'd' && code !== 'm') return;
      const weight = clamp(taskWeight(taskName), 0.25, 4);
      eligibleWeight += weight;
      eligibleCount++;
      if (code !== 'd') return;
      doneWeight += weight;
      doneCount++;
      const at = Number(times[taskName]) || 0;
      if (!at || at < Number(currentWeek.weekStart || 0) || at > now) return;
      timestampedDoneCount++;
      lastCompletionAt = Math.max(lastCompletionAt, at);
      completionDays.add(Math.floor(at / (24 * 60 * 60 * 1000)));
      if (at >= recentWindowStart && at <= observedEnd) recent48Weight += weight;
      else if (at >= priorWindowStart && at < recentWindowStart) prior48Weight += weight;
    });

    return {
      doneWeight,
      eligibleWeight,
      doneCount,
      eligibleCount,
      excludedCount,
      weightedRate: eligibleWeight ? (doneWeight / eligibleWeight) * 100 : null,
      recent48Weight,
      prior48Weight,
      recentWindowHours:round(recentWindowHours, 1),
      priorWindowHours:round(priorWindowHours, 1),
      recentWeightPer24h:recentWindowHours > 0 ? (recent48Weight / recentWindowHours) * 24 : 0,
      priorWeightPer24h:priorWindowHours > 0 ? (prior48Weight / priorWindowHours) * 24 : 0,
      timestampedDoneCount,
      activeDays: completionDays.size,
      lastCompletionAt
    };
  }

  function analyzeRoster({
    names = [],
    archives = [],
    currentWeek = null,
    taskWeight = () => 1,
    isExcludedTask = () => false,
    maxHistoryWeeks = 5,
    minWeeks = 2,
    minTotalEligible = 8,
    minAverageExposure = 4,
    relativeExposureFloor = 0.50,
    outlierGap = 12,
    minSupportingWeeks = 2
  } = {}) {
    const uniqueNames = [...new Set(safeArray(names).map(value => String(value || '').trim()).filter(Boolean))];
    const archiveEntries = safeArray(archives).map((entry, index) => {
      if (Array.isArray(entry)) return { key:String(entry[0] ?? index), archive:entry[1] };
      return { key:String(entry?.weekKey ?? entry?.createdAt ?? index), archive:entry };
    }).filter(entry => entry.archive && typeof entry.archive === 'object').slice(-Math.max(1, Number(maxHistoryWeeks) || 5));

    const rows = uniqueNames.map(name => {
      const weeks = archiveEntries.map(entry => readCharacterWeek(entry.archive, name, taskWeight, isExcludedTask, entry.key))
        .filter(snapshot => snapshot && snapshot.eligibleCount > 0);
      const doneWeight = weeks.reduce((sum, week) => sum + week.doneWeight, 0);
      const eligibleWeight = weeks.reduce((sum, week) => sum + week.eligibleWeight, 0);
      const rawEligible = weeks.reduce((sum, week) => sum + week.eligibleCount, 0);
      const weeklyRates = weeks.map(week => week.weightedRate).filter(value => value !== null && Number.isFinite(value));
      const averageExposure = weeks.length ? mean(weeks.map(week => week.eligibleCount)) : 0;
      const standardDeviation = weeklyRates.length > 1
        ? Math.sqrt(mean(weeklyRates.map(value => (value - mean(weeklyRates)) ** 2)))
        : 0;
      const trendSlope = linearSlope(weeklyRates);
      const previousRate = weeklyRates.length > 1 ? weeklyRates[weeklyRates.length - 2] : null;
      const latestRate = weeklyRates.length ? weeklyRates[weeklyRates.length - 1] : null;
      const current = readCurrentWeek(currentWeek, name, taskWeight, isExcludedTask, Number(currentWeek?.now) || Date.now());
      return {
        name,
        weeks,
        weeksObserved:weeks.length,
        weightedDone:doneWeight,
        weightedEligible:eligibleWeight,
        weightedRate:eligibleWeight ? (doneWeight / eligibleWeight) * 100 : null,
        historyWeightedRate:eligibleWeight ? (doneWeight / eligibleWeight) * 100 : null,
        rawEligible,
        averageExposure,
        standardDeviation:round(standardDeviation, 1),
        trendSlope:trendSlope === null ? null : round(trendSlope, 1),
        trendDelta:previousRate === null || latestRate === null ? null : round(latestRate - previousRate, 1),
        latestRate,
        current
      };
    });

    const exposureValues = rows.filter(row => row.rawEligible > 0).map(row => row.averageExposure).sort((a, b) => a - b);
    const rosterExposure = median(exposureValues);
    // Anchor the comparison to the larger-pool third, not only the roster median.
    // Otherwise a majority of four-task alts could pull the median down and make
    // those small samples appear comparable to two main characters with broad pools.
    const upperThirdStart = Math.max(0, Math.floor(exposureValues.length * 2 / 3));
    const referenceExposure = median(exposureValues.slice(upperThirdStart)) || rosterExposure;
    const exposureFloor = Math.max(Number(minAverageExposure) || 4, referenceExposure * clamp(relativeExposureFloor, 0, 1));
    rows.forEach(row => {
      row.lowExposure = row.weeksObserved >= minWeeks && row.rawEligible > 0 && row.averageExposure < exposureFloor;
      row.comparable = row.weeksObserved >= minWeeks
        && row.rawEligible >= minTotalEligible
        && row.averageExposure >= exposureFloor
        && Number.isFinite(row.weightedRate);
    });

    const comparable = rows.filter(row => row.comparable);
    const ordered = [...comparable].sort((a, b) => a.weightedRate - b.weightedRate || a.name.localeCompare(b.name));
    const cohortMedian = median(comparable.map(row => row.weightedRate));
    let outlier = null;
    let tiedLowestCount = 0;
    let outlierStatus = 'insufficient-history';
    let outlierStatusDetail = 'Not enough characters have comparable archived task history yet.';

    if (comparable.length >= 2 && ordered.length) {
      const lowest = ordered[0].weightedRate;
      const tiedLowest = ordered.filter(row => Math.abs(row.weightedRate - lowest) < 0.75);
      tiedLowestCount = tiedLowest.length;
      if (tiedLowest.length > 1) {
        outlierStatus = 'tied-lowest';
        outlierStatusDetail = `${tiedLowest.length} characters are effectively tied for the lowest weighted historical score; no arbitrary winner is selected.`;
      } else {
        const candidate = tiedLowest[0];
        const gap = cohortMedian - candidate.weightedRate;
        let supportingWeeks = 0;
        const candidateWeeks = new Map(candidate.weeks.map(week => [week.weekKey, week]));
        archiveEntries.forEach(entry => {
          const candidateWeek = candidateWeeks.get(entry.key);
          if (!candidateWeek || candidateWeek.eligibleCount < 3) return;
          const peerRates = comparable.map(peer => peer.weeks.find(week => week.weekKey === entry.key))
            .filter(week => week && week.eligibleCount >= 3 && Number.isFinite(week.weightedRate))
            .map(week => week.weightedRate);
          if (peerRates.length < 2) return;
          if (median(peerRates) - candidateWeek.weightedRate >= Math.min(10, outlierGap)) supportingWeeks++;
        });
        const requiredSupport = Math.min(Number(minSupportingWeeks) || 2, Math.max(1, candidate.weeksObserved));
        if (gap >= outlierGap && supportingWeeks >= requiredSupport) {
          outlierStatus = 'reliable-outlier';
          outlierStatusDetail = `${candidate.name} has a repeated ${round(gap,1)}-point weighted gap supported by ${supportingWeeks} archived weeks.`;
          outlier = {
            ...candidate,
            gap:round(gap, 1),
            cohortMedian:round(cohortMedian, 1),
            supportingWeeks,
            confidence:candidate.weeksObserved >= 4 && candidate.rawEligible >= 16 && supportingWeeks >= 3 && comparable.length >= 3
              ? 'High'
              : 'Moderate'
          };
        } else if (gap < outlierGap) {
          outlierStatus = 'no-material-gap';
          outlierStatusDetail = `The lowest comparable character is only ${round(gap,1)} points below the cohort median; the ${outlierGap}-point threshold is not met.`;
        } else {
          outlierStatus = 'insufficient-repeat-support';
          outlierStatusDetail = `A possible gap exists, but it is supported in only ${supportingWeeks} archived week(s); ${requiredSupport} are required.`;
        }
      }
    } else {
      outlierStatus = 'insufficient-comparable-roster';
      outlierStatusDetail = `Only ${comparable.length} character(s) meet the saved-history and task-exposure requirements for a fair comparison.`;
    }

    const lowExposure = rows.filter(row => row.lowExposure)
      .sort((a, b) => a.averageExposure - b.averageExposure || a.name.localeCompare(b.name));

    // The live week is deliberately a progress pulse, not a failed-attempt score.
    // Open cells stay in the denominator, but no mid-week outlier is declared.
    const now = Number(currentWeek?.now) || Date.now();
    const weekStart = Number(currentWeek?.weekStart) || 0;
    const weekDuration = Number(currentWeek?.durationMs) || (7 * 24 * 60 * 60 * 1000);
    const elapsedHours = weekStart ? clamp((now - weekStart) / 3600000, 0, weekDuration / 3600000) : 0;
    const currentRows = rows.map(row => ({ ...row, ...(row.current || {}) })).filter(row => row.current && row.eligibleCount > 0);
    const currentExposureValues = currentRows.map(row => row.eligibleCount).sort((a, b) => a - b);
    const currentExposureMedian = median(currentExposureValues);
    const currentUpperThirdStart = Math.max(0, Math.floor(currentExposureValues.length * 2 / 3));
    const currentExposureReference = median(currentExposureValues.slice(currentUpperThirdStart)) || currentExposureMedian;
    const currentExposureFloor = Math.max(4, currentExposureReference * 0.5);
    currentRows.forEach(row => { row.lowExposureNow = row.eligibleCount < currentExposureFloor; });
    const totalCurrentDoneWeight = currentRows.reduce((sum, row) => sum + row.doneWeight, 0);
    const totalCurrentEligibleWeight = currentRows.reduce((sum, row) => sum + row.eligibleWeight, 0);
    const totalCurrentDone = currentRows.reduce((sum, row) => sum + row.doneCount, 0);
    const totalCurrentEligible = currentRows.reduce((sum, row) => sum + row.eligibleCount, 0);
    const recent48Weight = currentRows.reduce((sum, row) => sum + row.recent48Weight, 0);
    const prior48Weight = currentRows.reduce((sum, row) => sum + row.prior48Weight, 0);
    const recentWindowHours = currentRows.length ? currentRows[0].recentWindowHours : 0;
    const priorWindowHours = currentRows.length ? currentRows[0].priorWindowHours : 0;
    const recentWeightPer24h = currentRows.reduce((sum, row) => sum + row.recentWeightPer24h, 0);
    const priorWeightPer24h = currentRows.reduce((sum, row) => sum + row.priorWeightPer24h, 0);
    const timestampedCurrentDone = currentRows.reduce((sum, row) => sum + row.timestampedDoneCount, 0);
    // Require at least one full day of observed exposure in each comparison
    // window. This prevents the first partial week-window from distorting pace.
    const momentumWindowsReady = recentWindowHours >= 24 && priorWindowHours >= 24;
    const momentum = elapsedHours < 72
      ? 'Building'
      : timestampedCurrentDone < 3 || !momentumWindowsReady
        ? 'Not enough timestamped activity'
        : recentWeightPer24h <= 0 && priorWeightPer24h <= 0
          ? 'No recent activity'
          : recentWeightPer24h > priorWeightPer24h * 1.20 + 0.25
          ? 'Picking up'
          : priorWeightPer24h > 0 && recentWeightPer24h < priorWeightPer24h * 0.65
            ? 'Cooling'
            : 'Steady';
    const stage = elapsedHours < 48 ? 'Opening days' : elapsedHours < 120 ? 'Midweek' : 'Final stretch';
    const currentWeekSummary = {
      rows:currentRows,
      stage,
      elapsedHours:round(elapsedHours, 1),
      hoursLeft:round(Math.max(0, weekDuration / 3600000 - elapsedHours), 1),
      weightedDone:totalCurrentDoneWeight,
      weightedEligible:totalCurrentEligibleWeight,
      weightedRate:totalCurrentEligibleWeight ? (totalCurrentDoneWeight / totalCurrentEligibleWeight) * 100 : null,
      doneCount:totalCurrentDone,
      eligibleCount:totalCurrentEligible,
      activeCharacters:currentRows.filter(row => row.doneCount > 0).length,
      medianExposure:round(currentExposureMedian, 1),
      referenceExposure:round(currentExposureReference, 1),
      exposureFloor:round(currentExposureFloor, 1),
      recent48Weight,
      prior48Weight,
      recentWindowHours:round(recentWindowHours, 1),
      priorWindowHours:round(priorWindowHours, 1),
      recentWeightPer24h:round(recentWeightPer24h, 2),
      priorWeightPer24h:round(priorWeightPer24h, 2),
      momentumWindowsReady,
      timestampedDoneCount:timestampedCurrentDone,
      momentum
    };

    const lateWeekComparisons = elapsedHours >= 120
      ? currentRows.filter(row => row.comparable && row.eligibleCount >= 3 && Number.isFinite(row.weightedRate) && Number.isFinite(row.historyWeightedRate))
        .map(row => ({
          name:row.name,
          currentRate:round(row.weightedRate, 1),
          baselineRate:round(row.historyWeightedRate, 1),
          delta:round(row.weightedRate - row.historyWeightedRate, 1),
          eligibleCount:row.eligibleCount,
          weeksObserved:row.weeksObserved,
          lowExposure:row.lowExposureNow
        }))
      : [];
    currentWeekSummary.lateWeekComparisons = lateWeekComparisons;

    return {
      rows,
      outlier,
      outlierStatus,
      outlierStatusDetail,
      tiedLowestCount,
      lowExposure,
      comparableCount:comparable.length,
      cohortMedian:round(cohortMedian, 1),
      medianExposure:round(rosterExposure, 1),
      referenceExposure:round(referenceExposure, 1),
      exposureFloor:round(exposureFloor, 1),
      currentWeek:currentWeekSummary
    };
  }

  function insightKind(title) {
    const value = String(title || '').toLowerCase();
    if (value.includes('deadline focus')) return 'deadline';
    if (value.includes('next best move')) return 'next-action';
    if (value.includes('current week momentum')) return 'current-progress';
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
    const priorities = {
      deadline:100,
      'next-action':96,
      'current-progress':91,
      'current-activity':88,
      performance:84,
      exposure:78,
      trend:74,
      'roster-comparison':66,
      timing:62,
      recap:56,
      rotation:52,
      baseline:5
    };
    return priorities[insightKind(title)] ?? 30;
  }

  function selectDiverseInsights(slides, limit = 6) {
    const max = Math.max(0, Math.floor(Number(limit) || 0));
    const ranked = safeArray(slides).map((item, index) => ({
      ...item,
      kind:insightKind(item.title),
      priority:Number.isFinite(Number(item.priority)) ? Number(item.priority) : insightPriority(item.title),
      index
    })).sort((a, b) => b.priority - a.priority || a.index - b.index);
    const selected = [], seen = new Set();
    ranked.forEach(item => {
      if (selected.length >= max || seen.has(item.kind)) return;
      selected.push(item); seen.add(item.kind);
    });
    if (selected.length < max) ranked.forEach(item => {
      if (selected.length < max && !selected.includes(item)) selected.push(item);
    });
    return selected;
  }

  root.PantheonIntelligence = Object.freeze({
    taskGravity,
    analyzeRoster,
    selectDiverseInsights
  });
})(typeof window !== 'undefined' ? window : globalThis);
