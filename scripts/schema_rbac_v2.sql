-- Migrazione RBAC v2: colonna email su admin_users + tabella password_reset_tokens
-- Eseguire prima: ALTER TABLE admin_users ADD COLUMN email TEXT; (se assente)

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_email_unique
  ON admin_users(email)
  WHERE email IS NOT NULL AND email <> '';

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON password_reset_tokens(user_id);
