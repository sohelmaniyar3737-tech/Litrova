
import { pool } from '../config/db.js';
import { getGroq } from '../config/groq.js';

const MODEL = process.env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b';
const DISCOVERY_BATCH_SIZE = 1;
const DETAIL_BATCH_SIZE = 1;
const MAX_EVIDENCE_PER_CANDIDATE = 8;
const DISCOVERY_CONTENT_LIMIT = 7000;

const cleanText = (value, limit = 700) =>
  typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, limit)
    : '';

function uniqueStrings(values, limit = 20) {
  if (!Array.isArray(values)) return [];

  const result = [];
  const seen = new Set();

  for (const value of values) {
    const text = cleanText(value, 120);
    const key = text.toLowerCase();

    if (text && !seen.has(key)) {
      seen.add(key);
      result.push(text);
      if (result.length >= limit) break;
    }
  }

  return result;
}

function normalizeName(value) {
  return cleanText(value, 150)
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function safePage(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function safeConfidence(value, fallback = 0.75) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.max(0, Math.min(1, number))
    : fallback;
}

function parseJson(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Groq returned an empty response.');
  }

  const cleaned = content.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? { characters: parsed } : parsed;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');

    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        // The response is malformed; report a useful error below.
      }
    }
  }

  throw new Error(
    'Groq returned invalid JSON. This extraction batch was not saved.'
  );
}


let groqRequestQueue = Promise.resolve();
let lastGroqRequestAt = 0;

const GROQ_MIN_REQUEST_INTERVAL_MS = 20000;
const GROQ_MAX_RETRIES = 4;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function scheduleGroqRequest(task) {
  const scheduled = groqRequestQueue.then(async () => {
    const elapsed = Date.now() - lastGroqRequestAt;
    const remaining = GROQ_MIN_REQUEST_INTERVAL_MS - elapsed;

    if (remaining > 0) {
      await sleep(remaining);
    }

    lastGroqRequestAt = Date.now();
    return task();
  });

  groqRequestQueue = scheduled.catch(() => {});
  return scheduled;
}


function isGroqRequestTooLargeError(error) {
  const message = String(
    error?.message ||
    error?.error?.error?.message ||
    ''
  );

  const status = error?.status || error?.response?.status;

  return (
    status === 413 &&
    /request too large|input tokens per minute|ITPM/i.test(message)
  );
}

function isGroqRateLimitError(error) {
  if (isGroqRequestTooLargeError(error)) {
    return false;
  }

  const message = String(error?.message || '');
  const status = error?.status || error?.response?.status;

  return (
    status === 429 ||
    /rate_limit_exceeded|tokens per minute|TPM/i.test(message)
  );
}

export async function requestJson(systemPrompt, userPrompt, maxTokens) {
  const groq = getGroq();

  for (let attempt = 0; attempt <= GROQ_MAX_RETRIES; attempt++) {
    try {
      const response = await scheduleGroqRequest(() =>
        groq.chat.completions.create({
          model: MODEL,
          temperature: 0.1,
          max_completion_tokens: maxTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      );

      const choice = response.choices?.[0];
      const content = choice?.message?.content;

      if (!content) {
        throw new Error('Groq returned an empty response.');
      }

      if (choice.finish_reason === 'length') {
        throw new Error(
          `Groq response truncated: completion token limit (${maxTokens}) reached.`
        );
      }

      try {
        return parseJson(content);
      } catch (error) {
        throw new Error(
          `Groq returned invalid JSON: ${error.message}`
        );
      }
    } catch (error) {

console.error('[Groq Error Details]', {
  message: error.message,
  status: error.status,
  code: error.code,
  error: error.error,
  retryAfter: error.headers?.get?.('retry-after'),
  requestLimit: error.headers?.get?.('x-ratelimit-limit-requests'),
  remainingRequests: error.headers?.get?.('x-ratelimit-remaining-requests'),
  resetRequests: error.headers?.get?.('x-ratelimit-reset-requests'),
  tokenLimit: error.headers?.get?.('x-ratelimit-limit-tokens'),
  remainingTokens: error.headers?.get?.('x-ratelimit-remaining-tokens'),
  resetTokens: error.headers?.get?.('x-ratelimit-reset-tokens')
});

      if (isGroqRequestTooLargeError(error)) {
  throw new Error(
    'Groq input token budget exceeded. Reduce request context or batch size.'
  );
}

if (!isGroqRateLimitError(error) || attempt === GROQ_MAX_RETRIES) {
  throw error;
}

      const retryAfterHeader = error.headers?.get?.('retry-after');
      const retryAfterMs = Number(retryAfterHeader) * 1000;

      const backoffMs = Math.min(
        20000 * (2 ** attempt),
        120000
      );

      const waitMs = Math.max(
        backoffMs,
        Number.isFinite(retryAfterMs) ? retryAfterMs : 0
      );

      console.warn(
        `[Groq] Rate limit reached. Retry ${attempt + 1}/${GROQ_MAX_RETRIES} in ${Math.ceil(waitMs / 1000)} seconds.`
      );

      await sleep(waitMs);
    }
  }

  throw new Error('Groq request failed after all retries.');
}


function normalizeEvidence(item, fallbackChunk, allowedChunkIds) {
  const chunkId = Number(item?.chunk_id ?? fallbackChunk.id);
  const evidenceText = cleanText(item?.evidence_text, 500);

  if (
    !Number.isSafeInteger(chunkId) ||
    !allowedChunkIds.has(chunkId) ||
    !evidenceText
  ) {
    return null;
  }

  const actualChunk = fallbackChunk.batchChunks.find(
    chunk => Number(chunk.id) === chunkId
  ) || fallbackChunk;

  return {
    chunk_id: chunkId,
    page_start: safePage(item.page_start) ?? safePage(actualChunk.page_start),
    page_end: safePage(item.page_end) ?? safePage(actualChunk.page_end),
    evidence_type: cleanText(item.evidence_type, 80) || 'general',
    evidence_text: evidenceText,
    confidence: safeConfidence(item.confidence)
  };
}

function mergeCandidate(candidateMap, raw, batch) {
  const canonicalName = cleanText(raw?.canonical_name, 150);
  if (!canonicalName) return;

  const incomingNames = [
    canonicalName,
    ...(Array.isArray(raw.aliases) ? raw.aliases : [])
  ].map(normalizeName).filter(Boolean);

  let candidate = [...candidateMap.values()].find(existing => {
    const existingNames = [existing.canonical_name, ...existing.aliases]
      .map(normalizeName);

    return incomingNames.some(name => existingNames.includes(name));
  });

  const fallbackChunk = batch[0];

  if (!candidate) {
    candidate = {
      canonical_name: canonicalName,
      aliases: [],
      role_hint: '',
      actions: [],
      relationships: [],
      evidence: [],
      mentions: 0,
      first_page: null,
      last_page: null
    };

    candidateMap.set(normalizeName(canonicalName), candidate);
  }

  candidate.mentions += 1;

  candidate.aliases = uniqueStrings([
    ...candidate.aliases,
    ...(Array.isArray(raw.aliases) ? raw.aliases : [])
  ]).filter(alias =>
    normalizeName(alias) !== normalizeName(candidate.canonical_name)
  );

  if (!candidate.role_hint) {
    candidate.role_hint = cleanText(raw.role_hint, 160);
  }

  candidate.actions = uniqueStrings([
    ...candidate.actions,
    ...(Array.isArray(raw.actions) ? raw.actions : [])
  ], 12);

  const allowedChunkIds = new Set(batch.map(chunk => Number(chunk.id)));
  const relations = Array.isArray(raw.relationships) ? raw.relationships : [];

  for (const relation of relations) {
    const target = cleanText(relation?.target_name, 120);
    if (!target) continue;

    const signature =
      `${normalizeName(target)}:${normalizeName(relation.relationship_type)}`;

    if (candidate.relationships.some(item =>
      `${normalizeName(item.target_name)}:${normalizeName(item.relationship_type)}` === signature
    )) continue;

    const relationChunkId = Number(relation.evidence_chunk_id);
    const validRelationChunk = allowedChunkIds.has(relationChunkId);

    const relationChunk = validRelationChunk
      ? batch.find(chunk => Number(chunk.id) === relationChunkId)
      : fallbackChunk;

    candidate.relationships.push({
      target_name: target,
      relationship_type: cleanText(relation.relationship_type, 100),
      description: cleanText(relation.description, 220),
      evidence_chunk_id: Number(relationChunk.id),
      page_start: safePage(relation.page_start) ?? safePage(relationChunk.page_start),
      page_end: safePage(relation.page_end) ?? safePage(relationChunk.page_end),
      confidence: safeConfidence(relation.confidence)
    });
  }

  const evidenceItems = Array.isArray(raw.evidence) ? raw.evidence : [];

  for (const item of evidenceItems.slice(0, 2)) {
    const requestedChunkId = Number(item?.chunk_id);

    const evidenceChunk = batch.find(
      chunk => Number(chunk.id) === requestedChunkId
    ) || fallbackChunk;

    const evidence = normalizeEvidence(
      item,
      { ...evidenceChunk, batchChunks: batch },
      allowedChunkIds
    );

    if (!evidence) continue;

    const signature =
      `${evidence.chunk_id}:${evidence.evidence_type}:${evidence.evidence_text}`;

    if (!candidate.evidence.some(existing =>
      `${existing.chunk_id}:${existing.evidence_type}:${existing.evidence_text}` === signature
    )) {
      candidate.evidence.push(evidence);
    }
  }

  for (const chunk of batch) {
    const pageStart = safePage(chunk.page_start);
    const pageEnd = safePage(chunk.page_end);

    if (pageStart !== null) {
      candidate.first_page = candidate.first_page === null
        ? pageStart
        : Math.min(candidate.first_page, pageStart);
    }

    if (pageEnd !== null) {
      candidate.last_page = candidate.last_page === null
        ? pageEnd
        : Math.max(candidate.last_page, pageEnd);
    }
  }

  if (candidate.evidence.length > MAX_EVIDENCE_PER_CANDIDATE) {
    candidate.evidence = candidate.evidence.slice(
      0,
      MAX_EVIDENCE_PER_CANDIDATE
    );
  }
}

// STAGE 1: DISCOVER CHARACTERS


async function discoverCandidates(chunks) {
  const candidateMap = new Map();

  const systemPrompt = `
You identify important characters in literary books.

Find only characters who significantly affect the story,
its main conflict, important decisions, or major events.

Ignore incidental people and simple name mentions.

Return one valid JSON object in this exact format:

{
  "candidates": [
    {
      "canonical_name": "Character name",
      "aliases": [],
      "role_hint": "Short role",
      "actions": ["Important action"],
      "evidence": [
        {
          "chunk_id": 123,
          "evidence_type": "action",
          "evidence_text": "Short evidence"
        }
      ]
    }
  ]
}

Rules:
- Use only characters supported by the supplied text.
- Use exact supplied chunk IDs.
- Maximum 1 evidence item per character.
- Maximum 1 action per character.
- Evidence text maximum 100 characters.
- Do not invent characters, events, or IDs.
- Do not include relationships or detailed profiles.
- Return {"candidates":[]} if no important character is found.
- Output valid JSON only. No markdown or explanations.

STRICT JSON FORMATTING RULES:
- Return syntactically valid JSON that can be parsed by JSON.parse().
- Never put unescaped double quotes inside string values.
- Do not include double quote characters in evidence_text.
- Do not include raw line breaks inside JSON string values.
- Keep every evidence_text on a single line.
- Replace line breaks in evidence with spaces.
- Do not use trailing commas.
- Escape special characters correctly.
- Keep evidence_text concise and under 100 characters.
- If dialogue contains quotation marks, omit those quotation marks from evidence_text.
- Before responding, verify that the entire output is valid JSON.
`;

  for (let i = 0; i < chunks.length; i += DISCOVERY_BATCH_SIZE) {
    const batch = chunks.slice(i, i + DISCOVERY_BATCH_SIZE);

    const context = batch.map(chunk => ({
      chunk_id: Number(chunk.id),
      page_start: chunk.page_start,
      page_end: chunk.page_end,
      content: String(chunk.content || '').slice(0, 2000)
    }));

    const result = await requestJson(
      systemPrompt,
      JSON.stringify(context),
      1600
    );

    const found = Array.isArray(result.candidates)
      ? result.candidates
      : [];

    for (const raw of found) {
      mergeCandidate(candidateMap, raw, batch);
    }

    console.log(
      `[Character Extraction] Discovery ${Math.min(i + batch.length, chunks.length)}/${chunks.length} chunks; ${candidateMap.size} candidates so far.`
    );
  }

  return [...candidateMap.values()].filter(candidate =>
    candidate.canonical_name && candidate.evidence.length > 0
  );
}


// STAGE 2: DYNAMIC IMPORTANCE RANKING



async function rankCandidates(candidates, bookTitle) {
  if (!candidates.length) return [];

  const BATCH_SIZE = 1;
  const MAX_TOKENS = 1200;
  const rankMap = new Map();

  const systemPrompt = `
You are an expert literary character importance evaluator.

Evaluate each supplied candidate using these weights:

- Plot impact: 30 points
- Consequential actions and decisions: 25 points
- Influence on other characters: 20 points
- Recurring presence: 15 points
- Overall narrative relevance: 10 points

IMPORTANT SELECTION RULES:

1. Select only characters who materially affect the story.
2. A protagonist or central antagonist should be selected when supported by evidence.
3. A character who drives major conflict, decisions, or important events
   should be considered important.
4. Do not select characters merely because they are frequently mentioned.
5. Exclude incidental people, background characters and minor one-time mentions.
6. There is NO minimum selection requirement.
7. A story may have only one important character.
8. Do not select a character unless the supplied evidence justifies it.

Score each candidate from 0 to 100.
The selected field must be true only for genuinely story-important characters.

Return exactly this JSON shape:

{
  "ranked_characters": [{
    "canonical_name": "exact supplied name",
    "importance_score": 0,
    "selected": true,
    "reason": "short evidence-based reason"
  }]
}

Every supplied candidate must appear exactly once.
Do not invent candidates.
Return JSON only, no markdown.
`;

  for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
    const batch = candidates.slice(i, i + BATCH_SIZE);

    const compact = batch.map(candidate => ({
      canonical_name: candidate.canonical_name,
      aliases: candidate.aliases.slice(0, 3),
      role_hint: candidate.role_hint,
      appearances: candidate.mentions,
      actions: candidate.actions.slice(0, 3),
      relationships: candidate.relationships.slice(0, 3).map(item => ({
        target_name: item.target_name,
        relationship_type: item.relationship_type,
        description: cleanText(item.description, 120)
      })),
      evidence: candidate.evidence.slice(0, 2).map(item => ({
        page_start: item.page_start,
        page_end: item.page_end,
        evidence_type: item.evidence_type,
        evidence_text: cleanText(item.evidence_text, 160)
      }))
    }));

    const result = await requestJson(
      systemPrompt,
      `Book: ${cleanText(bookTitle, 120)}
Evaluate these candidates:
${JSON.stringify(compact)}`,
      MAX_TOKENS
    );

    const ranked = Array.isArray(result.ranked_characters)
      ? result.ranked_characters
      : [];

    const batchNames = new Set(
      batch.map(candidate => normalizeName(candidate.canonical_name))
    );

    for (const item of ranked) {
      const key = normalizeName(item?.canonical_name);
      const score = Number(item?.importance_score);

      if (!key || !batchNames.has(key)) continue;

      rankMap.set(key, {
        score: Number.isFinite(score)
          ? Math.max(0, Math.min(100, score))
          : 0,
        selected: item.selected === true,
        reason: cleanText(item.reason, 300)
      });
    }

    console.log(
      `[Character Extraction] Ranking ${Math.min(i + BATCH_SIZE, candidates.length)}/${candidates.length} candidates completed.`
    );

  }

  const missing = candidates.filter(candidate =>
    !rankMap.has(normalizeName(candidate.canonical_name))
  );

  if (missing.length) {
    throw new Error(
      `Ranking omitted ${missing.length} candidate(s). No profiles were saved.`
    );
  }

  // Global selection: rank all selected candidates together.
  const selected = candidates
    .map(candidate => ({
      ...candidate,
      ranking: rankMap.get(normalizeName(candidate.canonical_name))
    }))
    .filter(candidate => candidate.ranking.selected)
    .sort((a, b) => b.ranking.score - a.ranking.score);

  // Absolute maximum: 7 characters per book.
  const finalSelection = selected.slice(0, 7);

  console.log(
    `[Character Extraction] Important characters selected: ${finalSelection.length}/${candidates.length}.`
  );

  return finalSelection;
}


// STAGE 3: DETAILED PROFILES

async function generateDetailedProfiles(selectedCandidates) {
  selectedCandidates = selectedCandidates.slice(0, 7);

  if (!selectedCandidates.length) return [];

  
const profiles = [];
const selectedNameOwners = new Map();

for (const candidate of selectedCandidates) {
  const owner = normalizeName(candidate.canonical_name);

  for (const name of [
    candidate.canonical_name,
    ...(candidate.aliases || [])
  ]) {
    const key = normalizeName(name);

    if (!key) continue;

    if (!selectedNameOwners.has(key)) {
      selectedNameOwners.set(key, owner);
    }
  }
}


  const systemPrompt = `
You are an expert literary character analyst.

Create detailed, evidence-grounded profiles for only the supplied selected characters.

Use only supplied discovery evidence.
Do not invent events, traits, motivations, beliefs, pages, or relationships.
If information is unavailable, use an empty string, empty array, or null.

Return one JSON object in this shape:

{
  "characters": [{
    "canonical_name": "exact supplied name",
    "aliases": [],
    "role": "protagonist/antagonist/supporting/other",
    "summary": "concise character summary",
    "personality": {
      "traits": [],
      "description": ""
    },
    "motivations": [],
    "beliefs": [],
    "character_arc": "",
    "first_page": 1,
    "last_page": 10,
    "evidence": [{
      "chunk_id": 123,
      "page_start": 1,
      "page_end": 2,
      "evidence_type": "appearance/action/relationship/dialogue",
      "evidence_text": "short evidence-based detail",
      "confidence": 0.9
    }],
    "relationships": [{
      "target_name": "another selected character",
      "relationship_type": "short label",
      "description": "evidence-based description",
      "evidence_chunk_id": 123,
      "page_start": 1,
      "page_end": 2,
      "confidence": 0.9
    }]
  }]
}

Keep summaries concise.
Do not create new characters.
Return JSON only, no markdown.
`;

  for (let i = 0; i < selectedCandidates.length; i += DETAIL_BATCH_SIZE) {
    const batch = selectedCandidates.slice(i, i + DETAIL_BATCH_SIZE);

    const context = batch.map(candidate => ({
      canonical_name: candidate.canonical_name,
      aliases: candidate.aliases,
      role_hint: candidate.role_hint,
      importance_score: candidate.ranking.score,
      selection_reason: candidate.ranking.reason,
      actions: candidate.actions,
      relationships: candidate.relationships,
      evidence: candidate.evidence
    }));

    const result = await requestJson(
      systemPrompt,
      `Create profiles for these selected characters:\n${JSON.stringify(context)}`,
      2500
    );

    if (!Array.isArray(result.characters)) {
      throw new Error('Detailed profile response has no characters array.');
    }

    for (const raw of result.characters) {
      const canonicalName = cleanText(raw?.canonical_name, 180);

      const candidate = batch.find(item =>
        normalizeName(item.canonical_name) === normalizeName(canonicalName)
      );

      if (!candidate) continue;

      const allowedChunkIds = new Set(
        candidate.evidence.map(item => Number(item.chunk_id))
      );

      const fallbackEvidence = candidate.evidence;

      const suppliedEvidence = Array.isArray(raw.evidence)
        ? raw.evidence
        : [];

      const evidence = suppliedEvidence
        .filter(item => allowedChunkIds.has(Number(item?.chunk_id)))
        .map(item => {
          const matchingEvidence = fallbackEvidence.find(
            entry => entry.chunk_id === Number(item.chunk_id)
          );

          return {
            chunk_id: Number(item.chunk_id),
            page_start: safePage(item.page_start) ??
              safePage(matchingEvidence?.page_start),
            page_end: safePage(item.page_end) ??
              safePage(matchingEvidence?.page_end),
            evidence_type: cleanText(item.evidence_type, 80) || 'general',
            evidence_text: cleanText(item.evidence_text, 500),
            confidence: safeConfidence(item.confidence)
          };
        })
        .filter(item => item.evidence_text)
        .slice(0, MAX_EVIDENCE_PER_CANDIDATE);

      const finalEvidence = evidence.length
        ? evidence
        : fallbackEvidence;

      const relationships = (
        Array.isArray(raw.relationships) ? raw.relationships : []
      )
        .filter(item => {
          const target = normalizeName(item?.target_name);
          const chunkId = Number(item?.evidence_chunk_id);

          return selectedNameOwners.has(target) &&
                allowedChunkIds.has(chunkId);
        })
        .map(item => ({
          target_name: cleanText(item.target_name, 180),
          relationship_type: cleanText(item.relationship_type, 100),
          description: cleanText(item.description, 500),
          evidence_chunk_id: Number(item.evidence_chunk_id),
          page_start: safePage(item.page_start),
          page_end: safePage(item.page_end),
          confidence: safeConfidence(item.confidence)
        }))
        .filter(item => item.target_name && item.relationship_type);
      
const validatedAliases = uniqueStrings([
  ...candidate.aliases,
  ...(Array.isArray(raw.aliases) ? raw.aliases : [])
]).filter(alias => {
  const key = normalizeName(alias);
  const owner = selectedNameOwners.get(key);

  return (
    key !== normalizeName(candidate.canonical_name) &&
    (!owner || owner === normalizeName(candidate.canonical_name))
  );
});

profiles.push({
  canonical_name: candidate.canonical_name,
  aliases: validatedAliases,


        role: cleanText(raw.role || candidate.role_hint, 80) || 'other',
        summary: cleanText(raw.summary, 1200),

        personality:
          raw.personality &&
          typeof raw.personality === 'object' &&
          !Array.isArray(raw.personality)
            ? raw.personality
            : {},

        motivations: uniqueStrings(raw.motivations, 12),
        beliefs: uniqueStrings(raw.beliefs, 12),
        character_arc: cleanText(raw.character_arc, 1200),

        first_page: safePage(raw.first_page) ?? candidate.first_page,
        last_page: safePage(raw.last_page) ?? candidate.last_page,

        evidence: finalEvidence,
        relationships
      });
    }

    console.log(
      `[Character Extraction] Detailed profiles ${Math.min(i + DETAIL_BATCH_SIZE, selectedCandidates.length)}/${selectedCandidates.length}.`
    );
  }

  const generatedNames = new Set(
    profiles.map(profile => normalizeName(profile.canonical_name))
  );

  const missingProfiles = selectedCandidates.filter(candidate =>
    !generatedNames.has(normalizeName(candidate.canonical_name))
  );

  if (missingProfiles.length) {
    throw new Error(
      `Detailed profile response omitted ${missingProfiles.length} selected character(s). No profiles were saved.`
    );
  }

  return profiles;
}

// MAIN EXPORT — USED BY characterWorker.js

export async function extractCharactersFromBook(bookId) {
  const bookResult = await pool.query(
    `SELECT id, title FROM books WHERE id = $1`,
    [bookId]
  );

  if (!bookResult.rows.length) {
    throw new Error(`Book not found: ${bookId}`);
  }

  const book = bookResult.rows[0];

  const chunksResult = await pool.query(
    `SELECT id, content, page_start, page_end, chunk_index
     FROM chunks
     WHERE book_id = $1
     ORDER BY chunk_index ASC`,
    [bookId]
  );

  const chunks = chunksResult.rows;

  if (!chunks.length) {
    throw new Error('No chunks found for this book.');
  }

  console.log(`[Character Extraction] Book: ${book.title}`);
  console.log(`[Character Extraction] Total chunks: ${chunks.length}`);

  // Stage 1: Discover candidates.
  const candidates = await discoverCandidates(chunks);

  console.log(
    `[Character Extraction] Discovered candidates: ${candidates.length}`
  );

  if (!candidates.length) {
    return {
      bookId,
      bookTitle: book.title,
      processedChunks: chunks.length,
      discoveredCandidates: 0,
      selectedCharacters: 0,
      characters: []
    };
  }

  // Stage 2: Rank candidates dynamically.
  const selectedCandidates = await rankCandidates(
    candidates,
    book.title
  );

  console.log(
    `[Character Extraction] Selected characters: ${selectedCandidates.length}`
  );

  if (!selectedCandidates.length) {
    return {
      bookId,
      bookTitle: book.title,
      processedChunks: chunks.length,
      discoveredCandidates: candidates.length,
      selectedCharacters: 0,
      characters: []
    };
  }

  // Stage 3: Generate detailed profiles only for selected candidates.
 const characters = await generateDetailedProfiles(
  selectedCandidates.slice(0, 7)
);

  if (!characters.length) {
    throw new Error('No detailed character profiles were generated.');
  }

  console.log(
    `[Character Extraction] Completed profiles: ${characters.length}`
  );

  return {
    bookId,
    bookTitle: book.title,
    processedChunks: chunks.length,
    discoveredCandidates: candidates.length,
    selectedCharacters: characters.length,
    characters
  };
}
