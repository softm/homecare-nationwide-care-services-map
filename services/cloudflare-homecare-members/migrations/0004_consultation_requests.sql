-- Consultation PII remains private; account deletion removes linked requests.
CREATE TABLE consultation_requests (
 id TEXT PRIMARY KEY,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 receipt_hash TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 payload TEXT NOT NULL,
 consent_version TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 notification_status TEXT NOT NULL DEFAULT 'pending' CHECK(notification_status IN ('pending','sending','reported_sent','failed','unknown')),
 notification_attempts INTEGER NOT NULL DEFAULT 0,
 notification_updated_at INTEGER NOT NULL
);
CREATE INDEX consultation_requests_created ON consultation_requests(created_at);
CREATE INDEX consultation_requests_expiry ON consultation_requests(expires_at);
