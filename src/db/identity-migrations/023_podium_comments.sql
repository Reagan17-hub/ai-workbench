-- Comments left on the #1 ranked member of a team leaderboard bucket
CREATE TABLE IF NOT EXISTS podium_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL,
  range_start TEXT NOT NULL,
  range_end TEXT NOT NULL,
  metric TEXT NOT NULL,
  target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_label_snapshot TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  emojis_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_podium_comments_scope
  ON podium_comments(period, range_start, range_end, metric, target_user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_podium_comments_author_rate
  ON podium_comments(author_user_id, created_at DESC);
