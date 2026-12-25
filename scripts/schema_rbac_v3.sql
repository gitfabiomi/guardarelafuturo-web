-- Migrazione RBAC v3: session_version su admin_users per revoca immediata delle sessioni
-- Eseguire su D1: ALTER TABLE admin_users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1; (se assente)
ALTER TABLE admin_users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
