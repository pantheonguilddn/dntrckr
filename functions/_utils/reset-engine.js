export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

export function getGuildResetBoundaries(timestamp = Date.now()) {
  const at = Number(timestamp);
  if (!Number.isFinite(at) || at <= 0) throw new Error('A valid server timestamp is required.');
  const daily = new Date(at);
  daily.setUTCHours(1, 0, 0, 0);
  if (at < daily.getTime()) daily.setUTCDate(daily.getUTCDate() - 1);
  const weekly = new Date(daily.getTime());
  weekly.setUTCDate(weekly.getUTCDate() - ((weekly.getUTCDay() + 1) % 7));
  return { dailyBoundary: daily.getTime(), weeklyBoundary: weekly.getTime() };
}

export function isBountyBoardSlot(category, taskName) {
  const name = String(taskName || '').trim();
  const categoryName = String(category?.name || '').trim();
  if (/\bbounty(?:\s+(?:board|claim))?\s*[1-6]\b/i.test(name)) return true;
  const numberOnly = /^(?:bounty\s*)?([1-6])$/i.exec(name);
  return /\bbount(?:y|ies)\b/i.test(categoryName) && !!numberOnly;
}

export function buildResetTaskCatalog(settings = {}) {
  const categories = Array.isArray(settings?.categories) ? settings.categories : [];
  const dailyTasks = [];
  const weeklyTasks = [];
  const bountyTasks = new Set();
  for (const category of categories) {
    const group = String(category?.group || '').trim();
    const tasks = Array.isArray(category?.tasks) ? category.tasks : [];
    for (const task of tasks) {
      const taskName = String(task || '').trim();
      const taskKey = taskName.normalize('NFKC').trim().toLocaleLowerCase();
      if (!taskName || !taskKey) continue;
      if (group === 'Dailies' && !isBountyBoardSlot(category, taskName)) dailyTasks.push({ taskName, taskKey });
      if (group === 'Weeklies') weeklyTasks.push({ taskName, taskKey });
      if (/\bbount(?:y|ies)\b/i.test(String(category?.name || ''))) bountyTasks.add(taskKey);
    }
  }
  const unique = values => [...new Map(values.map(item => [item.taskKey, item])).values()];
  return {
    dailyTasks: unique(dailyTasks),
    weeklyTasks: unique(weeklyTasks),
    bountyTasks
  };
}

function normalizeCell(row) {
  return {
    state: String(row?.state || 'open'),
    note: String(row?.note || ''),
    updatedAt: Number(row?.updated_at ?? row?.updatedAt) || 0,
    deviceId: String(row?.device_id ?? row?.deviceId ?? '')
  };
}

export function buildCharacterResetPatches({
  cells = [], dailyBoundary,
  weeklyBoundary,
  dailyTasks = [], weeklyTasks = [], bountyTasks = new Set(),
  settings = {}
} = {}) {
  const byTask = new Map((Array.isArray(cells) ? cells : []).map(row => [
    String(row?.task_key || row?.taskKey || row?.task_name || row?.taskName || '').normalize('NFKC').trim().toLocaleLowerCase(),
    normalizeCell(row)
  ]));
  const extra = new Set([...(Array.isArray(settings.extraDungeonTasks) ? settings.extraDungeonTasks : []), ...(Array.isArray(settings.defaultExcludedTasks) ? settings.defaultExcludedTasks : [])]
    .map(value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase()).filter(Boolean));
  const patches = new Map();
  const apply = (task, boundary, mode) => {
    const taskKey = String(task.taskKey || '').normalize('NFKC').trim().toLocaleLowerCase();
    if (!taskKey || !boundary) return;
    const current = byTask.get(taskKey);
    // A missing row already represents the default open/excluded state in the UI;
    // do not create reset writes for cells that have never been changed.
    if (!current || current.updatedAt >= boundary) return;
    const isBounty = bountyTasks.has(taskKey);
    const isDefaultExcluded = extra.has(taskKey) && !isBounty;
    let state = current.state;
    let note = current.note;
    if (isDefaultExcluded) state = 'excluded';
    else if (mode === 'daily') {
      if (state === 'done') state = 'open';
    } else if (state !== 'open' && state !== 'excluded') state = 'open';
    if (mode === 'weekly' && isBounty) note = '';
    if (state === current.state && note === current.note) return;
    const existing = patches.get(taskKey);
    const finalBoundary = Math.max(Number(existing?.boundary) || 0, boundary);
    patches.set(taskKey, {
      taskKey, taskName: task.taskName, state, note,
      boundary: finalBoundary
    });
  };
  for (const task of weeklyTasks) apply(task, Number(weeklyBoundary) || 0, 'weekly');
  for (const task of dailyTasks) apply(task, Number(dailyBoundary) || 0, 'daily');
  // Bounty text slots can exist outside the Weeklies category. Their weekly notes
  // still expire at the weekly boundary, but their checkbox state is left alone
  // unless the task is also configured as a weekly task.
  for (const taskKey of bountyTasks) {
    const current = byTask.get(taskKey);
    if (!current || !String(current.note || '').trim() || current.updatedAt >= (Number(weeklyBoundary) || 0)) continue;
    const existing = patches.get(taskKey);
    patches.set(taskKey, {
      taskKey,
      taskName: String(existing?.taskName || taskKey),
      state: String(existing?.state || current.state),
      note: '',
      boundary: Math.max(Number(existing?.boundary) || 0, Number(weeklyBoundary) || 0)
    });
  }
  return [...patches.values()];
}

export function buildWeeklyCharacterArchive({
  characterName, weekKey, cells = [], weeklyTasks = [], bountyTasks = new Set(), settings = {},
  captureAllowed = false, alreadyArchived = false, hasPostBoundaryCell = false
} = {}) {
  if (!captureAllowed || alreadyArchived || hasPostBoundaryCell || !String(characterName || '').trim()) return null;
  const byTask = new Map((Array.isArray(cells) ? cells : []).map(row => [
    String(row?.task_key || row?.taskKey || row?.task_name || row?.taskName || '').normalize('NFKC').trim().toLocaleLowerCase(),
    normalizeCell(row)
  ]));
  const extra = new Set([...(Array.isArray(settings.extraDungeonTasks) ? settings.extraDungeonTasks : []), ...(Array.isArray(settings.defaultExcludedTasks) ? settings.defaultExcludedTasks : [])]
    .map(value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase()).filter(Boolean));
  let eligible = 0, done = 0;
  const codes = [];
  for (const task of weeklyTasks) {
    const taskKey = String(task.taskKey || '').normalize('NFKC').trim().toLocaleLowerCase();
    const row = byTask.get(taskKey);
    let state = row?.state || 'open';
    if (extra.has(taskKey) && !bountyTasks.has(taskKey) && !['marked', 'done'].includes(state)) state = 'excluded';
    if (state === 'done') { if (!bountyTasks.has(taskKey)) { done++; eligible++; } codes.push('d'); }
    else if (state === 'excluded') codes.push('x');
    else { if (!bountyTasks.has(taskKey)) eligible++; codes.push('m'); }
  }
  const taskNames = weeklyTasks.map(task => String(task.taskName || ''));
  return {
    characterName: String(characterName).trim(),
    weekKey: String(weekKey),
    completionRate: eligible ? Math.round(done / eligible * 100) : 0,
    stateCodes: codes.join(''),
    taskOrder: taskNames,
    createdAt: Date.now()
  };
}
