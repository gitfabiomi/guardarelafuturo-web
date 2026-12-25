-- Migrazione notizie v2: scadenza automatica atti (15 giorni) e deduplicazione per drive_file_id
ALTER TABLE notizie ADD COLUMN expires_at TEXT;
ALTER TABLE notizie ADD COLUMN source_drive_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notizie_source_drive_id
  ON notizie(source_drive_id)
  WHERE source_drive_id IS NOT NULL;
