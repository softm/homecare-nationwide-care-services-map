CREATE TABLE member_emails (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 verified_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE TABLE email_challenges (
 id TEXT PRIMARY KEY,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 username TEXT,
 email TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('signup','enroll','reset')),
 code_hash TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 consumed_at INTEGER,
 credential_snapshot TEXT
);
CREATE INDEX email_challenges_expiry ON email_challenges(expires_at);
CREATE INDEX email_challenges_target ON email_challenges(purpose,email,created_at);
