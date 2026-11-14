-- Store original uploaded PDFs for authenticated in-app reading.
ALTER TABLE books ADD COLUMN IF NOT EXISTS file_data BYTEA;
