-- Migrazione v2 per kb_chunks (Cloudflare D1 / SQLite)
-- Compatibile con i trigger FTS5 esistenti: kb_chunks_ai, kb_chunks_ad, kb_chunks_au.
-- Nota: SQLite non supporta "ALTER TABLE ... ADD COLUMN IF NOT EXISTS".
-- Per l'esecuzione idempotente automatica usare scripts/kb-sync/sync_drive_to_d1.py
-- o scripts/kb-sync/build_kb_markdown.py --upload-d1 (controllano PRAGMA table_info(kb_chunks)).
--
-- Se le colonne non esistono ancora, eseguire una sola volta:
--   ALTER TABLE kb_chunks ADD COLUMN drive_file_id TEXT DEFAULT '';
--   ALTER TABLE kb_chunks ADD COLUMN tipo_atto TEXT DEFAULT '';
--   ALTER TABLE kb_chunks ADD COLUMN data_atto TEXT DEFAULT '';
--   ALTER TABLE kb_chunks ADD COLUMN ufficio TEXT DEFAULT '';
--   ALTER TABLE kb_chunks ADD COLUMN protocollo TEXT DEFAULT '';
--   ALTER TABLE kb_chunks ADD COLUMN sha256 TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc_slug ON kb_chunks (doc_slug);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_sha256 ON kb_chunks (sha256);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_drive_file_id ON kb_chunks (drive_file_id);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_data_atto ON kb_chunks (data_atto);
