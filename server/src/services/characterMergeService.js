
import { pool } from '../config/db.js';

function cleanText(value, maxLength = 5000) {
  return typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : '';
}

function normalizeName(value) {
  return cleanText(value, 200).toLowerCase().replace(/\s+/g, ' ');
}

function uniqueStrings(values = []) {
  if (!Array.isArray(values)) return [];

  return [...new Set(
    values
      .filter((value) => typeof value === 'string')
      .map((value) => cleanText(value, 500))
      .filter(Boolean)
  )];
}

function validPage(value) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : null;
}

function validConfidence(value) {
  const confidence = Number(value);
  if (!Number.isFinite(confidence)) return null;

  return Math.max(0, Math.min(1, confidence));
}

function mergePersonality(existing = {}, incoming = {}) {
  const oldData = existing && typeof existing === 'object' ? existing : {};
  const newData = incoming && typeof incoming === 'object' ? incoming : {};

  return { ...oldData, ...newData };
}

function resolvePageMin(a, b) {
  const values = [a, b].filter(Number.isInteger);
  return values.length ? Math.min(...values) : null;
}

function resolvePageMax(a, b) {
  const values = [a, b].filter(Number.isInteger);
  return values.length ? Math.max(...values) : null;
}

// Find an existing character by canonical name or known aliases.
async function findExistingCharacter(client, bookId, names) {
  const normalizedNames = [...new Set(
    names.map(normalizeName).filter(Boolean)
  )];

  if (!normalizedNames.length) return null;

  const result = await client.query(
    `SELECT *
       FROM characters
      WHERE book_id = $1
        AND (
          LOWER(canonical_name) = ANY($2::text[])
          OR EXISTS (
            SELECT 1
              FROM unnest(aliases) AS alias
             WHERE LOWER(alias) = ANY($2::text[])
          )
        )
      LIMIT 1`,
    [bookId, normalizedNames]
  );

  return result.rows[0] || null;
}

// Create or update a character profile.
async function upsertCharacter(client, bookId, candidate) {
  const canonicalName = cleanText(candidate.canonical_name, 200);

  if (!canonicalName) return null;

  const incomingAliases = uniqueStrings(candidate.aliases);
  const identityNames = [canonicalName, ...incomingAliases];

  const existing = await findExistingCharacter(
    client,
    bookId,
    identityNames
  );

  const personality = mergePersonality(
    existing?.personality,
    candidate.personality
  );

  const aliases = uniqueStrings([
    ...(existing?.aliases || []),
    ...incomingAliases,
    ...(existing && normalizeName(existing.canonical_name) !== normalizeName(canonicalName)
      ? [canonicalName]
      : [])
  ]).filter(
    (alias) => normalizeName(alias) !== normalizeName(existing?.canonical_name || canonicalName)
  );

  const motivations = uniqueStrings([
    ...(existing?.motivations || []),
    ...(candidate.motivations || [])
  ]);

  const beliefs = uniqueStrings([
    ...(existing?.beliefs || []),
    ...(candidate.beliefs || [])
  ]);

  if (existing) {
    const result = await client.query(
      `UPDATE characters
          SET aliases = $1,
              role = COALESCE(NULLIF($2, ''), role),
              summary = COALESCE(NULLIF($3, ''), summary),
              personality = $4::jsonb,
              motivations = $5,
              beliefs = $6,
              character_arc = COALESCE(NULLIF($7, ''), character_arc),
              first_page = $8,
              last_page = $9,
              updated_at = NOW()
        WHERE id = $10
        RETURNING id, canonical_name`,
      [
        aliases,
        cleanText(candidate.role, 200),
        cleanText(candidate.summary),
        JSON.stringify(personality),
        motivations,
        beliefs,
        cleanText(candidate.character_arc),
        resolvePageMin(existing.first_page, validPage(candidate.first_page)),
        resolvePageMax(existing.last_page, validPage(candidate.last_page)),
        existing.id
      ]
    );

    return result.rows[0];
  }

  const result = await client.query(
    `INSERT INTO characters (
       book_id,
       canonical_name,
       aliases,
       role,
       summary,
       personality,
       motivations,
       beliefs,
       character_arc,
       first_page,
       last_page
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)
     RETURNING id, canonical_name`,
    [
      bookId,
      canonicalName,
      aliases,
      cleanText(candidate.role, 200) || null,
      cleanText(candidate.summary) || null,
      JSON.stringify(personality),
      motivations,
      beliefs,
      cleanText(candidate.character_arc) || null,
      validPage(candidate.first_page),
      validPage(candidate.last_page)
    ]
  );

  return result.rows[0];
}

// Save supporting passages without duplicating existing evidence.
async function saveEvidence(client, characterId, evidence, validChunkIds) {
  if (!Array.isArray(evidence)) return 0;

  let saved = 0;

  for (const item of evidence) {
    const chunkId = Number(item.chunk_id);

    if (!Number.isSafeInteger(chunkId) || !validChunkIds.has(chunkId)) {
      continue;
    }

    const evidenceText = cleanText(item.evidence_text, 2000);
    if (!evidenceText) continue;

    const evidenceType = cleanText(item.evidence_type, 100) || 'general';

    const exists = await client.query(
      `SELECT id
         FROM character_evidence
        WHERE character_id = $1
          AND chunk_id = $2
          AND evidence_type = $3
          AND evidence_text = $4
        LIMIT 1`,
      [characterId, chunkId, evidenceType, evidenceText]
    );

    if (exists.rowCount) continue;

    await client.query(
      `INSERT INTO character_evidence (
         character_id,
         chunk_id,
         page_start,
         page_end,
         evidence_type,
         evidence_text,
         confidence
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        characterId,
        chunkId,
        validPage(item.page_start),
        validPage(item.page_end),
        evidenceType,
        evidenceText,
        validConfidence(item.confidence)
      ]
    );

    saved += 1;
  }

  return saved;
}

export async function saveExtractedCharacters(bookId, extractedCharacters) {
  if (!Array.isArray(extractedCharacters)) {
    throw new Error('Extracted characters must be an array.');
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Prevent simultaneous character merges for the same book.
    await client.query(
      'SELECT id FROM books WHERE id = $1 FOR UPDATE',
      [bookId]
    );

    const bookCheck = await client.query(
      `SELECT id FROM books WHERE id = $1 AND status = 'ready'`,
      [bookId]
    );

    if (!bookCheck.rowCount) {
      throw new Error('Book not found or not ready.');
    }

    const chunkResult = await client.query(
      'SELECT id FROM chunks WHERE book_id = $1',
      [bookId]
    );

    const validChunkIds = new Set(
      chunkResult.rows.map((row) => Number(row.id))
    );

    const characterMap = new Map();
    let evidenceSaved = 0;
    let created = 0;
    let updated = 0;

    // First pass: save all character profiles and evidence.
    for (const candidate of extractedCharacters) {
      const existingBeforeUpsert = await findExistingCharacter(
  client,
  bookId,
  [
    candidate.canonical_name,
    ...(candidate.aliases || [])
  ]
);

const character = await upsertCharacter(
  client,
  bookId,
  candidate
);

if (!character) continue;

      // The profile is available by its canonical name and aliases.
      const names = [
        character.canonical_name,
        ...(candidate.aliases || []),
        candidate.canonical_name
      ];

      for (const name of names) {
        const key = normalizeName(name);
        if (key) characterMap.set(key, character.id);
      }

      // Count evidence independently of profile creation.
      evidenceSaved += await saveEvidence(
        client,
        character.id,
        candidate.evidence,
        validChunkIds
      );

      // Counters are informational; profiles are merged by identity.
      if (existingBeforeUpsert) updated += 1;
else created += 1;
    }

    // Second pass: resolve relationships after all profiles exist.
    let relationshipsSaved = 0;

    for (const candidate of extractedCharacters) {
      const sourceNames = [
        candidate.canonical_name,
        ...(candidate.aliases || [])
      ];

      const sourceId = sourceNames
        .map((name) => characterMap.get(normalizeName(name)))
        .find(Boolean);

      if (!sourceId || !Array.isArray(candidate.relationships)) {
        continue;
      }

      for (const relationship of candidate.relationships) {
        const targetId = characterMap.get(
          normalizeName(relationship.target_name)
        );

        if (!targetId || targetId === sourceId) continue;

        const relationshipType = cleanText(
          relationship.relationship_type,
          100
        );

        if (!relationshipType) continue;

        const chunkId = Number(relationship.evidence_chunk_id);

        const validRelationshipChunk =
          Number.isSafeInteger(chunkId) && validChunkIds.has(chunkId)
            ? chunkId
            : null;

        await client.query(
          `INSERT INTO character_relationships (
             book_id,
             source_character_id,
             target_character_id,
             relationship_type,
             description,
             evidence_chunk_id,
             page_start,
             page_end,
             confidence
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (
             source_character_id,
             target_character_id,
             relationship_type
           )
           DO UPDATE SET
             description = COALESCE(
               NULLIF(EXCLUDED.description, ''),
               character_relationships.description
             ),
             evidence_chunk_id = COALESCE(
               EXCLUDED.evidence_chunk_id,
               character_relationships.evidence_chunk_id
             ),
             page_start = COALESCE(
               EXCLUDED.page_start,
               character_relationships.page_start
             ),
             page_end = COALESCE(
               EXCLUDED.page_end,
               character_relationships.page_end
             ),
             confidence = COALESCE(
               EXCLUDED.confidence,
               character_relationships.confidence
             )`,
          [
            bookId,
            sourceId,
            targetId,
            relationshipType,
            cleanText(relationship.description),
            validRelationshipChunk,
            validPage(relationship.page_start),
            validPage(relationship.page_end),
            validConfidence(relationship.confidence)
          ]
        );

        relationshipsSaved += 1;
      }
    }

    await client.query('COMMIT');

    return {
      bookId,
      charactersProcessed: extractedCharacters.length,
      profilesCreated: created,
      profilesUpdated: updated,
      evidenceSaved,
      relationshipsSaved
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
