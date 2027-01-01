-- One outstanding token per user: a new request replaces the old token, and using one deletes it.
CREATE TABLE password_reset_tokens (
    user_id    VARCHAR(36) NOT NULL PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP   NOT NULL,
    created_at TIMESTAMP   NOT NULL
);

CREATE UNIQUE INDEX password_reset_tokens_token_hash_unique ON password_reset_tokens (token_hash);

-- The API accepts cover URLs of up to 2048 characters.
ALTER TABLE book_entries ALTER COLUMN cover_image_url TYPE VARCHAR(2048);
