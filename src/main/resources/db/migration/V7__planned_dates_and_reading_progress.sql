-- started_at and finished_at held both the plan shown on the calendar and what really happened.
-- From now on they hold only what happened; the plan gets its own columns.
ALTER TABLE book_entries
    ADD COLUMN planned_start DATE,
    ADD COLUMN planned_finish DATE,
    ADD COLUMN current_page INTEGER,
    ADD CONSTRAINT book_entries_current_page_not_negative CHECK (current_page IS NULL OR current_page >= 0);

-- Books not started yet: both dates are a plan.
UPDATE book_entries
SET planned_start = started_at,
    planned_finish = finished_at,
    started_at = NULL,
    finished_at = NULL
WHERE shelf = 'want-to-read';

-- Books being read: the finish date is a plan. The start date may be both, so it is copied, and
-- stays the actual start unless it is still to come. One day after the database's date is not
-- "still to come": it can already be today in the user's time zone.
UPDATE book_entries
SET planned_start = started_at,
    planned_finish = finished_at,
    started_at = CASE WHEN started_at > CURRENT_DATE + 1 THEN NULL ELSE started_at END,
    finished_at = NULL
WHERE shelf = 'reading';

-- Finished books: the dates are what happened, except that moving a book to this shelf left its plan
-- in place. A date still to come gives that away. Both dates are then copied to the plan, and only
-- those still to come are cleared, because the start may be real. Other finished books stay as they are.
UPDATE book_entries
SET planned_start = started_at,
    planned_finish = finished_at,
    started_at = CASE WHEN started_at > CURRENT_DATE + 1 THEN NULL ELSE started_at END,
    finished_at = CASE WHEN finished_at > CURRENT_DATE + 1 THEN NULL ELSE finished_at END
WHERE shelf = 'finished'
  AND (started_at > CURRENT_DATE + 1 OR finished_at > CURRENT_DATE + 1);
