
-- 003_character_intelligence.sql

CREATE TABLE IF NOT EXISTS character_extraction_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL UNIQUE
    REFERENCES books(id) ON DELETE CASCADE,

  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'completed', 'failed')),

  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,

  canonical_name TEXT NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  role TEXT,
  summary TEXT,

  personality JSONB NOT NULL DEFAULT '{}'::jsonb,
  motivations TEXT[] NOT NULL DEFAULT '{}',
  beliefs TEXT[] NOT NULL DEFAULT '{}',
  character_arc TEXT,

  first_page INTEGER,
  last_page INTEGER,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS characters_book_name_unique
  ON characters (book_id, LOWER(canonical_name));

CREATE INDEX IF NOT EXISTS characters_book_idx
  ON characters(book_id);

CREATE TABLE IF NOT EXISTS character_evidence (
  id BIGSERIAL PRIMARY KEY,
  character_id UUID NOT NULL
    REFERENCES characters(id) ON DELETE CASCADE,
  chunk_id BIGINT REFERENCES chunks(id) ON DELETE SET NULL,

  page_start INTEGER,
  page_end INTEGER,
  evidence_type TEXT NOT NULL,
  evidence_text TEXT NOT NULL,
  confidence NUMERIC(4,3),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS character_evidence_character_idx
  ON character_evidence(character_id);

CREATE TABLE IF NOT EXISTS character_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,

  source_character_id UUID NOT NULL
    REFERENCES characters(id) ON DELETE CASCADE,
  target_character_id UUID NOT NULL
    REFERENCES characters(id) ON DELETE CASCADE,

  relationship_type TEXT NOT NULL,
  description TEXT,
  evidence_chunk_id BIGINT REFERENCES chunks(id) ON DELETE SET NULL,
  page_start INTEGER,
  page_end INTEGER,
  confidence NUMERIC(4,3),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CHECK (source_character_id <> target_character_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS character_relationship_unique
  ON character_relationships (
    source_character_id,
    target_character_id,
    relationship_type
  );

CREATE INDEX IF NOT EXISTS character_relationship_book_idx
  ON character_relationships(book_id);

ALTER TABLE character_extraction_jobs
ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;