-- A user can have a Google Books volume only once. The application checks this before inserting,
-- but two overlapping requests could both pass that check.

-- Existing duplicates keep all their data except the volume id, which stays on the oldest copy.
UPDATE book_entries b
SET google_book_id = NULL
FROM (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY user_id, google_book_id
               ORDER BY created_at ASC NULLS LAST, id
           ) AS copy_number
    FROM book_entries
    WHERE google_book_id IS NOT NULL
      AND google_book_id <> ''
) ranked
WHERE ranked.id = b.id
  AND ranked.copy_number > 1;

CREATE UNIQUE INDEX book_entries_user_google_book_unique ON book_entries (user_id, google_book_id)
    WHERE google_book_id IS NOT NULL AND google_book_id <> '';
