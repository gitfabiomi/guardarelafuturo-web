-- Migrazione post: classificazione AI automatica (ufficio_competente e urgenza)
ALTER TABLE post ADD COLUMN ufficio_competente TEXT DEFAULT 'Altro';
ALTER TABLE post ADD COLUMN urgenza TEXT DEFAULT 'media';
