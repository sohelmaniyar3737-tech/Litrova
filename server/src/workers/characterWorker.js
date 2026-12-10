
import { pool } from '../config/db.js';
import { extractCharactersFromBook } from '../services/characterExtractionService.js';
import {
  saveExtractedCharacters,
  saveRecoveredRelationships
} from '../services/characterMergeService.js';

import {
  recoverRelationshipsForBook
} from '../services/relationshipRecoveryService.js';


const POLL_INTERVAL_MS = 5000;
const MAX_ATTEMPTS = 3;

let workerTimer = null;
let isProcessing = false;
let isRunning = false;

function isRateLimitError(error) {
  const message = String(error?.message || error).toLowerCase();

  return (
    error?.status === 429 ||
    error?.code === 'rate_limit_exceeded' ||
    message.includes('rate limit') ||
    message.includes('429')
  );
}

function getRetryDate(job, error) {
  const message = String(error?.message || error);

  if (isRateLimitError(error)) {
    // Respect Groq's suggested wait time when provided.
    const match = message.match(
      /try again in\s+(?:(\d+)m)?([\d.]+)s/i
    );

    if (match) {
      const minutes = Number(match[1] || 0);
      const seconds = Number(match[2] || 0);
      const waitMs = (minutes * 60 + seconds + 30) * 1000;

      return new Date(Date.now() + waitMs);
    }

    // Safe fallback for rate-limit responses.
    return new Date(Date.now() + 15 * 60 * 1000);
  }

  // Exponential backoff for other temporary errors.
  const delayMs = Math.min(
    30_000 * (2 ** Math.max(0, job.attempts - 1)),
    10 * 60 * 1000
  );

  return new Date(Date.now() + delayMs);
}

async function recoverInterruptedJobs() {
  // Exhausted jobs must never be queued again.
  await pool.query(
    `UPDATE character_extraction_jobs
        SET status = 'failed',
            last_error = COALESCE(last_error, 'Maximum retry attempts reached.'),
            updated_at = NOW()
      WHERE status IN ('queued', 'processing')
        AND attempts >= $1`,
    [MAX_ATTEMPTS]
  );

  // Recover only jobs that still have attempts available.
  const result = await pool.query(
    `UPDATE character_extraction_jobs
        SET status = 'queued',
            next_attempt_at = NOW() + INTERVAL '10 seconds',
            updated_at = NOW(),
            last_error = 'Recovered after API server restart.'
      WHERE status = 'processing'
        AND attempts < $1
      RETURNING id`,
    [MAX_ATTEMPTS]
  );

  if (result.rowCount) {
    console.log(
      `Character worker recovered ${result.rowCount} interrupted job(s).`
    );
  }
}

async function claimNextJob() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const selected = await client.query(
      `SELECT j.id, j.book_id, j.attempts
         FROM character_extraction_jobs j
         JOIN books b ON b.id = j.book_id
        WHERE j.status = 'queued'
          AND j.attempts < $1
          AND COALESCE(j.next_attempt_at, NOW()) <= NOW()
          AND b.status = 'ready'
        ORDER BY COALESCE(j.next_attempt_at, NOW()), j.created_at
        FOR UPDATE OF j SKIP LOCKED
        LIMIT 1`,
      [MAX_ATTEMPTS]
    );

    if (!selected.rowCount) {
      await client.query('COMMIT');
      return null;
    }

    const job = selected.rows[0];

    const updated = await client.query(
      `UPDATE character_extraction_jobs
          SET status = 'processing',
              attempts = attempts + 1,
              started_at = NOW(),
              updated_at = NOW(),
              next_attempt_at = NULL,
              last_error = NULL
        WHERE id = $1
        RETURNING id, book_id, attempts`,
      [job.id]
    );

    await client.query('COMMIT');

    return updated.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function markJobCompleted(jobId, result) {
  await pool.query(
    `UPDATE character_extraction_jobs
        SET status = 'completed',
            completed_at = NOW(),
            updated_at = NOW(),
            next_attempt_at = NULL,
            last_error = NULL
      WHERE id = $1`,
    [jobId]
  );

  console.log(
    `Character extraction completed for book ${result.bookId}. ` +
    `Characters found: ${result.characters.length}`
  );
}

async function markJobFailed(job, error) {
  const message = String(error?.message || error).slice(0, 2000);
  const finalFailure = job.attempts >= MAX_ATTEMPTS;

  const retryAt = finalFailure ? null : getRetryDate(job, error);

  await pool.query(
    `UPDATE character_extraction_jobs
        SET status = $2,
            last_error = $3,
            next_attempt_at = $4,
            updated_at = NOW()
      WHERE id = $1`,
    [
      job.id,
      finalFailure ? 'failed' : 'queued',
      message,
      retryAt
    ]
  );

  console.error(
    `Character job ${job.id} failed on attempt ${job.attempts}/${MAX_ATTEMPTS}:`,
    message
  );

  if (!finalFailure) {
    console.log(
      `Character job ${job.id} scheduled for retry at ${retryAt.toISOString()}.`
    );
  } else {
    console.error(
      `Character job ${job.id} permanently failed after ${MAX_ATTEMPTS} attempts.`
    );
  }
}

async function processNextJob() {
  if (isProcessing || !isRunning) return;

  isProcessing = true;

  try {
    const job = await claimNextJob();

    if (!job) return;

    console.log(
      `Processing character job ${job.id} for book ${job.book_id}. ` +
      `Attempt ${job.attempts}/${MAX_ATTEMPTS}.`
    );

    try {
      const extracted = await extractCharactersFromBook(job.book_id);

      const saved = await saveExtractedCharacters(
        job.book_id,
        extracted.characters
      );

      // Stage 2: Recover character relationships.
try {
  const recovery = await recoverRelationshipsForBook(job.book_id);

  console.log('[Character Worker] Relationship recovery summary:', {
    bookId: recovery.bookId,
    charactersConsidered: recovery.charactersConsidered,
    evidenceRecordsConsidered: recovery.evidenceRecordsConsidered,
    evidenceChunksConsidered: recovery.evidenceChunksConsidered,
    relationshipsFound: recovery.relationships.length
  });
} catch (relationshipError) {
  console.error(
    '[Character Worker] Relationship recovery failed:',
    relationshipError.message
  );
}

      await markJobCompleted(job.id, extracted);

      console.log('Character save summary:', saved);
    } catch (error) {
      await markJobFailed(job, error);
    }
  } catch (error) {
    console.error('Character worker error:', error.message);
  } finally {
    isProcessing = false;
  }
}

export async function startCharacterWorker() {
  if (isRunning) {
    console.log('Character worker is already running.');
    return;
  }

  try {
    await recoverInterruptedJobs();

    isRunning = true;

    console.log('Character worker started.');

    void processNextJob();

    workerTimer = setInterval(() => {
      void processNextJob();
    }, POLL_INTERVAL_MS);

    workerTimer.unref?.();
  } catch (error) {
    isRunning = false;
    console.error('Could not start character worker:', error.message);
    throw error;
  }
}

export function stopCharacterWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }

  isRunning = false;
  console.log('Character worker stopped.');
}
