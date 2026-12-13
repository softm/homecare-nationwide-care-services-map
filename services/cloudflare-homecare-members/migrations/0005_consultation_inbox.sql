-- Only new requests with institution-sharing consent enter this inbox.
CREATE TABLE consultation_inbox (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id TEXT NOT NULL UNIQUE REFERENCES consultation_requests(id) ON DELETE CASCADE,
 institution_id TEXT NOT NULL,
 consent_version TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','read','in_progress','completed')),
 updated_at INTEGER NOT NULL
);
CREATE INDEX consultation_inbox_institution ON consultation_inbox(institution_id,seq);
CREATE TABLE consultation_receivers (
 institution_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 phone TEXT NOT NULL DEFAULT '',
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(institution_id,user_id)
);
