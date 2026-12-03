ALTER TABLE catalog_items ADD COLUMN apelido TEXT NOT NULL DEFAULT '';

UPDATE catalog_items
SET imagem_path = ''
WHERE imagem_path <> '';
