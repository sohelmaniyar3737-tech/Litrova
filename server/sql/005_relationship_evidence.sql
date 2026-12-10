
BEGIN;

CREATE TABLE IF NOT EXISTS character_relationship_evidence (
  id BIGSERIAL PRIMARY KEY,

  relationship_id UUID NOT NULL
    REFERENCES character_relationships(id)
    ON DELETE CASCADE,

  evidence_chunk_id BIGINT
    REFERENCES chunks(id)
    ON DELETE SET NULL,

  page_start INTEGER,
  page_end INTEGER,
  evidence_text TEXT NOT NULL,
  evidence_source TEXT NOT NULL DEFAULT 'recovered',
  confidence NUMERIC(4,3),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS relationship_evidence_unique
ON character_relationship_evidence (
  relationship_id,
  evidence_chunk_id,
  evidence_text
)
WHERE evidence_chunk_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS relationship_evidence_without_chunk_unique
ON character_relationship_evidence (
  relationship_id,
  evidence_text
)
WHERE evidence_chunk_id IS NULL;

CREATE INDEX IF NOT EXISTS relationship_evidence_relationship_idx
ON character_relationship_evidence(relationship_id);

INSERT INTO character_relationship_evidence (
  relationship_id,
  evidence_chunk_id,
  page_start,
  page_end,
  evidence_text,
  evidence_source,
  confidence
)
SELECT
  id,
  evidence_chunk_id,
  page_start,
  page_end,
  COALESCE(
    NULLIF(TRIM(description), ''),
    '[Legacy relationship record; original passage text unavailable]'
  ),
  'legacy_relationship_description',
  confidence
FROM character_relationships
ON CONFLICT DO NOTHING;

COMMIT;
