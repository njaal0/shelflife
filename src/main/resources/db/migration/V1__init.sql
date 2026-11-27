CREATE TABLE users (
    id               VARCHAR(36)  NOT NULL PRIMARY KEY,
    email            VARCHAR(255),
    email_normalized VARCHAR(255),
    display_name     VARCHAR(255),
    created_at       TIMESTAMP,
    updated_at       TIMESTAMP,
    last_login_at    TIMESTAMP
);

-- Multiple NULLs are allowed under a unique constraint in Postgres, so this
-- behaves like the sparse unique index the Mongo version relied on.
CREATE UNIQUE INDEX users_email_normalized_unique ON users (email_normalized);

CREATE TABLE book_entries (
    id               VARCHAR(36)  NOT NULL PRIMARY KEY,
    user_id          VARCHAR(36)  NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    google_book_id   VARCHAR(255),
    isbn             VARCHAR(20),
    title            VARCHAR(500) NOT NULL,
    cover_image_url  VARCHAR(1000),
    shelf            VARCHAR(20)  NOT NULL,
    rating           INTEGER,
    notes            TEXT,
    started_at       DATE,
    finished_at      DATE,
    created_at       TIMESTAMP
);

CREATE TABLE book_entry_authors (
    book_entry_id VARCHAR(36) NOT NULL REFERENCES book_entries (id) ON DELETE CASCADE,
    idx           INTEGER     NOT NULL,
    author        VARCHAR(255),
    PRIMARY KEY (book_entry_id, idx)
);

CREATE INDEX book_entries_user_id_idx ON book_entries (user_id);
CREATE INDEX book_entries_user_shelf_idx ON book_entries (user_id, shelf);
CREATE INDEX book_entries_isbn_idx ON book_entries (isbn) WHERE isbn IS NOT NULL;
CREATE UNIQUE INDEX book_entries_user_isbn_unique ON book_entries (user_id, isbn) WHERE isbn IS NOT NULL;

CREATE TABLE reading_tests (
    id                                   VARCHAR(36)  NOT NULL PRIMARY KEY,
    user_id                              VARCHAR(36)  NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status                               VARCHAR(20)  NOT NULL,
    prompt_text                          TEXT,
    prompt_word_count                    INTEGER,
    sample_read_seconds                  INTEGER,
    words_per_minute                     DOUBLE PRECISION,
    daily_reading_minutes                INTEGER,
    total_estimated_hours                DOUBLE PRECISION,
    total_estimated_days                 DOUBLE PRECISION,
    total_estimated_days_at_daily_reading DOUBLE PRECISION,
    started_at                           TIMESTAMP,
    submitted_at                         TIMESTAMP,
    created_at                           TIMESTAMP,
    updated_at                           TIMESTAMP
);

CREATE TABLE reading_test_selected_books (
    reading_test_id VARCHAR(36) NOT NULL REFERENCES reading_tests (id) ON DELETE CASCADE,
    idx             INTEGER     NOT NULL,
    book_entry_id   VARCHAR(36),
    PRIMARY KEY (reading_test_id, idx)
);

CREATE TABLE reading_test_book_plans (
    reading_test_id                VARCHAR(36) NOT NULL REFERENCES reading_tests (id) ON DELETE CASCADE,
    idx                             INTEGER     NOT NULL,
    book_entry_id                   VARCHAR(36),
    title                            VARCHAR(500),
    page_count                      INTEGER,
    estimated_hours                 DOUBLE PRECISION,
    estimated_days                  DOUBLE PRECISION,
    estimated_days_at_daily_reading DOUBLE PRECISION,
    is_page_count_estimate          BOOLEAN,
    PRIMARY KEY (reading_test_id, idx)
);

CREATE INDEX reading_tests_user_created_idx ON reading_tests (user_id, created_at DESC);
CREATE INDEX reading_tests_user_status_created_idx ON reading_tests (user_id, status, created_at DESC);

-- Replaces ReadingTestIndexInitializer: a partial unique index enforces "at most one
-- active (DRAFT/IN_PROGRESS) test per user" directly in the schema instead of a
-- startup-time Mongo index-ensure step.
CREATE UNIQUE INDEX reading_tests_user_active_unique_idx ON reading_tests (user_id)
    WHERE status IN ('DRAFT', 'IN_PROGRESS');
