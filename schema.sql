CREATE TABLE IF NOT EXISTS allowed_users (
  discord_id TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_allowed_users_enabled ON allowed_users(enabled, discord_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(discord_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_created ON sessions(discord_id, created_at DESC);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expiry ON oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS data_records (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS record_aliases (
  alias_id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_discord_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_discord_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_events(created_at DESC);


-- Live tool presence; stale rows are ignored by the API and pruned during heartbeat.
CREATE TABLE IF NOT EXISTS user_presence (
  discord_id TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  last_seen_at INTEGER NOT NULL,
  avatar TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_user_presence_seen ON user_presence(last_seen_at);

-- Owner-scoped character progress. Legacy data_records are retained as the migration/recovery source.
CREATE TABLE IF NOT EXISTS character_owners (
  character_key TEXT PRIMARY KEY,
  character_name TEXT NOT NULL,
  member_id TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  owner_discord_id TEXT NOT NULL DEFAULT '',
  tracker_enabled INTEGER NOT NULL DEFAULT 0 CHECK (tracker_enabled IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_character_owners_discord ON character_owners(owner_discord_id, active);
CREATE INDEX IF NOT EXISTS idx_character_owners_member ON character_owners(member_id, active);

CREATE TABLE IF NOT EXISTS tracker_task_definitions (
  task_key TEXT PRIMARY KEY,
  task_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS character_task_cells (
  character_key TEXT NOT NULL,
  task_key TEXT NOT NULL,
  task_name TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (state IN ('open', 'done', 'excluded', 'marked', 'reset')),
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (character_key, task_key)
);
CREATE INDEX IF NOT EXISTS idx_character_task_cells_updated ON character_task_cells(updated_at DESC);

CREATE TABLE IF NOT EXISTS character_completion_timing (
  character_key TEXT NOT NULL,
  week_key TEXT NOT NULL,
  task_key TEXT NOT NULL,
  task_name TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (state IN ('open', 'done')),
  at INTEGER NOT NULL,
  owner_key TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (character_key, week_key, task_key)
);
CREATE INDEX IF NOT EXISTS idx_character_timing_week ON character_completion_timing(week_key);
CREATE INDEX IF NOT EXISTS idx_character_timing_character_at ON character_completion_timing(character_key, at);
CREATE INDEX IF NOT EXISTS idx_character_timing_at ON character_completion_timing(at);

-- Append-only checkbox completion events used for member-facing activity distribution.
-- Events are retained for a rolling 42-day window and deduplicated by their original timestamp.
CREATE TABLE IF NOT EXISTS character_activity_events (
  character_key TEXT NOT NULL,
  week_key TEXT NOT NULL,
  task_key TEXT NOT NULL,
  task_name TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  owner_key TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (character_key, week_key, task_key, at)
);
CREATE INDEX IF NOT EXISTS idx_character_activity_week ON character_activity_events(week_key);
CREATE INDEX IF NOT EXISTS idx_character_activity_character_at ON character_activity_events(character_key, at);
CREATE INDEX IF NOT EXISTS idx_character_activity_at ON character_activity_events(at);
CREATE TABLE IF NOT EXISTS character_weekly_archives (
  character_key TEXT NOT NULL,
  week_key TEXT NOT NULL,
  completion_rate INTEGER NOT NULL DEFAULT 0,
  state_codes TEXT NOT NULL DEFAULT '',
  task_order_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_key, week_key)
);
CREATE INDEX IF NOT EXISTS idx_character_weekly_archives_week ON character_weekly_archives(week_key);
CREATE TABLE IF NOT EXISTS tracker_system_reset_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  daily_boundary INTEGER NOT NULL DEFAULT 0,
  weekly_boundary INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO tracker_system_reset_state (id, daily_boundary, weekly_boundary, updated_at) VALUES (1, 0, 0, 0);
CREATE TABLE IF NOT EXISTS character_activity_meta (id INTEGER PRIMARY KEY CHECK (id = 1), tracking_started_at INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO character_activity_meta (id, tracking_started_at) VALUES (1, CAST(strftime('%s','now') AS INTEGER) * 1000);

CREATE TABLE IF NOT EXISTS tracker_storage_changes (
  change_type TEXT NOT NULL CHECK (change_type IN ('cell', 'timing', 'full', 'feed')),
  character_key TEXT NOT NULL DEFAULT '',
  task_key TEXT NOT NULL DEFAULT '',
  week_key TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL,
  PRIMARY KEY (change_type, character_key, task_key, week_key)
);
CREATE INDEX IF NOT EXISTS idx_tracker_storage_changes_type_revision ON tracker_storage_changes(change_type, revision);

CREATE TABLE IF NOT EXISTS tracker_storage_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  migration_complete INTEGER NOT NULL DEFAULT 0 CHECK (migration_complete IN (0, 1)),
  migration_in_progress INTEGER NOT NULL DEFAULT 0 CHECK (migration_in_progress IN (0, 1)),
  migration_lock_until INTEGER NOT NULL DEFAULT 0,
  migration_lock_token TEXT NOT NULL DEFAULT '',
  schema_version INTEGER NOT NULL DEFAULT 2,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  migration_at INTEGER NOT NULL DEFAULT 0,
  directory_signature TEXT NOT NULL DEFAULT '',
  analytics_tracking_enabled INTEGER NOT NULL DEFAULT 0 CHECK (analytics_tracking_enabled IN (0, 1)),
  analytics_history_cleared_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO tracker_storage_meta (id, migration_complete, migration_in_progress, migration_lock_until, schema_version, revision, updated_at, migration_at)
VALUES (1, 0, 0, 0, 2, 0, 0, 0);
INSERT OR IGNORE INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
SELECT 'full', '', '', '', revision FROM tracker_storage_meta WHERE id = 1;
INSERT OR IGNORE INTO tracker_storage_changes (change_type, character_key, task_key, week_key, revision)
SELECT 'feed', '', '', '', revision FROM tracker_storage_meta WHERE id = 1;

CREATE TABLE IF NOT EXISTS tracker_legacy_backups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  record_json TEXT NOT NULL,
  source_updated_at INTEGER NOT NULL DEFAULT 0,
  backed_up_at INTEGER NOT NULL
);


-- Private one-to-one guild messages. The API also creates this table lazily so no manual migration is required.
CREATE TABLE IF NOT EXISTS guild_messages (
  id TEXT PRIMARY KEY,
  conversation_key TEXT NOT NULL,
  sender_discord_id TEXT NOT NULL,
  recipient_discord_id TEXT NOT NULL,
  sender_member_id TEXT NOT NULL,
  recipient_member_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  read_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_guild_messages_conversation ON guild_messages(conversation_key, created_at);
CREATE INDEX IF NOT EXISTS idx_guild_messages_recipient_unread ON guild_messages(recipient_discord_id, read_at, created_at);
CREATE INDEX IF NOT EXISTS idx_guild_messages_sender ON guild_messages(sender_discord_id, created_at);


-- Compact per-member inbox summaries. Keeps routine unread polling independent of message history size.
CREATE TABLE IF NOT EXISTS guild_conversation_inbox (
  owner_discord_id TEXT NOT NULL,
  conversation_key TEXT NOT NULL,
  peer_discord_id TEXT NOT NULL,
  peer_member_id TEXT NOT NULL,
  last_message_id TEXT NOT NULL,
  last_message_body TEXT NOT NULL,
  last_message_at INTEGER NOT NULL,
  last_message_sender_discord_id TEXT NOT NULL,
  unread_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_discord_id, conversation_key)
);
CREATE INDEX IF NOT EXISTS idx_guild_inbox_owner_recent ON guild_conversation_inbox(owner_discord_id, last_message_at DESC);
CREATE TABLE IF NOT EXISTS guild_message_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  inbox_backfill_done INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO guild_message_meta (id, inbox_backfill_done) VALUES (1, 0);


-- Member bios for public Pantheon profile cards.
CREATE TABLE IF NOT EXISTS guild_member_profiles (
  discord_id TEXT PRIMARY KEY,
  bio TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Guild-wide forum. Photos are resized client-side; animated GIF bytes are stored in bounded chunks to respect D1 row-size limits.
CREATE TABLE IF NOT EXISTS guild_forum_posts (
  id TEXT PRIMARY KEY,
  author_discord_id TEXT NOT NULL,
  author_member_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  image_data TEXT NOT NULL DEFAULT '',
  image_mime TEXT NOT NULL DEFAULT '',
  comments_count INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_recent ON guild_forum_posts(is_deleted, is_pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_category_recent ON guild_forum_posts(category, is_deleted, is_pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_author ON guild_forum_posts(author_discord_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guild_forum_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  author_discord_id TEXT NOT NULL,
  author_member_id TEXT NOT NULL,
  parent_comment_id TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  image_data TEXT NOT NULL DEFAULT '',
  image_mime TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_guild_forum_comments_post ON guild_forum_comments(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_guild_forum_comments_author ON guild_forum_comments(author_discord_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guild_forum_attachment_chunks (
  attachment_kind TEXT NOT NULL CHECK (attachment_kind IN ('post','comment')),
  attachment_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_data BLOB NOT NULL,
  PRIMARY KEY (attachment_kind, attachment_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_guild_forum_attachment_chunks_lookup ON guild_forum_attachment_chunks(attachment_kind, attachment_id, chunk_index);
