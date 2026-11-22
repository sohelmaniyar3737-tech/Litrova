ALTER TABLE character_extraction_jobs
ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;