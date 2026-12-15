-- Additional hashed tokens preserve original share URLs and inherit parent expiry/revocation.
CREATE TABLE share_activity_tokens (
 token_hash TEXT PRIMARY KEY,
 share_id TEXT NOT NULL REFERENCES share_activity(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL
);
CREATE INDEX share_activity_tokens_parent ON share_activity_tokens(share_id);
