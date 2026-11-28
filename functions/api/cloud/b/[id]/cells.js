import { jsonResponse, resolveRecordId } from '../../../../_utils/auth.js';
import { decodePantheonCompactRecord } from '../../../../_utils/compact.js';
import { buildResetTaskCatalog, buildWeeklyCharacterArchive, getGuildResetBoundaries } from '../../../../_utils/reset-engine.js';
import { characterKey, ensureCharacterResetSchema, getCharacterStorageState, getCharacterActivityTrackingStartedAt, taskKey } from '../../../../_utils/character-storage.js';

const MAIN_ID = 'pantheon-main';
const CELL_STATES = new Set(['open','done','excluded','marked','reset']);
const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

async function loadCachedResetSettings(context) {
  const { env, request } = context;
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(`${new URL(request.url).origin}/__pantheon-cache/tracker-reset-settings/v1`);
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) return await cached.json();
    } catch (_) { /* Cache failure falls through to the authoritative shared record. */ }
  }
  const row = await env.PANTHEON_DB.prepare('SELECT record_json FROM data_records WHERE id = ? LIMIT 1').bind(MAIN_ID).first();
  if (!row?.record_json) throw new Error('The shared Tracker task catalogue is unavailable.');
  const record = decodePantheonCompactRecord(JSON.parse(row.record_json));
  const settings = obj(record?.settings);
  // Cache only the reset-relevant shared configuration, never the full Tracker record
  // or any member-specific cells, notes, messages, or private ledger data.
  const payload = {
    categories: (Array.isArray(settings.categories) ? settings.categories : []).map(category => ({
      name:String(category?.name || '').slice(0,100),
      group:String(category?.group || '').slice(0,40),
      tasks:(Array.isArray(category?.tasks) ? category.tasks : []).map(task => String(task || '').trim().slice(0,140)).filter(Boolean)
    })),
    extraDungeonTasks:Array.isArray(settings.extraDungeonTasks) ? settings.extraDungeonTasks.map(value => String(value || '').trim().slice(0,140)).filter(Boolean) : [],
    defaultExcludedTasks:Array.isArray(settings.defaultExcludedTasks) ? settings.defaultExcludedTasks.map(value => String(value || '').trim().slice(0,140)).filter(Boolean) : []
  };
  if (edgeCache) {
    try {
      const response = new Response(JSON.stringify(payload), { headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=60' } });
      const write = edgeCache.put(cacheKey, response);
      if (typeof context.waitUntil === 'function') context.waitUntil(write); else await write;
    } catch (_) { /* Live D1 settings are still used for this request. */ }
  }
  return payload;
}

// Character progress writes no longer read or rewrite pantheon-main. Each task cell is
// one independently addressed D1 row. Only the registered Discord owner may write;
// administrator role or Admin View headers never override character ownership.
export async function onRequestPost(context) {
  const { params, request, env, data } = context;
  const requestedId = String(params.id || '');
  const targetId = requestedId === MAIN_ID ? MAIN_ID : await resolveRecordId(env, requestedId);
  if (!targetId) return jsonResponse({ message:'Invalid record ID.' },400);
  if (targetId !== MAIN_ID) return jsonResponse({ message:'Character progress can only be saved to the main Tracker.' },400);

  let body;
  try { body = await request.json(); } catch (_) { return jsonResponse({ message:'Invalid JSON body.' },400); }
  const character = String(body?.character || '').trim().slice(0,40);
  const charKey = characterKey(character);
  const edits = Array.isArray(body?.edits) ? body.edits : [];
  if (!character || !charKey || !edits.length) return jsonResponse({ message:'A character and at least one task edit are required.' },400);
  // Keep each atomic write batch bounded. The browser splits large reset queues into
  // batches of 40; reject oversized legacy clients rather than silently truncating edits.
  if (edits.length > 40) return jsonResponse({ code:'CELL_BATCH_TOO_LARGE', retryable:false, message:'This save contains too many task edits for one request. Refresh Pantheon to send the retained changes in smaller batches.' },413);
  const cleanEdits = [];
  const seenTasks = new Set();
  for (const raw of edits) {
    const item = obj(raw);
    const taskName = String(item.taskName || '').trim().slice(0,140);
    const key = taskKey(taskName);
    const state = String(item.state || 'open');
    const note = String(item.note || '').slice(0,40);
    const updatedAt = Number(item.updatedAt) || 0;
    if (!taskName || !key || !CELL_STATES.has(state) || (updatedAt && (!Number.isSafeInteger(updatedAt) || updatedAt > Date.now() + 5 * 60 * 1000))) return jsonResponse({ code:'INVALID_TASK_EDIT', retryable:false, message:'One or more task edits are invalid.' },400);
    if (seenTasks.has(key)) return jsonResponse({ code:'DUPLICATE_TASK_EDIT', retryable:false, message:'Duplicate task edits were submitted for the same character.' },400);
    seenTasks.add(key);
    cleanEdits.push({ taskName, taskKey:key, state, note, updatedAt });
  }

  let activityTrackingStartedAt = 0;
  try { activityTrackingStartedAt = await getCharacterActivityTrackingStartedAt(env); } catch (_) { /* Core checkbox writes must not depend on the optional insights table. */ }
  let storageState;
  try { storageState = await getCharacterStorageState(env); }
  catch (_) { return jsonResponse({ code:'CHARACTER_STORAGE_SCHEMA_MISSING', retryable:true, message:'Player storage is being prepared by the administrator. Your edit is retained and will retry after setup completes.' },503); }
  if (Number(storageState?.migration_complete) !== 1) {
    return jsonResponse({ code:'CHARACTER_STORAGE_NOT_MIGRATED', retryable:true, message:'Player storage is being prepared. Your edit is retained and will retry automatically when setup completes.' },503);
  }

  const session = data?.session;
  if (!session?.discordId) return jsonResponse({ code:'AUTH_REQUIRED', retryable:false, message:'Your Discord session has expired. Sign in again; your edits remain on this device.' },401);

  let owner;
  try {
    owner = await env.PANTHEON_DB.prepare(`
      SELECT character_key, character_name, member_id, owner_name, owner_discord_id, tracker_enabled, active
      FROM character_owners WHERE character_key = ? LIMIT 1
    `).bind(charKey).first();
  } catch (_) {
    return jsonResponse({ code:'CHARACTER_OWNER_INDEX_UNAVAILABLE', retryable:false, message:'The character ownership index is unavailable. Ask an administrator to check player storage migration.' },503);
  }
  if (!owner || Number(owner.active) !== 1) {
    return jsonResponse({ code:'CHARACTER_NOT_REGISTERED', retryable:false, message:`${character} is not currently registered to an active Member Roster owner. Ask an administrator to verify the roster.` },403);
  }
  const normalizeOwnerName = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase().replace(/[\s._-]+/g, '');
  const ownsByDiscordId = !!owner.owner_discord_id && String(owner.owner_discord_id) === String(session.discordId);
  // The bootstrap administrator is also an ordinary roster participant. Allow its
  // configured personal owner fallback only when that roster has no conflicting link.
  const ownsBootstrapPersonalRoster = session.isBootstrapAdmin === true
    && normalizeOwnerName(owner.owner_name) === normalizeOwnerName(session.personalOwnerName)
    && (!owner.owner_discord_id || String(owner.owner_discord_id) === String(session.discordId));
  if (!ownsByDiscordId && !ownsBootstrapPersonalRoster) {
    return jsonResponse({ code:'CHARACTER_OWNER_MISMATCH', retryable:false, message:`You can view ${character}'s progress, but only its registered Discord owner can change it. Administrator status does not grant checkbox-editing access.` },403);
  }
  if (Number(owner.tracker_enabled) !== 1) {
    return jsonResponse({ code:'TRACKER_NOT_ENABLED', retryable:false, message:`${character} is registered but is not enabled for Tracker participation. Ask an administrator to enable its Tracker registration.` },403);
  }

  const taskPlaceholders = cleanEdits.map(() => '?').join(',');
  let configured;
  try {
    configured = await env.PANTHEON_DB.prepare(`
      SELECT task_key FROM tracker_task_definitions
      WHERE active = 1 AND task_key IN (${taskPlaceholders})
    `).bind(...cleanEdits.map(item => item.taskKey)).all();
  } catch (_) {
    return jsonResponse({ code:'TASK_INDEX_UNAVAILABLE', retryable:false, message:'The Tracker task index is unavailable. Ask an administrator to refresh the shared task definitions.' },503);
  }
  const configuredKeys = new Set((configured.results || []).map(row => String(row.task_key)));
  const invalid = cleanEdits.find(item => !configuredKeys.has(item.taskKey));
  if (invalid) return jsonResponse({ code:'TASK_NOT_CONFIGURED', retryable:false, message:`Task "${invalid.taskName}" is no longer in the current Tracker categories. Refresh the Tracker before editing it.` },400);

  const now = Date.now();
  const { dailyBoundary, weeklyBoundary } = getGuildResetBoundaries(now);
  // The save endpoint needs the canonical task groups to distinguish daily from
  // weekly expiry. This is a read-only lookup of the shared task catalogue.
  let taskResetGroups = new Map();
  let resetSettings = {};
  let resetCatalog = { dailyTasks:[], weeklyTasks:[], bountyTasks:new Set() };
  try {
    // The shared reset catalogue is the same for all members. A short edge cache
    // prevents every checkbox batch from rereading the large main Tracker record.
    resetSettings = await loadCachedResetSettings(context);
    resetCatalog = buildResetTaskCatalog(resetSettings);
    for (const category of Array.isArray(resetSettings.categories) ? resetSettings.categories : []) {
      const group = String(category?.group || '').trim();
      if (!['Dailies','Weeklies'].includes(group)) continue;
      for (const taskName of Array.isArray(category?.tasks) ? category.tasks : []) {
        const key = taskKey(taskName);
        if (key) taskResetGroups.set(key, group);
      }
    }
  } catch (_) { /* Missing catalogue metadata must not broaden reset scope. */ }
  const ignoredStaleEdits = [];
  const activeEdits = [];
  for (const edit of cleanEdits) {
    const group = taskResetGroups.get(edit.taskKey);
    const boundary = group === 'Dailies' ? dailyBoundary : group === 'Weeklies' ? weeklyBoundary : 0;
    if (!boundary) { activeEdits.push(edit); continue; }
    if (!edit.updatedAt) {
      // Older tabs do not transmit the original click timestamp. Require a refreshed
      // client for reset-managed tasks instead of allowing an offline pre-reset edit
      // to be stamped as a new-week save by the server.
      return jsonResponse({ code:'CLIENT_UPGRADE_REQUIRED', retryable:false, message:'This Tracker tab is from an older release. Refresh Pantheon before saving reset-managed tasks so the original check-in time can be verified.' },428);
    }
    if (edit.updatedAt < boundary) {
      ignoredStaleEdits.push(edit.taskName);
      continue;
    }
    activeEdits.push(edit);
  }

  // If this owner-scoped browser save is the first write at a new weekly boundary,
  // capture the previous week's D1 cells before applying its boundary-stamped clears.
  // The active owner's browser handles this on the weekly boundary or next visit.
  // Capture before applying boundary-stamped clears so a refresh/sleep does not lose
  // the previous-week report.
  let ownerWeeklyArchive = null;
  try {
    let resetState;
    try {
      resetState = await env.PANTHEON_DB.prepare(
        'SELECT weekly_boundary FROM tracker_system_reset_state WHERE id = 1 LIMIT 1'
      ).first();
    } catch (_) {
      // Older r58 deployments may not have the additive reset tables yet.
      await ensureCharacterResetSchema(env);
      resetState = await env.PANTHEON_DB.prepare(
        'SELECT weekly_boundary FROM tracker_system_reset_state WHERE id = 1 LIMIT 1'
      ).first();
    }
    const previousWeeklyBoundary = Number(resetState?.weekly_boundary) || 0;
    const hasBoundaryWeeklySave = activeEdits.some(edit => taskResetGroups.get(edit.taskKey) === 'Weeklies' && edit.updatedAt >= weeklyBoundary);
    const canCapture = previousWeeklyBoundary > 0 && weeklyBoundary > previousWeeklyBoundary
      && weeklyBoundary - previousWeeklyBoundary <= 7 * 24 * 60 * 60 * 1000
      && hasBoundaryWeeklySave;
    if (canCapture) {
      let existingArchive;
      try {
        existingArchive = await env.PANTHEON_DB.prepare(
          'SELECT 1 AS present FROM character_weekly_archives WHERE character_key = ? AND week_key = ? LIMIT 1'
        ).bind(charKey, String(weeklyBoundary)).first();
      } catch (_) {
        await ensureCharacterResetSchema(env);
        existingArchive = await env.PANTHEON_DB.prepare(
          'SELECT 1 AS present FROM character_weekly_archives WHERE character_key = ? AND week_key = ? LIMIT 1'
        ).bind(charKey, String(weeklyBoundary)).first();
      }
      if (!existingArchive) {
        const allCellsResult = await env.PANTHEON_DB.prepare(`
          SELECT task_key, task_name, state, note, updated_at, device_id
          FROM character_task_cells WHERE character_key = ?
        `).bind(charKey).all();
        const previousCells = allCellsResult.results || [];
        const eligibleWeeklyKeys = new Set(resetCatalog.weeklyTasks.filter(task => !resetCatalog.bountyTasks.has(task.taskKey)).map(task => task.taskKey));
        const allWeeklyKeys = new Set(resetCatalog.weeklyTasks.map(task => task.taskKey));
        const hasPreBoundaryCell = previousCells.some(row => eligibleWeeklyKeys.has(String(row.task_key || '')) && Number(row.updated_at || 0) < weeklyBoundary);
        const hasPostBoundaryCell = previousCells.some(row => allWeeklyKeys.has(String(row.task_key || '')) && Number(row.updated_at || 0) >= weeklyBoundary);
        ownerWeeklyArchive = hasPreBoundaryCell ? buildWeeklyCharacterArchive({
          characterName: String(owner.character_name || character),
          weekKey: String(weeklyBoundary),
          cells: previousCells,
          weeklyTasks: resetCatalog.weeklyTasks,
          bountyTasks: resetCatalog.bountyTasks,
          settings: resetSettings,
          captureAllowed: true,
          hasPostBoundaryCell
        }) : null;
      }
    }
  } catch (error) {
    // A reporting snapshot must not block this member's own checkbox save. The
    // owner's next synchronization can retry the snapshot while this boundary is active.
    console.warn('Owner weekly archive capture deferred to scheduled reset.', error);
  }

  const clearedAt = Number(storageState?.analytics_history_cleared_at) || 0;
  const activityCandidates = [];
  const activityInput = Array.isArray(body?.activity) ? body.activity.slice(-240) : [];
  const oneWeek = 7 * 24 * 60 * 60 * 1000;
  const cutoff = now - 42 * 24 * 60 * 60 * 1000;
  if (activityInput.length && !activityTrackingStartedAt) {
    return jsonResponse({ code:'ACTIVITY_LOG_UNAVAILABLE', retryable:true, message:'The task save is waiting for the activity history table to become available. Your edits and check-in timestamps remain queued on this device.' },503);
  }
  const isGuildWeekStart = value => {
    const date = new Date(value);
    return Number.isSafeInteger(value) && Number.isFinite(date.getTime()) && date.getUTCDay() === 6 && date.getUTCHours() === 1 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
  };
  // Completion-event collection is separate from the legacy group-run analytics opt-in.
  // Only the registered Discord owner can contribute events for their own character.
  if (activityTrackingStartedAt && Number(owner.tracker_enabled) === 1 && (ownsByDiscordId || ownsBootstrapPersonalRoster) && now >= clearedAt) {
    for (const raw of activityInput) {
      const item = obj(raw);
      const key = taskKey(item.taskName);
      const configuredTask = cleanEdits.find(value => value.taskKey === key) || (configuredKeys.has(key) ? { taskName:String(item.taskName || '').trim().slice(0,140), taskKey:key } : null);
      const taskName = String(configuredTask?.taskName || '').trim();
      const weekKey = String(item.weekKey || '');
      const weekAt = Number(weekKey);
      const at = Number(item.at);
      if (!configuredTask || !taskName || /\bbounty\b/i.test(taskName) || !Number.isSafeInteger(at) || at < cutoff || at > now + 5 * 60 * 1000 || at < clearedAt || !Number.isSafeInteger(weekAt) || !isGuildWeekStart(weekAt) || at < weekAt || at >= weekAt + oneWeek) continue;
      activityCandidates.push({ taskKey:key, taskName, weekKey, at });
    }
  }
  // Pending completion events are independent of the cell's latest state. This is
  // intentional: a player may check a task offline, then uncheck it or cross the
  // weekly reset before the save reaches D1. The timestamped event remains valid.
  const newActivityEvents = activityCandidates;
  const hasWrites = activeEdits.length || newActivityEvents.length;
  const statements = hasWrites ? [env.PANTHEON_DB.prepare(`
    UPDATE tracker_storage_meta
    SET revision = revision + 1,
        updated_at = CASE WHEN ? > updated_at THEN ? ELSE updated_at + 1 END
    WHERE id = 1 AND migration_complete = 1
  `).bind(now, now)] : [];
  if (ownerWeeklyArchive && hasWrites) {
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT OR IGNORE INTO character_weekly_archives
        (character_key, week_key, completion_rate, state_codes, task_order_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(charKey, ownerWeeklyArchive.weekKey, ownerWeeklyArchive.completionRate, ownerWeeklyArchive.stateCodes, JSON.stringify(ownerWeeklyArchive.taskOrder), ownerWeeklyArchive.createdAt));
  }
  activeEdits.forEach((edit, index) => {
    const stamp = now + index;
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT INTO character_task_cells (character_key, task_key, task_name, state, note, updated_at, device_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(character_key, task_key) DO UPDATE SET
        task_name = excluded.task_name,
        state = excluded.state,
        note = excluded.note,
        updated_at = CASE WHEN excluded.updated_at > character_task_cells.updated_at THEN excluded.updated_at ELSE character_task_cells.updated_at + 1 END,
        device_id = excluded.device_id
    `).bind(charKey, edit.taskKey, edit.taskName, edit.state, edit.note, stamp, String(session.discordId).slice(0,120)));
  });
  // D1 enforces a small compound-SELECT term limit. Do not generate one UNION ALL
  // branch per task: a weekly reset can update dozens of cells at once. Expand a JSON
  // array with json_each(), which is a single SELECT regardless of batch length.
  const cellKeysJson = JSON.stringify(activeEdits.map(edit => edit.taskKey));
  if (activeEdits.length) statements.push(env.PANTHEON_DB.prepare(`
    INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
    SELECT 'cell', ?, CAST(changed.value AS TEXT), '', meta.revision
    FROM json_each(?) AS changed
    CROSS JOIN tracker_storage_meta AS meta
    WHERE meta.id = 1
    ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
  `).bind(charKey, cellKeysJson));

  // Store each real checkbox transition in the independent activity log. The composite
  // key makes replay after a dropped HTTP response idempotent.
  if (newActivityEvents.length) {
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT OR IGNORE INTO character_activity_events (character_key, week_key, task_key, task_name, at, owner_key)
      SELECT ?,
             CAST(json_extract(event.value, '$.weekKey') AS TEXT),
             CAST(json_extract(event.value, '$.taskKey') AS TEXT),
             CAST(json_extract(event.value, '$.taskName') AS TEXT),
             CAST(json_extract(event.value, '$.at') AS INTEGER),
             ?
      FROM json_each(?) AS event
    `).bind(charKey, String(owner.member_id || owner.owner_name || '').slice(0,120), JSON.stringify(newActivityEvents)));
  }

  // Preserve the existing per-character timing evidence, but store it separately as well.
  const timingInput = Array.isArray(body?.timing) ? body.timing.slice(0,40) : [];
  const allowedTiming = [];
  if (timingInput.length && owner.member_id && Number(storageState?.analytics_tracking_enabled) === 1) {
    const nowCutoff = now - 42 * 24 * 60 * 60 * 1000;
    const clearedAt = Number(storageState?.analytics_history_cleared_at) || 0;
    for (const raw of timingInput) {
      const item = obj(raw);
      const key = taskKey(item.taskName);
      const edit = activeEdits.find(value => value.taskKey === key);
      const weekKey = String(item.weekKey || '');
      const weekAt = Number(weekKey);
      if (!edit || !['done','open'].includes(item.state) || edit.state !== item.state || !Number.isFinite(weekAt) || weekAt < nowCutoff || weekAt > now + 24 * 60 * 60 * 1000 || now < clearedAt) continue;
      allowedTiming.push({ edit, weekKey, state:item.state });
    }
    for (let i = 0; i < allowedTiming.length; i++) {
      const item = allowedTiming[i];
      statements.push(env.PANTHEON_DB.prepare(`
        INSERT INTO character_completion_timing (character_key, week_key, task_key, task_name, state, at, owner_key)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(character_key, week_key, task_key) DO UPDATE SET
          task_name = excluded.task_name,
          state = excluded.state,
          at = CASE WHEN excluded.at > character_completion_timing.at THEN excluded.at ELSE character_completion_timing.at + 1 END,
          owner_key = excluded.owner_key
      `).bind(charKey, item.weekKey, item.edit.taskKey, item.edit.taskName, item.state, now + cleanEdits.length + i, String(owner.member_id || owner.owner_name || '').slice(0,120)));
    }
  }
  const timingChangeKeys = new Map();
  allowedTiming.forEach(item => timingChangeKeys.set(`${item.edit.taskKey}::${item.weekKey}`, { taskKey:item.edit.taskKey, weekKey:item.weekKey }));
  newActivityEvents.forEach(item => timingChangeKeys.set(`${item.taskKey}::${item.weekKey}`, { taskKey:item.taskKey, weekKey:item.weekKey }));
  if (timingChangeKeys.size) {
    const timingLogJson = JSON.stringify([...timingChangeKeys.values()]);
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
      SELECT 'timing', ?,
             CAST(json_extract(changed.value, '$.taskKey') AS TEXT),
             CAST(json_extract(changed.value, '$.weekKey') AS TEXT),
             meta.revision
      FROM json_each(?) AS changed
      CROSS JOIN tracker_storage_meta AS meta
      WHERE meta.id = 1
      ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
    `).bind(charKey, timingLogJson));
  }
  if (ownerWeeklyArchive && hasWrites) statements.push(env.PANTHEON_DB.prepare(`
    INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
    SELECT 'full', '', '', '', revision FROM tracker_storage_meta WHERE id = 1
    ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
  `));
  // A singleton feed marker lets the server detect writes from older deployments
  // that incremented the storage revision but did not emit incremental change entries.
  if (hasWrites) statements.push(env.PANTHEON_DB.prepare(`
    INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
    SELECT 'feed', '', '', '', revision FROM tracker_storage_meta WHERE id = 1
    ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
  `));
  // Keep each character's own timing history bounded without scanning the guild table.
  statements.push(env.PANTHEON_DB.prepare('DELETE FROM character_completion_timing WHERE character_key = ? AND at < ?').bind(charKey, now - 90 * 24 * 60 * 60 * 1000));
  if (newActivityEvents.length) statements.push(env.PANTHEON_DB.prepare('DELETE FROM character_activity_events WHERE at < ?').bind(now - 42 * 24 * 60 * 60 * 1000));
  try {
    // D1 batches execute as a transaction. The affected rows are limited to this character.
    if (hasWrites) await env.PANTHEON_DB.batch(statements);
    const savedRows = await env.PANTHEON_DB.prepare(`
      SELECT task_key, task_name, state, note, updated_at, device_id
      FROM character_task_cells
      WHERE character_key = ? AND task_key IN (${taskPlaceholders})
    `).bind(charKey, ...cleanEdits.map(item => item.taskKey)).all();
    const savedByTask = new Map((savedRows.results || []).map(row => [String(row.task_key), row]));
    const ignoredStaleKeys = new Set(ignoredStaleEdits.map(taskName => taskKey(taskName)));
    const savedEdits = cleanEdits.map(edit => {
      const row = savedByTask.get(edit.taskKey);
      if (row) return { taskName:String(row.task_name || edit.taskName), state:String(row.state), note:String(row.note || ''), updatedAt:Number(row.updated_at) || 0, deviceId:String(row.device_id || '') };
      // A stale offline edit may refer to a task with no D1 row yet. It was
      // intentionally discarded above, so acknowledge it as the default open cell.
      if (ignoredStaleKeys.has(edit.taskKey)) return { taskName:edit.taskName, state:'open', note:'', updatedAt:0, deviceId:'' };
      return null;
    }).filter(Boolean);
    if (savedEdits.length !== cleanEdits.length) {
      return jsonResponse({ code:'SAVE_ACK_INCOMPLETE', retryable:true, message:'The save completed but the server could not confirm every affected task. Your edits remain queued for verification.' },503);
    }
    const revision = await getCharacterStorageState(env);
    const confirmedActivity = newActivityEvents.map(item => ({ characterName:String(owner.character_name || character), weekKey:item.weekKey, taskName:item.taskName, at:item.at, ownerKey:String(owner.member_id || owner.owner_name || '').slice(0,120) }));
    return jsonResponse({ metadata:{ id:requestedId, updatedAt:Number(revision?.updated_at) || now, revision:Number(revision?.revision) || 0, character:owner.character_name }, character:owner.character_name, edits:savedEdits, ignoredStaleEdits, weeklyArchiveCaptured:!!ownerWeeklyArchive, activityEvents:confirmedActivity });
  } catch (error) {
    const message = String(error?.message || error).slice(0,300);
    const retryable = /busy|locked|timeout|temporar|network|overload|unavailable/i.test(message);
    return jsonResponse({ code: retryable ? 'DATABASE_TEMPORARY_FAILURE' : 'DATABASE_WRITE_FAILURE', retryable, message:`Character progress could not be written: ${message}` }, retryable ? 503 : 500);
  }
}
