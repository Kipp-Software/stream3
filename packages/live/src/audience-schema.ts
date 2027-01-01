/** Ordinals advance on accepted samples only. One (platform, broadcaster) can
 * have one open stream. Closing it freezes all its intervals in one write. */
export const audienceSchemaSql = [
  `CREATE TABLE IF NOT EXISTS audience_channels(
    platform TEXT NOT NULL, account_id TEXT NOT NULL,
    enabled INTEGER NOT NULL, ordinal INTEGER NOT NULL DEFAULT 0,
    last_sample_at INTEGER, last_error TEXT, observed_at INTEGER, generation INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(platform,account_id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS audience_streams(
    id INTEGER PRIMARY KEY, platform TEXT NOT NULL,account_id TEXT NOT NULL,stream_id TEXT NOT NULL,
    first_live_at INTEGER NOT NULL,last_live_at INTEGER NOT NULL,ended_at INTEGER,
    last_sample_at INTEGER, ordinal INTEGER NOT NULL,
    UNIQUE(platform,account_id,stream_id),
    FOREIGN KEY(platform,account_id) REFERENCES audience_channels(platform,account_id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS audience_current_stream ON audience_streams(platform,account_id) WHERE ended_at IS NULL`,
  `CREATE TABLE IF NOT EXISTS audience_viewers(
    id INTEGER PRIMARY KEY, platform TEXT NOT NULL, account_id TEXT NOT NULL,user_id TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0, streams_attended INTEGER NOT NULL DEFAULT 0,
    first_seen_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,first_chat_at INTEGER,last_chat_at INTEGER,
    UNIQUE(platform,account_id,user_id),
    FOREIGN KEY(platform,account_id) REFERENCES audience_channels(platform,account_id))`,
  `CREATE INDEX IF NOT EXISTS audience_viewers_channel ON audience_viewers(platform,account_id,id)`,
  `CREATE TABLE IF NOT EXISTS audience_attendance(
    stream INTEGER NOT NULL REFERENCES audience_streams(id), viewer INTEGER NOT NULL REFERENCES audience_viewers(id),
    first_seen_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,first_chat_at INTEGER,last_chat_at INTEGER,
    messages INTEGER NOT NULL DEFAULT 0, watch_minutes INTEGER NOT NULL DEFAULT 0, joined INTEGER,
    PRIMARY KEY(stream,viewer)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS audience_attendance_viewer ON audience_attendance(viewer,stream)`,
  `CREATE INDEX IF NOT EXISTS audience_present ON audience_attendance(stream,viewer) WHERE joined IS NOT NULL`,
  // Indexed prefix sums enable policy changes without scanning viewers or copying historical balances.
  `CREATE TABLE IF NOT EXISTS audience_ranges(
    viewer INTEGER NOT NULL REFERENCES audience_viewers(id),joined INTEGER NOT NULL,
    stream INTEGER NOT NULL REFERENCES audience_streams(id),prior INTEGER NOT NULL,through INTEGER,
    PRIMARY KEY(viewer,joined)) WITHOUT ROWID`,
];
