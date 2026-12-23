import { Router } from 'express';
import multer from 'multer';
import { pool } from '../config/db.js';
import { extractPdf } from '../services/pdfService.js';
import { chunkPages } from '../utils/chunkText.js';
import { embedText } from '../services/embeddingService.js';
import { recoverRelationshipsForBook } from '../services/relationshipRecoveryService.js';
import { saveRecoveredRelationships } from '../services/characterMergeService.js';

const router = Router();
const maxMb = Number(process.env.MAX_UPLOAD_MB || 25);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxMb * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const valid = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    callback(valid ? null : new Error('Only PDF files are supported in this version.'), valid);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT b.id, b.title, b.original_file_name, b.page_count, b.status, b.created_at,
              (SELECT COUNT(*)::int FROM chunks c WHERE c.book_id = b.id) AS chunk_count
         FROM books b WHERE b.user_id = $1 ORDER BY b.created_at DESC`,
      [req.user.id]
    );
    res.json({ books: result.rows });
  } catch (error) { next(error); }
});


// Get extracted characters, their evidence and relationships for a book.
router.get('/:id/characters', async (req, res, next) => {
  try {
    // Stage 1: Verify book ownership.
    const bookResult = await pool.query(
      `SELECT id, title, status
       FROM books
       WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );

    if (!bookResult.rowCount) {
      return res.status(404).json({
        message: 'Book not found.'
      });
    }

    const book = bookResult.rows[0];
    const bookId = book.id;

    // Stage 2: Fetch character profiles and their evidence.
    const [charactersResult, relationshipsResult, jobResult] =
      await Promise.all([
        pool.query(
          `SELECT
             c.id,
             c.canonical_name,
             c.aliases,
             c.role,
             c.summary,
             c.personality,
             c.motivations,
             c.beliefs,
             c.character_arc,
             c.first_page,
             c.last_page,
             c.created_at,
             c.updated_at,

             COALESCE(
               json_agg(
                 json_build_object(
                   'id', ce.id,
                   'chunk_id', ce.chunk_id,
                   'page_start', ce.page_start,
                   'page_end', ce.page_end,
                   'evidence_type', ce.evidence_type,
                   'evidence_text', ce.evidence_text,
                   'confidence', ce.confidence
                 )
               ) FILTER (WHERE ce.id IS NOT NULL),
               '[]'::json
             ) AS evidence

           FROM characters c
           LEFT JOIN character_evidence ce
             ON ce.character_id = c.id

           WHERE c.book_id = $1

           GROUP BY c.id

           ORDER BY
             c.first_page ASC NULLS LAST,
             c.canonical_name ASC`,
          [bookId]
        ),

        // Stage 3: Fetch relationships with character names.
        
        // Stage 3: Fetch relationships with all supporting evidence.
        pool.query(
          `SELECT
             r.id,
             r.source_character_id,
             source.canonical_name AS source_name,
             r.target_character_id,
             target.canonical_name AS target_name,
             r.relationship_type,
             r.description,
             r.evidence_chunk_id,
             r.page_start,
             r.page_end,
             r.confidence,

             COALESCE(
               (
                 SELECT json_agg(
                   json_build_object(
                     'id', re.id,
                     'chunk_id', re.evidence_chunk_id,
                     'page_start', re.page_start,
                     'page_end', re.page_end,
                     'evidence_text', re.evidence_text,
                     'evidence_source', re.evidence_source,
                     'confidence', re.confidence,
                     'created_at', re.created_at
                   )
                   ORDER BY
                     re.page_start ASC NULLS LAST,
                     re.id ASC
                 )
                 FROM character_relationship_evidence re
                 WHERE re.relationship_id = r.id
               ),
               '[]'::json
             ) AS evidence

           FROM character_relationships r

           JOIN characters source
             ON source.id = r.source_character_id

           JOIN characters target
             ON target.id = r.target_character_id

           WHERE r.book_id = $1

           ORDER BY
             r.page_start ASC NULLS LAST,
             source.canonical_name ASC`,
          [bookId]
        ),



        // Stage 4: Fetch extraction job status.
        pool.query(
          `SELECT
             status,
             attempts,
             last_error,
             created_at,
             updated_at,
             started_at,
             completed_at,
             next_attempt_at
           FROM character_extraction_jobs
           WHERE book_id = $1`,
          [bookId]
        )

      ]);

    // Stage 5: Return complete character intelligence data.
    res.json({
      book,
      extraction: jobResult.rows[0] || {
        status: 'not_started'
      },
      characters: charactersResult.rows,
      relationships: relationshipsResult.rows,
      summary: {
        totalCharacters: charactersResult.rowCount,
        totalRelationships: relationshipsResult.rowCount
      }
    });

  } catch (error) {
    next(error);
  }
});


// Recover and save character relationships using Groq.
router.post('/:id/relationships/recover', async (req, res, next) => {
  try {
    // Verify book ownership.
    const bookResult = await pool.query(
      `SELECT id, title, status
       FROM books
       WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );

    if (!bookResult.rowCount) {
      return res.status(404).json({
        message: 'Book not found.'
      });
    }

    const book = bookResult.rows[0];

    if (book.status !== 'ready') {
      return res.status(409).json({
        message: 'Book is not ready yet.'
      });
    }

    // Step 1: Analyze existing character evidence using Groq.
    const recovery = await recoverRelationshipsForBook(book.id);

    // Step 2: Save validated relationships into PostgreSQL.
    const persistence = await saveRecoveredRelationships(
      book.id,
      recovery.relationships
    );

    // Step 3: Return recovery and database results.
    res.json({
      message: 'Relationship recovery completed.',
      book: {
        id: book.id,
        title: book.title
      },
      analysis: {
        charactersConsidered: recovery.charactersConsidered,
        evidenceRecordsConsidered: recovery.evidenceRecordsConsidered,
        evidenceChunksConsidered: recovery.evidenceChunksConsidered,
        relationshipsGenerated: recovery.relationships.length
      },
      
persistence: {
  relationshipsSaved: persistence.relationshipsSaved,
  relationshipsSkipped: persistence.relationshipsSkipped,
  evidenceSaved: persistence.evidenceSaved,
  evidenceSkipped: persistence.evidenceSkipped
}

    });

  } catch (error) {
    next(error);
  }
});




// Get the original PDF for reading and cover generation
router.get('/:id/file', async (req, res, next) => {
  try {
    const dbStart = Date.now();

    const result = await pool.query(
      `SELECT original_file_name, pdf_data
       FROM books
       WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );

    console.log(`[PDF] Database query: ${Date.now() - dbStart}ms`);

    if (!result.rowCount) {
      return res.status(404).json({ message: 'Book not found.' });
    }

    const book = result.rows[0];

    if (!book.pdf_data) {
      return res.status(404).json({
        message: 'Original PDF is unavailable. Please upload this book again.'
      });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(book.original_file_name)}`
    );
    res.setHeader('Cache-Control', 'private, no-store');

    res.send(book.pdf_data);
  } catch (error) {
    next(error);
  }
});


router.post('/upload', upload.single('file'), async (req, res, next) => {
  let bookId;
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose a PDF file first.' });
    const title = String(req.body.title || req.file.originalname.replace(/\.pdf$/i, '')).trim().slice(0, 180);
    const inserted = await pool.query(
  `INSERT INTO books(user_id, title, original_file_name, pdf_data, status)
   VALUES($1, $2, $3, $4, 'processing')
   RETURNING id`,
  [
    req.user.id,
    title || 'Untitled book',
    req.file.originalname,
    req.file.buffer
  ]
);
    bookId = inserted.rows[0].id;

    const extracted = await extractPdf(req.file.buffer);
    const chunks = chunkPages(extracted.pages);
    if (!chunks.length) throw new Error('No selectable text was found. This may be a scanned PDF; OCR is not included yet.');

    await pool.query('UPDATE books SET page_count = $1 WHERE id = $2', [extracted.pageCount, bookId]);

    for (const chunk of chunks) {
      const embedding = await embedText(chunk.content);
      await pool.query(
        `INSERT INTO chunks(book_id, chunk_index, page_start, page_end, content, embedding)
         VALUES($1, $2, $3, $4, $5, $6::vector)`,
        [bookId, chunk.index, chunk.pageStart, chunk.pageEnd, chunk.content, `[${embedding.join(',')}]`]
      );
    }

    await pool.query(
  "UPDATE books SET status = 'ready' WHERE id = $1",
  [bookId]
);

// Queue character extraction without making book upload depend on Groq.
try {
  await pool.query(
    `INSERT INTO character_extraction_jobs (book_id, status)
     VALUES ($1, 'queued')
     ON CONFLICT (book_id) DO NOTHING`,
    [bookId]
  );

  console.log(`Character extraction queued for book ${bookId}`);
} catch (queueError) {
  // The book remains ready even if queue insertion fails.
  console.error(
    'Could not queue character extraction:',
    queueError.message
  );
}

res.status(201).json({
  message: 'Your book is ready to explore.',
  book: {
    id: bookId,
    title,
    pageCount: extracted.pageCount,
    chunkCount: chunks.length,
    status: 'ready'
  }
});
  } catch (error) {
    if (bookId) {
      await pool.query("UPDATE books SET status = 'failed', processing_error = $2 WHERE id = $1", [bookId, String(error.message).slice(0, 500)]).catch(() => {});
    }
    next(error);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    if (!title) return res.status(400).json({ message: 'Book name cannot be empty.' });
    if (title.length > 180) return res.status(400).json({ message: 'Book name must be 180 characters or fewer.' });
    const result = await pool.query('UPDATE books SET title = $1 WHERE id = $2 AND user_id = $3 RETURNING id, title', [title, req.params.id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'Book not found.' });
    res.json({ message: 'Book renamed.', book: result.rows[0] });
  } catch (error) { next(error); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM books WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'Book not found.' });
    res.json({ message: 'Book deleted.' });
  } catch (error) { next(error); }
});

export default router;
