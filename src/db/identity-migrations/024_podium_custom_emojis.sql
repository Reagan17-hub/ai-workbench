-- User-uploaded custom animated emojis shared across the team (max 5 per user)
CREATE TABLE IF NOT EXISTS podium_custom_emojis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_label_snapshot TEXT NOT NULL,
  label TEXT NOT NULL,
  format TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_podium_custom_emojis_owner
  ON podium_custom_emojis(owner_user_id, created_at DESC);
