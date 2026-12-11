import { repairBootstrapAdminOwnerLinks } from './registration-guard.js';

const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const arr = value => Array.isArray(value) ? value : [];

export function characterKey(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
}
export function taskKey(value) {
  return String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
}

let characterStorageSchemaPromise = null;
let characterResetSchemaPromise = null;
// The full character snapshot is guild-wide and identical for every authorized
// Tracker viewer. Cache all three expensive hydration datasets together so each
// full /latest request does not rescan the same cells, timing, and activity rows.
// The cached revision is returned as the snapshot cursor; /changes replays writes
// newer than that cursor. Full structural invalidations are part of the cache key.
const characterProgressHydrationInFlight = new Map();

async function loadHydratedCharacterProgressRows(db, {
  cutoff,
  clearedAt,
  revision,
  migrationAt,
  fullRevision,
  activityTrackingStartedAt
}) {
  const effectiveCutoff = Math.max(Number(cutoff) || 0, Number(clearedAt) || 0);
  const migrationVersion = Number(migrationAt) || 0;
  const clearVersion = Number(clearedAt) || 0;
  const fullVersion = Number(fullRevision) || 0;
  const activityVersion = Number(activityTrackingStartedAt) || 0;
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(`https://pantheon-internal.invalid/__pantheon-cache/progress-hydration/v2/${migrationVersion}/${clearVersion}/${fullVersion}/${activityVersion}`);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const payload = await cached.json();
        if (Array.isArray(payload?.cells) && Array.isArray(payload?.timing) && Array.isArray(payload?.activityRows)
            && Number.isSafeInteger(Number(payload?.revision))) {
          return {
            ...payload,
            revision:Math.min(Number(payload.revision) || 0, Number(revision) || 0),
            cacheStatus:'HIT'
          };
        }
      }
    } catch (_) { /* An edge-cache miss must never block the authoritative D1 read. */ }
  }

  const inFlightKey = cacheKey.url;
  const existingFlight = characterProgressHydrationInFlight.get(inFlightKey);
  if (existingFlight) {
    const shared = await existingFlight;
    return { ...shared, cacheStatus:'COALESCED' };
  }

  const promise = (async () => {
    const [cellResult, timingResult, activityResult] = await Promise.all([
      db.prepare(`
        SELECT o.character_name, c.task_key, c.task_name, c.state, c.note, c.updated_at, c.device_id,
               t.task_name AS definition_name
        FROM character_task_cells c
        JOIN character_owners o ON o.character_key = c.character_key
        LEFT JOIN tracker_task_definitions t ON t.task_key = c.task_key
        ORDER BY o.character_name, COALESCE(NULLIF(c.task_name, ''), t.task_name, c.task_key)
      `).all(),
      db.prepare(`
        SELECT o.character_name, t.week_key, t.task_key, t.task_name, t.state, t.at, t.owner_key,
               d.task_name AS definition_name
        FROM character_completion_timing t
        JOIN character_owners o ON o.character_key = t.character_key
        LEFT JOIN tracker_task_definitions d ON d.task_key = t.task_key
        WHERE t.at >= ?
        ORDER BY t.week_key, o.character_name
      `).bind(effectiveCutoff).all(),
      activityVersion ? db.prepare(`
        SELECT o.character_name, e.week_key, e.task_key, e.task_name, e.at, e.owner_key,
               d.task_name AS definition_name
        FROM character_activity_events e
        JOIN character_owners o ON o.character_key = e.character_key
        LEFT JOIN tracker_task_definitions d ON d.task_key = e.task_key
        WHERE e.at >= ?
        ORDER BY e.at DESC
        LIMIT 6000
      `).bind(effectiveCutoff).all().catch(() => ({ results:[], readFailed:true })) : Promise.resolve({ results:[] })
    ]);

    const payload = {
      revision:Number(revision) || 0,
      cells:Array.isArray(cellResult?.results) ? cellResult.results : [],
      timing:Array.isArray(timingResult?.results) ? timingResult.results : [],
      activityRows:Array.isArray(activityResult?.results) ? activityResult.results : []
    };
    // Do not cache a partial snapshot if the optional activity query failed; the
    // next full snapshot should retry it while still benefiting from other caches.
    if (edgeCache && activityResult?.readFailed !== true) {
      try {
        const response = new Response(JSON.stringify(payload), {
          headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
        });
        await edgeCache.put(cacheKey, response);
      } catch (_) { /* The D1 result remains usable if the Cache API is unavailable. */ }
    }
    return { ...payload, cacheStatus:'MISS' };
  })();

  characterProgressHydrationInFlight.set(inFlightKey, promise);
  try {
    return await promise;
  } finally {
    if (characterProgressHydrationInFlight.get(inFlightKey) === promise) {
      characterProgressHydrationInFlight.delete(inFlightKey);
    }
  }
}

// This is a read-only hot-path helper. Schema/table creation belongs to the one-time
// administrator provisioning path below, never to status, changes, or checkbox saves.
export async function getCharacterActivityTrackingStartedAt(env, waitUntil) {
  const db = env?.PANTHEON_DB;
  if (!db) throw new Error('The Pantheon D1 binding is unavailable.');
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request('https://pantheon-internal.invalid/__pantheon-cache/activity-tracking-started/v1');
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) return Number((await cached.json())?.trackingStartedAt) || 0;
    } catch (_) { /* Fall through to D1 if Cache API is unavailable. */ }
  }
  const row = await db.prepare('SELECT tracking_started_at FROM character_activity_meta WHERE id = 1 LIMIT 1').first();
  const trackingStartedAt = Number(row?.tracking_started_at) || 0;
  // Do not cache a missing/zero marker; the administrator's one-time provisioning may
  // still be in progress and the next request should be able to observe it immediately.
  if (trackingStartedAt && edgeCache) {
    try {
      const response = new Response(JSON.stringify({ trackingStartedAt }), {
        headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'public, s-maxage=300' }
      });
      const write = edgeCache.put(cacheKey, response);
      if (typeof waitUntil === 'function') waitUntil(write); else await write;
    } catch (_) { /* The authoritative D1 value is already available. */ }
  }
  return trackingStartedAt;
}

// Additive schema upgrade from the r58 data model. The schema_version marker makes
// the DDL a one-time upgrade rather than a batch of CREATE/DROP statements on every
// Worker isolate start. Existing r58 indexes are retained; no index is dropped or rebuilt.
export async function ensureCharacterStorageSchema(env) {
  const db = env?.PANTHEON_DB;
  if (!db) throw new Error('The Pantheon D1 binding is unavailable.');
  if (!characterStorageSchemaPromise) {
    characterStorageSchemaPromise = (async () => {
      let marker = null;
      try {
        marker = await db.prepare('SELECT schema_version FROM tracker_storage_meta WHERE id = 1 LIMIT 1').first();
      } catch (_) { /* Fresh/legacy database: create the additive storage schema below. */ }
      if (Number(marker?.schema_version) >= 2) return true;

      const ddl = [
        `CREATE TABLE IF NOT EXISTS character_owners (character_key TEXT PRIMARY KEY, character_name TEXT NOT NULL, member_id TEXT NOT NULL DEFAULT '', owner_name TEXT NOT NULL DEFAULT '', owner_discord_id TEXT NOT NULL DEFAULT '', tracker_enabled INTEGER NOT NULL DEFAULT 0 CHECK (tracker_enabled IN (0,1)), active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)), updated_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE INDEX IF NOT EXISTS idx_character_owners_discord ON character_owners(owner_discord_id, active)`,
        `CREATE INDEX IF NOT EXISTS idx_character_owners_member ON character_owners(member_id, active)`,
        `CREATE TABLE IF NOT EXISTS tracker_task_definitions (task_key TEXT PRIMARY KEY, task_name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)), updated_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS character_task_cells (character_key TEXT NOT NULL, task_key TEXT NOT NULL, task_name TEXT NOT NULL DEFAULT '', state TEXT NOT NULL CHECK (state IN ('open','done','excluded','marked','reset')), note TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, device_id TEXT NOT NULL DEFAULT '', PRIMARY KEY (character_key, task_key))`,
        `CREATE INDEX IF NOT EXISTS idx_character_task_cells_updated ON character_task_cells(updated_at DESC)`,
        `CREATE TABLE IF NOT EXISTS character_completion_timing (character_key TEXT NOT NULL, week_key TEXT NOT NULL, task_key TEXT NOT NULL, task_name TEXT NOT NULL DEFAULT '', state TEXT NOT NULL CHECK (state IN ('open','done')), at INTEGER NOT NULL, owner_key TEXT NOT NULL DEFAULT '', PRIMARY KEY (character_key, week_key, task_key))`,
        `CREATE INDEX IF NOT EXISTS idx_character_timing_week ON character_completion_timing(week_key)`,
        `CREATE INDEX IF NOT EXISTS idx_character_timing_character_at ON character_completion_timing(character_key, at)`,
        `CREATE INDEX IF NOT EXISTS idx_character_timing_at ON character_completion_timing(at)`,
        `CREATE TABLE IF NOT EXISTS character_activity_events (character_key TEXT NOT NULL, week_key TEXT NOT NULL, task_key TEXT NOT NULL, task_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, owner_key TEXT NOT NULL DEFAULT '', PRIMARY KEY (character_key, week_key, task_key, at))`,
        `CREATE INDEX IF NOT EXISTS idx_character_activity_week ON character_activity_events(week_key)`,
        `CREATE INDEX IF NOT EXISTS idx_character_activity_character_at ON character_activity_events(character_key, at)`,
        `CREATE INDEX IF NOT EXISTS idx_character_activity_at ON character_activity_events(at)`,
        `CREATE TABLE IF NOT EXISTS character_weekly_archives (character_key TEXT NOT NULL, week_key TEXT NOT NULL, completion_rate INTEGER NOT NULL DEFAULT 0, state_codes TEXT NOT NULL DEFAULT '', task_order_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, PRIMARY KEY (character_key, week_key))`,
        `CREATE INDEX IF NOT EXISTS idx_character_weekly_archives_week ON character_weekly_archives(week_key)`,
        `CREATE TABLE IF NOT EXISTS tracker_system_reset_state (id INTEGER PRIMARY KEY CHECK (id = 1), daily_boundary INTEGER NOT NULL DEFAULT 0, weekly_boundary INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)`,
        `INSERT OR IGNORE INTO tracker_system_reset_state (id, daily_boundary, weekly_boundary, updated_at) VALUES (1, 0, 0, 0)`,
        `CREATE TABLE IF NOT EXISTS character_activity_meta (id INTEGER PRIMARY KEY CHECK (id = 1), tracking_started_at INTEGER NOT NULL DEFAULT 0)`,
        `INSERT OR IGNORE INTO character_activity_meta (id, tracking_started_at) VALUES (1, CAST(strftime('%s','now') AS INTEGER) * 1000)`,
        `CREATE TABLE IF NOT EXISTS tracker_storage_changes (change_type TEXT NOT NULL CHECK (change_type IN ('cell','timing','full','feed')), character_key TEXT NOT NULL DEFAULT '', task_key TEXT NOT NULL DEFAULT '', week_key TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL, PRIMARY KEY (change_type, character_key, task_key, week_key))`,
        `CREATE INDEX IF NOT EXISTS idx_tracker_storage_changes_type_revision ON tracker_storage_changes(change_type, revision)`,
        `CREATE TABLE IF NOT EXISTS tracker_storage_meta (id INTEGER PRIMARY KEY CHECK (id = 1), migration_complete INTEGER NOT NULL DEFAULT 0 CHECK (migration_complete IN (0,1)), migration_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (migration_in_progress IN (0,1)), migration_lock_until INTEGER NOT NULL DEFAULT 0, migration_lock_token TEXT NOT NULL DEFAULT '', schema_version INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, migration_at INTEGER NOT NULL DEFAULT 0, directory_signature TEXT NOT NULL DEFAULT '', analytics_tracking_enabled INTEGER NOT NULL DEFAULT 0 CHECK (analytics_tracking_enabled IN (0,1)), analytics_history_cleared_at INTEGER NOT NULL DEFAULT 0)`,
        `INSERT OR IGNORE INTO tracker_storage_meta (id, migration_complete, migration_in_progress, migration_lock_until, schema_version, revision, updated_at, migration_at) VALUES (1,0,0,0,1,0,0,0)`,
        `INSERT OR IGNORE INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision) SELECT 'full', '', '', '', revision FROM tracker_storage_meta WHERE id = 1`,
        `INSERT OR IGNORE INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision) SELECT 'feed', '', '', '', revision FROM tracker_storage_meta WHERE id = 1`,
        `CREATE TABLE IF NOT EXISTS tracker_legacy_backups (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', record_json TEXT NOT NULL, source_updated_at INTEGER NOT NULL DEFAULT 0, backed_up_at INTEGER NOT NULL)`
      ];
      await db.batch(ddl.map(sql => db.prepare(sql)));
      await db.prepare('UPDATE tracker_storage_meta SET schema_version = 2 WHERE id = 1 AND schema_version < 2').run();
      return true;
    })().catch(error => { characterStorageSchemaPromise = null; throw error; });
  }
  return await characterStorageSchemaPromise;
}

// Reset tables are included in schema version 2 above. Keep this compatibility
// helper for the first cell request after an interrupted/legacy upgrade.
export async function ensureCharacterResetSchema(env) {
  if (!characterResetSchemaPromise) {
    characterResetSchemaPromise = ensureCharacterStorageSchema(env).catch(error => {
      characterResetSchemaPromise = null;
      throw error;
    });
  }
  return await characterResetSchemaPromise;
}


export async function getCharacterStorageState(env) {
  return await env.PANTHEON_DB.prepare(`
    SELECT migration_complete, migration_in_progress, migration_lock_until, schema_version,
           revision, updated_at, migration_at, analytics_tracking_enabled, analytics_history_cleared_at,
           (SELECT revision FROM tracker_storage_changes
            WHERE change_type = 'full' AND character_key = '' AND task_key = '' AND week_key = '' LIMIT 1) AS full_revision
    FROM tracker_storage_meta WHERE id = 1 LIMIT 1
  `).first();
}

export async function isCharacterStorageMigrationBusy(env) {
  try {
    const state = await getCharacterStorageState(env);
    return Number(state?.migration_in_progress) === 1 && Number(state?.migration_lock_until) > Date.now();
  } catch (_) {
    // Before the additive character-storage schema is installed, legacy writes remain available.
    return false;
  }
}

export function buildCharacterIndex(record) {
  const settings = obj(record?.settings);
  const members = arr(settings.memberDirectory);

  const charOwners = new Map();
  const ownerMembers = new Map();
  const duplicateCharacters = [];
  for (const member of members) {
    const memberId = String(member?.id || member?.name || '').trim().slice(0, 120);
    const ownerName = String(member?.name || '').trim().slice(0, 60);
    const discordId = String(member?.profileConfirmedDiscordId || '').trim().slice(0, 80);
    if (!memberId || !ownerName) continue;
    if (discordId) {
      if (!ownerMembers.has(discordId)) ownerMembers.set(discordId, new Set());
      ownerMembers.get(discordId).add(memberId);
    }
    const names = new Set([
      ...arr(member?.characters).map(value => typeof value === 'object' ? (value?.name || value?.ign || '') : value),
      ...arr(member?.characterProfiles).map(profile => profile?.name || profile?.ign || '')
    ].map(value => String(value || '').trim().slice(0, 40)).filter(Boolean));
    for (const name of names) {
      const key = characterKey(name);
      if (!key) continue;
      const row = {
        characterKey: key,
        characterName: name,
        memberId,
        ownerName,
        ownerDiscordId: discordId,
        trackerEnabled: 1,
        active: 1
      };
      const existing = charOwners.get(key);
      if (existing && existing.memberId !== memberId) {
        duplicateCharacters.push(name);
        existing.ownerDiscordId = '';
        existing.active = 0;
      } else if (!existing) charOwners.set(key, row);
    }
  }

  // One confirmed Discord identity must resolve to one Member Roster owner.
  // Ambiguous legacy links are deliberately disabled until an administrator resolves them.
  const conflictedDiscordIds = new Set([...ownerMembers.entries()].filter(([, ids]) => ids.size > 1).map(([id]) => id));
  const unlinkedCharacters = [];
  for (const row of charOwners.values()) {
    if (row.ownerDiscordId && conflictedDiscordIds.has(row.ownerDiscordId)) row.ownerDiscordId = '';
    if (!row.ownerDiscordId) unlinkedCharacters.push(row.characterName);
  }

  const tasks = new Map();
  for (const category of arr(settings.categories)) {
    for (const rawName of arr(category?.tasks)) {
      const name = String(rawName || '').trim().slice(0, 140);
      const key = taskKey(name);
      if (name && key) tasks.set(key, name);
    }
  }
  return { characters: [...charOwners.values()], tasks: [...tasks.entries()].map(([key, name]) => ({ taskKey: key, taskName: name })), duplicateCharacters: [...new Set(duplicateCharacters)], unlinkedCharacters: [...new Set(unlinkedCharacters)] };
}

export async function syncCharacterIndexes(env, record, now = Date.now(), force = false) {
  const { characters, tasks, duplicateCharacters, unlinkedCharacters } = buildCharacterIndex(record);
  const directorySignature = JSON.stringify({
    characters: characters.map(item => [item.characterKey,item.characterName,item.memberId,item.ownerName,item.ownerDiscordId,item.trackerEnabled,item.active]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),
    tasks: tasks.map(item => [item.taskKey,item.taskName]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
  });
  const meta = await env.PANTHEON_DB.prepare('SELECT directory_signature FROM tracker_storage_meta WHERE id = 1 LIMIT 1').first();
  if (!force && String(meta?.directory_signature || '') === directorySignature) {
    return { characterCount: characters.length, taskCount: tasks.length, duplicateCharacters, unlinkedCharacters, unchanged:true };
  }

  // Upsert current rows first and retire removed rows last. This avoids temporarily
  // disabling every member's character/task index during a roster refresh.
  const [existingCharacters, existingTasks] = await Promise.all([
    env.PANTHEON_DB.prepare('SELECT character_key FROM character_owners').all(),
    env.PANTHEON_DB.prepare('SELECT task_key FROM tracker_task_definitions').all()
  ]);
  const activeCharacterKeys = new Set(characters.filter(item => item.active === 1).map(item => item.characterKey));
  const activeTaskKeys = new Set(tasks.map(item => item.taskKey));
  const statements = [];
  for (const item of characters) {
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT INTO character_owners (character_key, character_name, member_id, owner_name, owner_discord_id, tracker_enabled, active, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(character_key) DO UPDATE SET
        character_name = excluded.character_name,
        member_id = excluded.member_id,
        owner_name = excluded.owner_name,
        owner_discord_id = excluded.owner_discord_id,
        tracker_enabled = excluded.tracker_enabled,
        active = excluded.active,
        updated_at = excluded.updated_at
    `).bind(item.characterKey, item.characterName, item.memberId, item.ownerName, item.ownerDiscordId, item.trackerEnabled, item.active === 1 ? 1 : 0, now));
  }
  for (const item of tasks) {
    statements.push(env.PANTHEON_DB.prepare(`
      INSERT INTO tracker_task_definitions (task_key, task_name, active, updated_at)
      VALUES (?, ?, 1, ?)
      ON CONFLICT(task_key) DO UPDATE SET task_name = excluded.task_name, active = 1, updated_at = excluded.updated_at
    `).bind(item.taskKey, item.taskName, now));
  }
  for (const row of existingCharacters.results || []) {
    const key = String(row.character_key || '');
    if (key && !activeCharacterKeys.has(key)) statements.push(env.PANTHEON_DB.prepare('UPDATE character_owners SET active = 0, updated_at = ? WHERE character_key = ?').bind(now, key));
  }
  for (const row of existingTasks.results || []) {
    const key = String(row.task_key || '');
    if (key && !activeTaskKeys.has(key)) statements.push(env.PANTHEON_DB.prepare('UPDATE tracker_task_definitions SET active = 0, updated_at = ? WHERE task_key = ?').bind(now, key));
  }
  statements.push(env.PANTHEON_DB.prepare('UPDATE tracker_storage_meta SET directory_signature = ? WHERE id = 1').bind(directorySignature));
  // Keep batch sizes well below D1's statement ceiling for larger guild rosters.
  for (let offset = 0; offset < statements.length; offset += 80) {
    await env.PANTHEON_DB.batch(statements.slice(offset, offset + 80));
  }
  return { characterCount: characters.length, taskCount: tasks.length, duplicateCharacters, unlinkedCharacters };
}

export async function hydrateCharacterProgress(env, record, preloaded = {}) {
  let state = preloaded?.storageState || null;
  if (!state) {
    try { state = await getCharacterStorageState(env); } catch (_) { return record; }
  }
  if (Number(state?.migration_complete) !== 1) return record;
  Object.defineProperty(record, '__pantheonCharacterStorageUpdatedAt', {
    value: Number(state?.updated_at) || 0, configurable: true, enumerable: false
  });

  const cutoff = Date.now() - 42 * 24 * 60 * 60 * 1000;
  const clearedAt = Math.max(Number(record?.settings?.analyticsHistoryClearedAt) || 0, Number(state?.analytics_history_cleared_at) || 0);
  let activityTrackingStartedAt = 0;
  if (Object.prototype.hasOwnProperty.call(preloaded || {}, 'activityTrackingStartedAt')) {
    activityTrackingStartedAt = Number(preloaded.activityTrackingStartedAt) || 0;
  } else {
    try { activityTrackingStartedAt = await getCharacterActivityTrackingStartedAt(env); }
    catch (_) { /* Activity history is optional to the core Tracker snapshot. */ }
  }

  const progressSnapshot = await loadHydratedCharacterProgressRows(env.PANTHEON_DB, {
    cutoff,
    clearedAt,
    revision:Number(state?.revision) || 0,
    migrationAt:Number(state?.migration_at) || 0,
    fullRevision:Number(state?.full_revision) || 0,
    activityTrackingStartedAt
  });
  const snapshotRevision = Number(progressSnapshot.revision) || 0;
  const cacheStatus = String(progressSnapshot.cacheStatus || 'MISS');
  Object.defineProperty(record, '__pantheonCharacterStorageRevision', {
    value:snapshotRevision, configurable:true, enumerable:false
  });
  Object.defineProperty(record, '__pantheonProgressHydrationCacheStatus', {
    value:cacheStatus, configurable:true, enumerable:false
  });
  // Keep the older diagnostic field for compatibility with release tooling.
  Object.defineProperty(record, '__pantheonTimingHydrationCacheHit', {
    value:cacheStatus === 'HIT' || cacheStatus === 'COALESCED', configurable:true, enumerable:false
  });

  const cells = {};
  for (const row of progressSnapshot.cells || []) {
    const name = String(row.character_name || '').trim();
    const taskName = String(row.task_name || row.definition_name || row.task_key || '').trim();
    if (!name || !taskName) continue;
    if (!cells[name]) cells[name] = {};
    cells[name][taskName] = {
      state:String(row.state || 'open'), note:String(row.note || ''),
      updatedAt:Number(row.updated_at) || 0, deviceId:String(row.device_id || '')
    };
  }

  const completionTiming = {};
  for (const row of progressSnapshot.timing || []) {
    const characterName = String(row.character_name || '').trim();
    const taskName = String(row.task_name || row.definition_name || row.task_key || '').trim();
    const weekKey = String(row.week_key || '');
    const at = Number(row.at) || 0;
    if (!characterName || !taskName || !weekKey || at < cutoff || at < clearedAt) continue;
    if (!completionTiming[weekKey]) completionTiming[weekKey] = {};
    if (!completionTiming[weekKey][characterName]) completionTiming[weekKey][characterName] = {};
    completionTiming[weekKey][characterName][taskName] = {
      state:row.state === 'done' ? 'done' : 'open', at, ownerKey:String(row.owner_key || '')
    };
  }

  const completionEvents = [];
  if (activityTrackingStartedAt) {
    for (const row of progressSnapshot.activityRows || []) {
      const characterName = String(row.character_name || '').trim();
      const taskName = String(row.task_name || row.definition_name || row.task_key || '').trim();
      const weekKey = String(row.week_key || '');
      const at = Number(row.at) || 0;
      if (!characterName || !taskName || !weekKey || at < cutoff || at < clearedAt) continue;
      completionEvents.push({ characterName, weekKey, taskName, at, ownerKey:String(row.owner_key || '') });
    }
    completionEvents.reverse();
  }
  // Owner-scoped weekly archive rows may exist from earlier reset processing.
  // Merge them into the legacy weeklyArchive shape consumed by the existing UI,
  // preserving any archive already committed in the main record.
  try {
    const archiveCutoff = Date.now() - 5 * 7 * 24 * 60 * 60 * 1000;
    const archiveRows = await env.PANTHEON_DB.prepare(`
      SELECT o.character_name, a.week_key, a.completion_rate, a.state_codes, a.task_order_json, a.created_at
      FROM character_weekly_archives a
      JOIN character_owners o ON o.character_key = a.character_key
      WHERE a.week_key >= ?
      ORDER BY a.week_key ASC
    `).bind(String(archiveCutoff)).all();
    const archive = obj(record.weeklyArchive);
    for (const row of archiveRows.results || []) {
      const characterName = String(row.character_name || '').trim();
      const weekKey = String(row.week_key || '');
      if (!characterName || !weekKey) continue;
      const existing = obj(archive[weekKey]);
      const rates = { ...obj(existing.rates) };
      const states = { ...obj(existing.states) };
      // A previously saved per-member snapshot is authoritative; scheduled rows fill
      // only missing character entries and never overwrite an existing historical value.
      if (!Object.prototype.hasOwnProperty.call(rates, characterName)) rates[characterName] = Number(row.completion_rate) || 0;
      if (!Object.prototype.hasOwnProperty.call(states, characterName)) states[characterName] = String(row.state_codes || '');
      let taskOrder = [];
      try { taskOrder = JSON.parse(String(row.task_order_json || '[]')); } catch (_) { taskOrder = []; }
      archive[weekKey] = {
        ...existing,
        createdAt: Math.max(Number(existing.createdAt) || 0, Number(row.created_at) || 0),
        taskOrder: Array.isArray(existing.taskOrder) && existing.taskOrder.length ? existing.taskOrder : (Array.isArray(taskOrder) ? taskOrder : []),
        rates,
        states
      };
    }
    const retained = Object.keys(archive).sort((a,b) => Number(a) - Number(b)).slice(-5);
    record.weeklyArchive = Object.fromEntries(retained.map(key => [key, archive[key]]));
  } catch (_) { /* The core Tracker remains readable if the optional archive table is unavailable. */ }

  record.cells = cells;
  record.completionTiming = completionTiming;
  record.completionEvents = completionEvents;
  record.completionActivityTrackingStartedAt = activityTrackingStartedAt;
  return record;
}

export async function syncCharacterStorageSettings(env, record, now = Date.now()) {
  const settings = obj(record?.settings);
  await env.PANTHEON_DB.prepare(`
    UPDATE tracker_storage_meta
    SET analytics_tracking_enabled = ?,
        analytics_history_cleared_at = CASE WHEN ? > analytics_history_cleared_at THEN ? ELSE analytics_history_cleared_at END
    WHERE id = 1
  `).bind(settings.analyticsTrackingEnabled === true ? 1 : 0, Number(settings.analyticsHistoryClearedAt) || 0, Number(settings.analyticsHistoryClearedAt) || 0).run();
}

export async function bumpCharacterStorageRevision(env, at = Date.now()) {
  // Ownership/index changes affect the labels or visibility of the aggregate view,
  // so they intentionally invalidate the next incremental poll into a full snapshot.
  await env.PANTHEON_DB.batch([
    env.PANTHEON_DB.prepare(`
      UPDATE tracker_storage_meta
      SET revision = revision + 1, updated_at = CASE WHEN ? > updated_at THEN ? ELSE updated_at + 1 END
      WHERE id = 1
    `).bind(at, at),
    env.PANTHEON_DB.prepare(`
      INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
      SELECT 'full', '', '', '', revision FROM tracker_storage_meta WHERE id = 1
      ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
    `),
    env.PANTHEON_DB.prepare(`
      INSERT INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
      SELECT 'feed', '', '', '', revision FROM tracker_storage_meta WHERE id = 1
      ON CONFLICT(change_type, character_key, task_key, week_key) DO UPDATE SET revision = excluded.revision
    `)
  ]);
}
