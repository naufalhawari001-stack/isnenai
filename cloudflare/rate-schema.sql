CREATE TABLE IF NOT EXISTS isnen_rate_limits (
 scope TEXT PRIMARY KEY CHECK (scope IN ('gemini','classic')),
 day TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total >= 1),
 last_ms INTEGER NOT NULL,
 clients TEXT NOT NULL CHECK(json_valid(clients))
) WITHOUT ROWID;
