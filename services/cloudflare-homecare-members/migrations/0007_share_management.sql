-- Additional hashed tokens preserve original share URLs and inherit parent expiry/revocation.
CREATE TABLE share_activity_tokens (
 token_hash TEXT PRIMARY KEY,
 share_id TEXT NOT NULL REFERENCES share_activity(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL
);
CREATE INDEX share_activity_tokens_parent ON share_activity_tokens(share_id);

-- Legacy aliases are tied to the original row, including deletion and expiry.
CREATE TABLE legacy_share_tokens (
 token_hash TEXT PRIMARY KEY,
 share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL
);
CREATE INDEX legacy_share_tokens_parent ON legacy_share_tokens(share_id);

ALTER TABLE shares ADD COLUMN revoked_at INTEGER;
ALTER TABLE shares ADD COLUMN retained_title TEXT;
