CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  agent TEXT NOT NULL,
  cwd TEXT NOT NULL,
  created REAL NOT NULL,
  updated_at REAL NOT NULL,
  title TEXT,
  provider_session_id TEXT,
  launched_at REAL
);
