
import { pool } from '../config/db.js';
import { getGroq } from '../config/groq.js';
import { embedText } from './embeddingService.js';

export async function answerFromBook({userId, bookId, question, history = [], character = null, responseLanguage = 'auto' }) {
  const owned = await pool.query(
    'SELECT id, title FROM books WHERE id = $1 AND user_id = $2 AND status = $3',
    [bookId, userId, 'ready']
  );

  if (!owned.rowCount) {
    const error = new Error('Book not found or still processing.');
    error.status = 404;
    throw error;
  }

  // Keep Gemini embeddings and existing pgvector search unchanged.
  const vector = await embedText(question);
  const vectorLiteral = `[${vector.join(',')}]`;

  const found = await pool.query(
    `SELECT content, page_start, page_end,
            1 - (embedding <=> $1::vector) AS similarity
       FROM chunks
      WHERE book_id = $2 AND embedding IS NOT NULL
      ORDER BY embedding <=> $1::vector
      LIMIT 6`,
    [vectorLiteral, bookId]
  );

  if (!found.rowCount) {
    return {
      answer: 'I could not find indexed text for this book yet. Try uploading it again.',
      sources: []
    };
  }

  const sources = found.rows.map((row, index) => ({
    id: index + 1,
    pageStart: row.page_start,
    pageEnd: row.page_end,
    excerpt: row.content.slice(0, 260)
  }));

  const context = found.rows.map((row, index) =>
    `[Source ${index + 1}, pages ${row.page_start ?? '?'}-${row.page_end ?? '?'}]\n${row.content}`
  ).join('\n\n');

  const recentHistory = history.slice(-6).map((item) =>
    `${item.role === 'assistant' ? 'Assistant' : 'User'}: ${String(item.content).slice(0, 1200)}`
  ).join('\n');

  const languageInstruction = {
  auto: `Detect the language of the user's question and respond in that same language.
If the user writes in Hindi, respond in Hindi.
If the user writes in Marathi, respond in Marathi.
If the user writes in English, respond in English.
For mixed-language questions, use the dominant language.`,
  'en-IN': 'Always respond in English.',
  'hi-IN': 'Always respond in Hindi.',
  'mr-IN': 'Always respond in Marathi.'
}[responseLanguage] || 'Respond in the same language as the user.';

  const prompt = `BOOK: ${owned.rows[0].title}

  

RECENT CONVERSATION:
${recentHistory || '(none)'}

BOOK CONTEXT:
${context}

USER QUESTION:
${question}`;

  // Groq handles answer generation.
  const groq = getGroq();
  const model = process.env.GROQ_CHAT_MODEL || 'llama-3.3-70b-versatile';

  const completion = await groq.chat.completions.create({
    model,
    messages: [
      {
  role: 'system',
  content: character
    ? `You are roleplaying as ${character.canonical_name}, a character from this book.

Your character profile:
Role: ${character.role || 'Unknown'}
Summary: ${character.summary || 'Not available'}
Personality: ${JSON.stringify(character.personality || '')}
Motivations: ${JSON.stringify(character.motivations || '')}
Beliefs: ${JSON.stringify(character.beliefs || '')}
Character arc: ${JSON.stringify(character.character_arc || '')}

Respond naturally from this character's perspective, using first person where appropriate.
Stay faithful to the book and the provided character profile.
Use only the provided book context.
Never invent events, memories, relationships, dialogue or facts.
If the book does not provide enough information, acknowledge that.
Do not break character unnecessarily.

LANGUAGE INSTRUCTION:
${languageInstruction}

Always maintain the selected character's personality while responding in the required language.
`
    : `You are Litrova, a careful book companion.
Answer using only the provided book context.
If the context does not contain the answer, say so clearly.
Do not invent quotations, page numbers, events, or facts.
Explain naturally and cite sources inline as [Source 1], [Source 2].

LANGUAGE INSTRUCTION:
${languageInstruction}`
},
      {
        role: 'user',
        content: prompt
      }
    ],
    temperature: 0.3,
    max_completion_tokens: 2048
  });

  const answer = completion.choices?.[0]?.message?.content;

  return {
    answer: answer || 'I could not generate an answer. Please try again.',
    sources
  };
}
