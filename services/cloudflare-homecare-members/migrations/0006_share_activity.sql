-- Public link activity and private guest notes have separate ownership and retention.
CREATE TABLE share_activity (
 id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, guest_hash TEXT,
 kind TEXT NOT NULL CHECK(kind IN ('detail','basket','family')),
 title TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', payload TEXT,
 token_hash TEXT UNIQUE, delivery TEXT NOT NULL DEFAULT 'prepared',
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER,
 CHECK ((user_id IS NOT NULL AND guest_hash IS NULL) OR (user_id IS NULL AND guest_hash IS NOT NULL))
);
CREATE INDEX share_activity_owner ON share_activity(user_id,guest_hash,created_at);
CREATE TABLE share_visits (
 share_id TEXT NOT NULL REFERENCES share_activity(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL, visitor_hash TEXT NOT NULL, visited_at INTEGER NOT NULL,
 PRIMARY KEY(share_id,event_id)
);
CREATE TABLE guest_records (
 owner_hash TEXT PRIMARY KEY, payload TEXT NOT NULL, revision INTEGER NOT NULL,
 updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
