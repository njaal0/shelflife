-- Page count moves onto the book, and reading speed + daily minutes onto the user, so any
-- book can be estimated instead of only those selected while completing a reading test.
ALTER TABLE book_entries
    ADD COLUMN page_count INTEGER,
    ADD CONSTRAINT book_entries_page_count_positive CHECK (page_count IS NULL OR page_count > 0);

ALTER TABLE users
    ADD COLUMN words_per_minute DOUBLE PRECISION,
    ADD COLUMN daily_reading_minutes INTEGER;

-- Reading speed: each user's newest completed test.
UPDATE users u
SET words_per_minute = latest.words_per_minute
FROM (
    SELECT DISTINCT ON (user_id) user_id, words_per_minute
    FROM reading_tests
    WHERE status IN ('SUBMITTED', 'SCORED')
      AND words_per_minute IS NOT NULL
    ORDER BY user_id, created_at DESC NULLS LAST, id
) latest
WHERE latest.user_id = u.id;

-- Daily minutes: each user's newest test that has a daily plan. Capped at the 1440 minutes
-- in a day, the limit the profile endpoint enforces (the daily-plan endpoint never had one).
UPDATE users u
SET daily_reading_minutes = LEAST(latest.daily_reading_minutes, 1440)
FROM (
    SELECT DISTINCT ON (user_id) user_id, daily_reading_minutes
    FROM reading_tests
    WHERE daily_reading_minutes IS NOT NULL
    ORDER BY user_id, created_at DESC NULLS LAST, id
) latest
WHERE latest.user_id = u.id;

-- Page counts: the newest real (non-fallback) count recorded for each book by its owner.
UPDATE book_entries b
SET page_count = latest.page_count
FROM (
    SELECT DISTINCT ON (p.book_entry_id) p.book_entry_id, t.user_id, p.page_count
    FROM reading_test_book_plans p
    JOIN reading_tests t ON t.id = p.reading_test_id
    WHERE p.is_page_count_estimate IS NOT TRUE
      AND p.page_count > 0
    ORDER BY p.book_entry_id, t.created_at DESC NULLS LAST, t.id, p.idx
) latest
WHERE latest.book_entry_id = b.id
  AND latest.user_id = b.user_id;
