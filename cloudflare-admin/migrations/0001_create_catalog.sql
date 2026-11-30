CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY NOT NULL,
  match_key TEXT NOT NULL UNIQUE,
  marca TEXT NOT NULL,
  produto TEXT NOT NULL,
  linha TEXT NOT NULL,
  fragrancia TEXT NOT NULL DEFAULT '',
  extra TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT '',
  quantidade TEXT NOT NULL DEFAULT '',
  unidades REAL NOT NULL DEFAULT 0 CHECK (unidades >= 0),
  validade_min TEXT NOT NULL DEFAULT '',
  validade_max TEXT NOT NULL DEFAULT '',
  imagem_path TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS catalog_items_available
  ON catalog_items (unidades, marca, produto);
CREATE INDEX IF NOT EXISTS catalog_items_group
  ON catalog_items (marca, produto, linha);
