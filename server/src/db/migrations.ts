// Append-only list of schema versions. Each version is a list of statements that
// run together in one write batch. Statements use IF NOT EXISTS so that two
// serverless instances starting at the same moment can both run them safely.
export const migrations: string[][] = [
  // 1: accounts, wishlist, alerts, review summaries, player snapshots
  [
    `CREATE TABLE IF NOT EXISTS users (
      id                    INTEGER PRIMARY KEY,
      email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash         TEXT NOT NULL,
      display_name          TEXT NOT NULL,
      notify_on_sale        INTEGER NOT NULL DEFAULT 1,
      discord_user_id       TEXT,
      discord_username      TEXT,
      discord_dm_channel_id TEXT,
      discord_webhook_url   TEXT,
      created_at            INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
    // notified_price_cents is the sale price this user was last alerted about. It is
    // NULL while the game is not on sale, so the next sale always triggers an alert.
    `CREATE TABLE IF NOT EXISTS wishlist (
      user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      appid                INTEGER NOT NULL,
      added_at             INTEGER NOT NULL,
      notified_price_cents INTEGER,
      PRIMARY KEY (user_id, appid)
    )`,
    `CREATE INDEX IF NOT EXISTS wishlist_appid ON wishlist(appid)`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      appid      INTEGER NOT NULL,
      message    TEXT NOT NULL,
      delivered  INTEGER NOT NULL,
      error      TEXT,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS review_summaries (
      appid      INTEGER PRIMARY KEY,
      payload    TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    // hour is unix ms floored to the hour.
    `CREATE TABLE IF NOT EXISTS player_snapshots (
      appid   INTEGER NOT NULL,
      hour    INTEGER NOT NULL,
      players INTEGER NOT NULL,
      PRIMARY KEY (appid, hour)
    )`,
  ],
  // 2: daily price history. day is unix ms floored to midnight UTC, and each row
  // holds the lowest price seen that day.
  [
    `CREATE TABLE IF NOT EXISTS price_snapshots (
      appid            INTEGER NOT NULL,
      day              INTEGER NOT NULL,
      final_cents      INTEGER NOT NULL,
      initial_cents    INTEGER NOT NULL,
      discount_percent INTEGER NOT NULL,
      PRIMARY KEY (appid, day)
    )`,
  ],
  // 3: rate-limit counters shared by every server instance
  [
    `CREATE TABLE IF NOT EXISTS rate_limits (
      key      TEXT PRIMARY KEY,
      hits     INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS price_snapshots_day ON price_snapshots(day)`,
  ],
];
