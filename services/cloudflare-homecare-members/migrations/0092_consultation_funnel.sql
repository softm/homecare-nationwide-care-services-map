-- A random form opening is distinct from a receipt or user credential.
CREATE TABLE consultation_attempts (
 attempt_id TEXT PRIMARY KEY,
 placement TEXT NOT NULL,
 institution_type TEXT NOT NULL,
 province TEXT NOT NULL,
 opened_at INTEGER NOT NULL,
 request_id TEXT UNIQUE REFERENCES consultation_requests(id) ON DELETE CASCADE,
 submitted_at INTEGER,
 completed_at INTEGER
);
CREATE INDEX consultation_attempts_open ON consultation_attempts(opened_at);
CREATE TRIGGER consultation_first_completion AFTER UPDATE OF status ON consultation_inbox
WHEN NEW.status='completed'
BEGIN
 UPDATE consultation_attempts SET completed_at=NEW.updated_at
 WHERE request_id=NEW.request_id AND completed_at IS NULL;
END;
