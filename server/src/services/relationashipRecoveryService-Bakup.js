
import { pool } from '../config/db.js';
import { requestJson } from './characterExtractionService.js';

const MAX_CHUNK_CONTEXT_CHARS = 900;
const MAX_RELATIONSHIPS = 40;
const MAX_COMPLETION_TOKENS = 1200;
const RELATIONSHIP_BATCH_SIZE = 4;

function cleanText(value, limit = 500) {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, limit)
    : '';
}

function normalizeName(value) {
  return cleanText(value, 180)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function safePage(value) {
  const page = Number(value);

  return Number.isInteger(page) && page > 0
    ? page
    : null;
}

function safeConfidence(value) {
  const confidence = Number(value);

  return Number.isFinite(confidence)
    ? Math.max(0, Math.min(1, confidence))
    : 0.5;
}

function buildCharacterLookup(characters) {
  const lookup = new Map();

  for (const character of characters) {
    const names = [
      character.canonical_name,
      ...(Array.isArray(character.aliases) ? character.aliases : [])
    ];

    for (const name of names) {
      const key = normalizeName(name);

      if (!key) continue;

      if (!lookup.has(key)) {
        lookup.set(key, character);
      } else if (lookup.get(key)?.id !== character.id) {
        // Ambiguous aliases must never resolve to the wrong character.
        lookup.set(key, null);
      }
    }
  }

  return lookup;
}

export async function recoverRelationshipsForBook(bookId) {
  if (!bookId) {
    throw new Error('A valid book ID is required.');
  }

  // Stage 1: Load the existing book.
  const bookResult = await pool.query(
    `SELECT id, title
       FROM books
      WHERE id = $1 AND status = 'ready'`,
    [bookId]
  );

  if (!bookResult.rowCount) {
    throw new Error('Book not found or book is not ready.');
  }

  const book = bookResult.rows[0];

  // Stage 2: Load existing characters. Do not recreate profiles.
  const characterResult = await pool.query(
    `SELECT id, canonical_name, aliases, role, summary
       FROM characters
      WHERE book_id = $1
      ORDER BY canonical_name`,
    [bookId]
  );

  const characters = characterResult.rows;

  if (characters.length < 2) {
    throw new Error(
      'At least two existing characters are required for relationship recovery.'
    );
  }

  // Stage 3: Load only evidence already saved for these characters.
  const evidenceResult = await pool.query(
    `SELECT
       e.character_id,
       e.chunk_id,
       e.page_start,
       e.page_end,
       e.evidence_type,
       e.evidence_text,
       e.confidence,
       ch.content AS chunk_content
     FROM character_evidence e
     JOIN characters c
       ON c.id = e.character_id
     JOIN chunks ch
  ON ch.id = e.chunk_id
 AND ch.book_id = c.book_id
     WHERE c.book_id = $1
       AND e.chunk_id IS NOT NULL
     ORDER BY e.page_start ASC, e.id ASC`,
    [bookId]
  );

  const evidenceRows = evidenceResult.rows;

  if (!evidenceRows.length) {
    throw new Error(
      'No existing character evidence with valid chunk references was found.'
    );
  }

  // Stage 4: Build unique evidence chunks and character evidence.
  const allowedChunkIds = new Set();
  const chunkMap = new Map();
  const characterEvidence = new Map();

  for (const row of evidenceRows) {
    const chunkId = String(row.chunk_id);

    allowedChunkIds.add(chunkId);

    if (!chunkMap.has(chunkId)) {
      chunkMap.set(chunkId, {
        chunk_id: chunkId,
        page_start: safePage(row.page_start),
        page_end: safePage(row.page_end),
        content: cleanText(
          row.chunk_content,
          MAX_CHUNK_CONTEXT_CHARS
        )
      });
    }

    if (!characterEvidence.has(row.character_id)) {
      characterEvidence.set(row.character_id, []);
    }

    characterEvidence.get(row.character_id).push({
      chunk_id: chunkId,
      page_start: safePage(row.page_start),
      page_end: safePage(row.page_end),
      evidence_type: cleanText(row.evidence_type, 80),
      evidence_text: cleanText(row.evidence_text, 500)
    });
  }

  const context = {
    book_title: book.title,

    characters: characters.map(character => ({
      canonical_name: character.canonical_name,
      aliases: character.aliases || [],
      role: character.role || '',
      summary: character.summary || '',
      evidence: characterEvidence.get(character.id) || []
    })),

    evidence_chunks: [...chunkMap.values()]
  };

  console.log(
    `[Relationship Recovery] Book: ${book.title}`
  );

  console.log(
    `[Relationship Recovery] Characters: ${characters.length}, ` +
    `evidence records: ${evidenceRows.length}, ` +
    `unique chunks: ${chunkMap.size}`
  );

  
  // Stage 5: Recover relationships in small batches.
  const characterLookup = buildCharacterLookup(characters);
  const allChunks = [...chunkMap.values()];

  const validatedRelationships = [];
  const seen = new Set();

  const systemPrompt = `
You are an expert literary relationship analyst.

Identify relationships ONLY between the supplied existing characters.

Use exclusively the supplied character profiles, saved evidence
and supplied book chunk excerpts.

Rules:
- Never invent characters.
- Never invent relationships.
- Never infer relationships without supporting evidence.
- Do not create self-relationships.
- Use only supplied chunk IDs.
- Every relationship must be supported by its cited chunk.
- Relationship direction must be meaningful.
- Prefer explicit evidence over speculation.
- Keep descriptions concise and factual.
- Do not duplicate relationships.
- Confidence must be between 0 and 1.
- If evidence is insufficient, return an empty array.

Return exactly this JSON structure:

{
  "relationships": [
    {
      "source_name": "Existing character name",
      "target_name": "Existing character name",
      "relationship_type": "Relationship label",
      "description": "Evidence-grounded description",
      "evidence_chunk_id": "123",
      "page_start": 1,
      "page_end": 2,
      "confidence": 0.9
    }
  ]
}

Return JSON only.
`;

  for (
    let i = 0;
    i < allChunks.length;
    i += RELATIONSHIP_BATCH_SIZE
  ) {
    const batchChunks = allChunks.slice(
      i,
      i + RELATIONSHIP_BATCH_SIZE
    );

    const batchChunkIds = new Set(
      batchChunks.map(chunk => chunk.chunk_id)
    );

    // Only evidence belonging to the current batch.
    const batchEvidenceRows = evidenceRows.filter(
      row => batchChunkIds.has(String(row.chunk_id))
    );

    const batchCharacters = characters.map(character => ({
      canonical_name: character.canonical_name,
      aliases: character.aliases || [],
      role: character.role || '',
      summary: character.summary || '',
      evidence: (characterEvidence.get(character.id) || [])
        .filter(item => batchChunkIds.has(item.chunk_id))
    }));

    const batchContext = {
      book_title: book.title,
      characters: batchCharacters,
      evidence_chunks: batchChunks
    };

    console.log(
      `[Relationship Recovery] Processing batch ` +
      `${Math.floor(i / RELATIONSHIP_BATCH_SIZE) + 1}/` +
      `${Math.ceil(allChunks.length / RELATIONSHIP_BATCH_SIZE)}`
    );

    const result = await requestJson(
      systemPrompt,
      `Analyze these supplied excerpts and identify supported relationships:

${JSON.stringify(batchContext)}`,
      MAX_COMPLETION_TOKENS
    );

    if (!Array.isArray(result.relationships)) {
      throw new Error(
        'Groq relationship response has no relationships array.'
      );
    }

    // Stage 6: Validate relationships from this batch.
    for (const raw of result.relationships) {
      const source = characterLookup.get(
        normalizeName(raw?.source_name)
      );

      const target = characterLookup.get(
        normalizeName(raw?.target_name)
      );

      const chunkId = String(
        raw?.evidence_chunk_id ?? ''
      );

      if (!source || !target) continue;

      if (source.id === target.id) continue;

      // Reject chunk IDs outside the current batch.
      if (!batchChunkIds.has(chunkId)) continue;

      const relationshipType = cleanText(
        raw.relationship_type,
        100
      );

      const description = cleanText(
        raw.description,
        500
      );

      if (!relationshipType || !description) continue;

      const signature = [
        source.id,
        target.id,
        normalizeName(relationshipType)
      ].join(':');

      if (seen.has(signature)) continue;

      seen.add(signature);

      const matchingEvidence = batchEvidenceRows.find(
        row => String(row.chunk_id) === chunkId
      );

      validatedRelationships.push({
        source_character_id: source.id,
        source_name: source.canonical_name,

        target_character_id: target.id,
        target_name: target.canonical_name,

        relationship_type: relationshipType,
        description,

        evidence_chunk_id: chunkId,

        page_start:
          safePage(raw.page_start) ??
          safePage(matchingEvidence?.page_start),

        page_end:
          safePage(raw.page_end) ??
          safePage(matchingEvidence?.page_end),

        confidence: safeConfidence(raw.confidence)
      });

      if (
        validatedRelationships.length >= MAX_RELATIONSHIPS
      ) {
        break;
      }
    }

    console.log(
      `[Relationship Recovery] Batch completed. ` +
      `Validated relationships so far: ${validatedRelationships.length}`
    );

    if (
      validatedRelationships.length >= MAX_RELATIONSHIPS
    ) {
      break;
    }
  }


  console.log(
  `[Relationship Recovery] Final validated relationships: ${validatedRelationships.length}`
);

  // This stage only analyzes and returns results.
  // No database records are inserted or modified.

  return {
    bookId: book.id,
    bookTitle: book.title,
    charactersConsidered: characters.length,
    evidenceRecordsConsidered: evidenceRows.length,
    evidenceChunksConsidered: chunkMap.size,
    relationships: validatedRelationships
  };
}