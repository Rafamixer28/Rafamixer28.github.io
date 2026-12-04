CREATE TABLE IF NOT EXISTS catalog_options (
  kind TEXT NOT NULL,
  scope_key TEXT NOT NULL DEFAULT '',
  scope_label TEXT NOT NULL DEFAULT '',
  value_key TEXT NOT NULL,
  value TEXT NOT NULL,
  alias TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kind, scope_key, value_key)
);

CREATE INDEX IF NOT EXISTS catalog_options_by_kind
  ON catalog_options (kind, value COLLATE NOCASE);
