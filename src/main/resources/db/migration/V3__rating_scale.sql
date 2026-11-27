-- Ratings move from a 1-6 scale to a standard 1-5 star scale.
ALTER TABLE book_entries
    ADD CONSTRAINT book_entries_rating_range CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5));
