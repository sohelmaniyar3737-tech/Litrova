
import { pool } from '../config/db.js';
import { getGroq } from '../config/groq.js';
import { embedText } from './embeddingService.js';

export async function answerFromBook({
  userId,
  bookId,
  question,
  history = [],
  character = null,
  responseLanguage = 'auto',
  voiceMode = false
}) {
  // 1. Verify book ownership and processing status
  const owned = await pool.query(
    `SELECT id, title
       FROM books
      WHERE id = $1
        AND user_id = $2
        AND status = $3`,
    [bookId, userId, 'ready']
  );

  if (!owned.rowCount) {
    const error = new Error('Book not found or still processing.');
    error.status = 404;
    throw error;
  }

  // 2. Language instructions
  const languageInstructions = {
    auto: `Detect the language of the user's question and respond in that same language.
If the user writes in Hindi, respond in Hindi using Devanagari script.
If the user writes in Marathi, respond in Marathi using Devanagari script.
If the user writes in English, respond in English.
For mixed-language questions, use the dominant language.`,

    'en-IN': 'Always respond in English.',
    'hi-IN': 'Always respond in Hindi using Devanagari script.',
    'mr-IN': 'Always respond in Marathi using Devanagari script.'
  };

  const languageInstruction =
    languageInstructions[responseLanguage] ||
    languageInstructions.auto;

  // 3. Language-aware fallback messages
  const fallbackMessages = {
    'en-IN':
      'I could not find indexed text for this book yet. Try uploading it again.',

    'hi-IN':
      'मुझे अभी इस किताब का indexed text नहीं मिला। कृपया इसे दोबारा upload करें।',

    'mr-IN':
      'मला अजून या पुस्तकाचा indexed text सापडला नाही. कृपया ते पुन्हा upload करा.'
  };

  const fallbackAnswer =
    fallbackMessages[responseLanguage] ||
    'I could not find indexed text for this book yet. Try uploading it again.';

  // 4. Generate embedding using existing Gemini embedding service
  const vector = await embedText(question);
  const vectorLiteral = `[${vector.join(',')}]`;

  // 5. Retrieve relevant book chunks using pgvector
  const found = await pool.query(
    `SELECT content, page_start, page_end,
            1 - (embedding <=> $1::vector) AS similarity
       FROM chunks
      WHERE book_id = $2
        AND embedding IS NOT NULL
      ORDER BY embedding <=> $1::vector
      LIMIT 6`,
    [vectorLiteral, bookId]
  );

  if (!found.rowCount) {
    return {
      answer: fallbackAnswer,
      sources: []
    };
  }

  // 6. Prepare source references
  const sources = found.rows.map((row, index) => ({
    id: index + 1,
    pageStart: row.page_start,
    pageEnd: row.page_end,
    excerpt: row.content.slice(0, 260)
  }));

  // 7. Prepare book context
  const context = found.rows
    .map(
      (row, index) =>
        `[Source ${index + 1}, pages ${row.page_start ?? '?'}-${row.page_end ?? '?'}]
${row.content}`
    )
    .join('\n\n');

  // 8. Prepare recent conversation history
  const recentHistory = history
    .slice(-6)
    .map(
      (item) =>
        `${item.role === 'assistant' ? 'Assistant' : 'User'}: ${String(
          item.content
        ).slice(0, 1200)}`
    )
    .join('\n');


  const voiceOutputInstructions = voiceMode
  ? `
VOICE OUTPUT FORMATTING RULES:

- Never include asterisks (*), double asterisks (**), or Markdown formatting.
- Never include citations such as [Source 1], [Source 2], etc.
- Never mention internal document references or source labels.
- Do not use Markdown headings or bullet formatting.
- Explain headings naturally as part of spoken sentences.
- Generate clean, natural, speech-friendly plain text.
- Keep the answer factually grounded in the provided book context.
`
  : `
STANDARD CHAT FORMATTING RULES:

- Preserve normal Markdown formatting where appropriate.
- Cite supporting book information inline using [Source 1], [Source 2] wherever appropriate.
`;

  // 9. Prepare system instructions
  const systemPrompt = character
    ? `You are roleplaying as ${
        character.canonical_name || 'an unnamed character'
      }, a character from this book.

YOUR CHARACTER PROFILE:

Role: ${character.role || 'Unknown'}
Summary: ${character.summary || 'Not available'}
Personality: ${JSON.stringify(character.personality || '')}
Motivations: ${JSON.stringify(character.motivations || '')}
Beliefs: ${JSON.stringify(character.beliefs || '')}
Character arc: ${JSON.stringify(character.character_arc || '')}

ROLEPLAY INSTRUCTIONS:

- Respond naturally from this character's perspective.
- Use first person where appropriate.
- Stay faithful to the book and character profile.
- Use only the provided book context.
- Never invent events, memories, relationships, dialogue or facts.
- If the book does not provide enough information, acknowledge that.
- Do not break character unnecessarily.
${voiceMode ? '' : '- Cite supporting book information inline using [Source 1], [Source 2] wherever appropriate.'}

LANGUAGE INSTRUCTION:

${languageInstruction}

Maintain the character's personality while following the selected language instruction throughout your response.
${voiceOutputInstructions}`

    : `You are Litrova, a careful book companion.

GENERAL INSTRUCTIONS:

- Answer using only the provided book context.
- If the context does not contain the answer, say so clearly.
- Do not invent quotations, page numbers, events or facts.
- Explain naturally and clearly.
${voiceMode ? '' : '- Cite supporting book information inline using [Source 1], [Source 2] wherever appropriate.'}

LANGUAGE INSTRUCTION:

${languageInstruction}

Follow this language instruction strictly throughout your response.
${voiceOutputInstructions}`
;

  // 10. Prepare user prompt
  const prompt = `BOOK: ${owned.rows[0].title}

RECENT CONVERSATION:
${recentHistory || '(none)'}

BOOK CONTEXT:
${context}

USER QUESTION:
${question}`;

  // 11. Generate answer using Groq
  const groq = getGroq();

  const model =
    process.env.GROQ_CHAT_MODEL || 'llama-3.3-70b-versatile';

  const completion = await groq.chat.completions.create({
    model,

    messages: [
      {
        role: 'system',
        content: systemPrompt
      },
      {
        role: 'user',
        content: prompt
      }
    ],

    temperature: 0.3,
    max_completion_tokens: 2048
  });

  // 12. Extract and validate generated answer
  const answer = completion.choices?.[0]?.message?.content?.trim();

  return {
    answer: answer || 'I could not generate an answer. Please try again.',
    sources
  };
}
