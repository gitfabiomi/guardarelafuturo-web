-- Migrazione notizie v3: deduplicazione per canale pubblico Telegram (alertparghelia)
ALTER TABLE notizie ADD COLUMN source_tg_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notizie_source_tg_id
  ON notizie(source_tg_id)
  WHERE source_tg_id IS NOT NULL;
