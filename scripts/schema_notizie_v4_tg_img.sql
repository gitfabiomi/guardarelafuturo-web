-- Migrazione notizie v4: locandina temporanea su R2 per post Telegram (alertparghelia)
ALTER TABLE notizie ADD COLUMN immagine_url TEXT;
