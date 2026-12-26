-- Anonymous 30-minute campaign visits. No member identifiers or URL strings.
CREATE TABLE social_visits (
 visit_id TEXT PRIMARY KEY,
 code TEXT NOT NULL,
 started INTEGER NOT NULL
);
CREATE INDEX social_visits_started ON social_visits(started);
CREATE TABLE social_attempts (
 attempt_id TEXT PRIMARY KEY REFERENCES consultation_attempts(attempt_id) ON DELETE CASCADE,
 visit_id TEXT NOT NULL REFERENCES social_visits(visit_id) ON DELETE CASCADE
);
CREATE INDEX social_attempts_visit ON social_attempts(visit_id);
