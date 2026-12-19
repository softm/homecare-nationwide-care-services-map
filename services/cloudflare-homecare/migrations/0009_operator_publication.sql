ALTER TABLE institutions ADD COLUMN publication_source TEXT NOT NULL DEFAULT 'institution' CHECK (publication_source IN ('institution','operator'));
ALTER TABLE institutions ADD COLUMN publication_actor_user_id TEXT;
