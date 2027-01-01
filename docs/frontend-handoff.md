# ShelfLife — Frontend Handoff Package

This document is the authoritative reference for the ShelfLife REST API — the source of
truth for request/response shapes and error codes. Keep it in sync with the backend as
endpoints change; don't duplicate its contents elsewhere (the root README links here
instead of repeating it).

---

## Table of Contents

1. [Base URL & Versioning](#1-base-url--versioning)
2. [Authentication](#2-authentication)
3. [Error Response Contract](#3-error-response-contract)
4. [Pagination Contract](#4-pagination-contract)
5. [Endpoint Matrix](#5-endpoint-matrix)
6. [Request / Response Shapes](#6-request--response-shapes)
   - [Auth](#61-auth)
   - [Users](#62-users)
   - [Books](#63-books)
   - [Book Search](#64-book-search)
   - [Reading Tests](#65-reading-tests)
7. [Sample Requests & Responses](#7-sample-requests--responses)
   - [User Flow](#user-flow)
   - [Book Shelf Flow](#book-shelf-flow)
   - [Reading Test Flow](#reading-test-flow)
8. [Error Code Reference](#8-error-code-reference)
9. [Environment Variable Reference](#9-environment-variable-reference)
10. [API Versioning Strategy](#10-api-versioning-strategy)

---

## 1. Base URL & Versioning

| Environment  | Base URL                    |
|--------------|-----------------------------|
| Local dev    | `http://localhost:8080/api` |
| Production   | `https://<your-domain>/api` |

There is currently **no version prefix** in the URL path (e.g. no `/v1/`). See
[Section 10](#10-api-versioning-strategy) for the versioning strategy and migration plan
before introducing breaking changes.

---

## 2. Authentication

ShelfLife issues and verifies its own JWTs — there is no external identity provider (Firebase
or otherwise) in any environment, including local development. All endpoints except
`POST /api/auth/**` and `GET /api/books/search` require a valid access token in the
`Authorization` header:

```
Authorization: Bearer <accessToken>
```

### Registering and logging in

```js
const res = await fetch('/api/auth/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, displayName }) // displayName optional
});
const { accessToken, refreshToken, tokenType, expiresInSeconds } = await res.json();
```

`POST /api/auth/login` takes `{ email, password }` and returns the identical shape. Store both
tokens (e.g. `refreshToken` in a secure, httpOnly-equivalent storage mechanism for your platform —
it is a long-lived credential).

### Refreshing an access token

Access tokens expire after `expiresInSeconds` (1 hour by default). When one expires, exchange
the refresh token for a new pair — **the old refresh token is revoked in the same call**
(single-use rotation), so always persist the new `refreshToken` from the response:

```js
const res = await fetch('/api/auth/refresh', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken })
});
const { accessToken, refreshToken: newRefreshToken } = await res.json();
```

Reusing an already-rotated (or expired, or never-issued) refresh token returns
`401 INVALID_REFRESH_TOKEN`.

### Logging out

`POST /api/auth/logout` with `{ refreshToken }` revokes that refresh token. There is no
server-side revocation for an individual outstanding access token — it simply expires on its
own. Deleting the account (`DELETE /api/users/me`) revokes all of that user's refresh tokens
immediately, as do a password reset and a password change.

### Resetting a forgotten password

1. `POST /api/auth/password-reset/request` with `{ email }` returns 202 with no body, **whether or
   not the account exists**. Say something like "If that address has an account, a link is on its
   way". `503 PASSWORD_RESET_UNAVAILABLE` means the server cannot send email at all.
2. The email links to `{APP_FRONTEND_URL}/reset-password#token=...`. Read the token from
   `location.hash`; being in the fragment, it is never sent to a server by the browser.
3. `POST /api/auth/password-reset/confirm` with `{ token, newPassword }` returns 204. It does not
   sign the user in, so send them to the login page. `400 INVALID_RESET_TOKEN` means the link is
   unknown, used, expired, or replaced: offer to request a new one.

A link works once, for 30 minutes by default. A newer link replaces it, and changing the email or
password invalidates it. An address gets at most 3 emails within the lifetime of a link (30 minutes)
by default; further requests still return 202.

### Changing the password

`PUT /api/users/me/password` with `{ currentPassword, newPassword }` returns a new token pair.
**Store it in place of the old one**, whose refresh token no longer works. A wrong current password
is `400 INVALID_CURRENT_PASSWORD`, not 401, so it does not look like an expired session.

A reset or change ends all other sessions by revoking their refresh tokens. Access tokens that were
already issued **stay valid until they expire** (1 hour by default).

### Auth Error Responses

| Condition                             | HTTP | Code (body) |
|----------------------------------------|------|-------------|
| No `Authorization` header              | 401  | `UNAUTHORIZED` |
| Malformed header / missing bearer token | 401 | `UNAUTHORIZED` |
| Invalid, tampered, or expired access token | 401 | `UNAUTHORIZED` |
| Token valid but user not in DB         | 404  | `USER_NOT_FOUND` |
| `POST /api/auth/login` wrong email/password | 401 | `INVALID_CREDENTIALS` |
| `POST /api/auth/register` email already registered | 409 | `DUPLICATE_EMAIL` |
| `POST /api/auth/refresh` with a bad refresh token | 401 | `INVALID_REFRESH_TOKEN` |
| `POST /api/auth/password-reset/confirm` with a bad reset token | 400 | `INVALID_RESET_TOKEN` |
| Changing the password or email with a wrong or missing current password | 400 | `INVALID_CURRENT_PASSWORD` |
| `POST /api/auth/password-reset/request` when email is not configured | 503 | `PASSWORD_RESET_UNAVAILABLE` |

---

## 3. Error Response Contract

All error responses share a single envelope:

```json
{
  "code": "BOOK_NOT_FOUND",
  "message": "Book entry not found for the current user",
  "timestamp": "2026-05-16T10:30:00",
  "validationErrors": null
}
```

For `VALIDATION_ERROR` (400), `validationErrors` is a map of field name → message:

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Validation failed",
  "timestamp": "2026-05-16T10:30:00",
  "validationErrors": {
    "title": "Title is required",
    "shelf": "Shelf is required"
  }
}
```

`validationErrors` is `null` for all non-validation errors. For a value in a list, the field name includes
its position, such as `authors[0]`.

Two rules apply to every request body, and give `VALIDATION_ERROR`:

- Text must not contain NUL characters (`\u0000`), which the database cannot store.
- Dates of books must be between the years 1 and 9999.

---

## 4. Pagination Contract

Paginated endpoints accept the following query parameters:

| Parameter | Type    | Default | Constraint         |
|-----------|---------|---------|--------------------|
| `page`    | integer | `0`     | `>= 0`             |
| `size`    | integer | `20`    | `>= 1`, `<= 100`  |

All paginated responses share this envelope:

```json
{
  "content": [ ... ],
  "page": 0,
  "size": 20,
  "totalElements": 42,
  "totalPages": 3
}
```

Books are ordered by `createdAt`, oldest first, then by `id`. Those without a `createdAt` come last. So no
book is missed or repeated between pages, unless books are added or removed meanwhile.

Out-of-range `page` values (beyond available data) return an empty `content` array with
`totalElements` and `totalPages` reflecting the full dataset — not an error.

---

## 5. Endpoint Matrix

### Auth

| Method   | Path             | Auth | Request Body          | Success | Description                              |
|----------|------------------|------|------------------------|---------|------------------------------------------|
| `POST`   | `/auth/register` | ❌   | `RegisterRequest`      | 201     | Create an account, returns token pair    |
| `POST`   | `/auth/login`    | ❌   | `LoginRequest`         | 200     | Verify credentials, returns token pair   |
| `POST`   | `/auth/refresh`  | ❌   | `RefreshTokenRequest`  | 200     | Rotate refresh token, returns new pair   |
| `POST`   | `/auth/logout`   | ❌   | `RefreshTokenRequest`  | 204     | Revoke a refresh token                   |
| `POST`   | `/auth/password-reset/request` | ❌ | `PasswordResetRequest` | 202 | Email a reset link if the account exists; no body |
| `POST`   | `/auth/password-reset/confirm` | ❌ | `PasswordResetConfirmRequest` | 204 | Set a new password with the emailed token |

### Users

| Method   | Path             | Auth | Request Body        | Success | Description                              |
|----------|------------------|------|---------------------|---------|------------------------------------------|
| `GET`    | `/users/me`      | ✅   | —                   | 200     | Get authenticated user's profile         |
| `PUT`    | `/users/me`      | ✅   | `UserUpdateRequest` | 200     | Update email, display name, daily minutes |
| `PUT`    | `/users/me/password` | ✅ | `PasswordChangeRequest` | 200 | Change the password, returns new token pair |
| `DELETE` | `/users/me`      | ✅   | —                   | 204     | Delete account, all books, all tests     |

### Books

| Method   | Path                   | Auth | Request Body        | Success | Description                          |
|----------|------------------------|------|---------------------|---------|--------------------------------------|
| `GET`    | `/shelves`             | ✅   | —                   | 200     | List all saved books (all shelves)   |
| `GET`    | `/shelves/{shelf}`     | ✅   | —                   | 200     | List books on a specific shelf       |
| `POST`   | `/books`               | ✅   | `BookCreateRequest` | 201     | Save a new book                      |
| `POST`   | `/books/import`        | ✅   | `BookImportRequest` | 200     | Save up to 200 books, with a result for each |
| `GET`    | `/books/{id}`          | ✅   | —                   | 200     | Get a single saved book              |
| `PUT`    | `/books/{id}`          | ✅   | `BookUpdateRequest` | 200     | Partially update a saved book        |
| `DELETE` | `/books/{id}`          | ✅   | —                   | 204     | Remove a saved book                  |
| `PUT`    | `/books/{id}/schedule` | ✅   | `BookScheduleRequest` | 200   | Set both planned dates               |
| `DELETE` | `/books/{id}/schedule` | ✅   | —                   | 200     | Clear the planned dates              |
| `PUT`    | `/books/{id}/reading-dates` | ✅ | `BookReadingDatesRequest` | 200 | Set both actual dates             |
| `DELETE` | `/books/{id}/rating`   | ✅   | —                   | 200     | Remove the rating                    |
| `POST`   | `/books/{id}/page-count/lookup` | ✅ | —          | 200     | Look up the page count on Google Books and save it if found |

**Path values for `{shelf}`:** `reading`, `finished`, `want-to-read`

### Book Search

| Method | Path             | Auth | Request Body | Success | Description                         |
|--------|------------------|------|--------------|---------|-------------------------------------|
| `GET`  | `/books/search`  | ❌   | —            | 200     | Search Google Books by metadata/ISBN |
| `GET`  | `/books/{googleBookId}/ratings` | ❌ | — | 200 | Community rating summary (average, count, 1-5 distribution) |

### Reading Tests

| Method | Path                            | Auth | Request Body                    | Success | Description                                  |
|--------|---------------------------------|------|---------------------------------|---------|----------------------------------------------|
| `POST` | `/reading-tests/start`          | ✅   | —                               | 201     | Start a new calibration test                 |
| `POST` | `/reading-tests/{testId}/complete`   | ✅   | `ReadingTestCompletionRequest`  | 200     | Submit reading duration + optional book IDs  |
| `POST` | `/reading-tests/{testId}/daily-plan` | ✅   | `ReadingTestDailyPlanRequest`   | 200     | Apply daily reading minutes                  |
| `GET`  | `/reading-tests/{testId}`       | ✅   | —                               | 200     | Get a single reading test                    |
| `GET`  | `/reading-tests`                | ✅   | —                               | 200     | List reading tests with optional filters     |

**Query parameters for `GET /reading-tests`:**

| Parameter | Type     | Required | Description                                     |
|-----------|----------|----------|-------------------------------------------------|
| `status`  | string   | No       | Filter by status: `DRAFT`, `IN_PROGRESS`, `SUBMITTED`, `SCORED` |
| `from`    | date     | No       | Created-at lower bound, inclusive (ISO-8601: `YYYY-MM-DD`) |
| `to`      | date     | No       | Created-at upper bound, inclusive (ISO-8601: `YYYY-MM-DD`) |
| `page`    | integer  | No       | Zero-based page (default `0`)                  |
| `size`    | integer  | No       | Page size 1–100 (default `20`)                 |

---

## 6. Request / Response Shapes

### 6.1 Auth

#### `RegisterRequest`

```json
{
  "email": "user@example.com",
  "password": "correct-password",
  "displayName": "Jane Smith"
}
```

| Field         | Type   | Required | Validation                          |
|---------------|--------|----------|--------------------------------------|
| `email`       | string | Yes      | Valid email format, max 255 chars   |
| `password`    | string | Yes      | 8–72 characters                      |
| `displayName` | string | No       | Max 100 chars                        |

#### `LoginRequest`

```json
{
  "email": "user@example.com",
  "password": "correct-password"
}
```

| Field      | Type   | Required |
|------------|--------|----------|
| `email`    | string | Yes      |
| `password` | string | Yes      |

#### `RefreshTokenRequest`

Used for both `/auth/refresh` and `/auth/logout`.

```json
{
  "refreshToken": "wubpafIF8Gp2N5CVOYZMbUBVQNEESgWtrqQmUo88tIA"
}
```

| Field          | Type   | Required |
|----------------|--------|----------|
| `refreshToken` | string | Yes      |

#### `PasswordResetRequest`

| Field   | Type   | Required | Validation                        |
|---------|--------|----------|-----------------------------------|
| `email` | string | Yes      | Valid email format, max 255 chars |

#### `PasswordResetConfirmRequest`

| Field         | Type   | Required | Validation                     |
|---------------|--------|----------|--------------------------------|
| `token`       | string | Yes      | The token from the emailed link |
| `newPassword` | string | Yes      | 8–72 characters                |

#### `AuthResponse`

Returned by `/auth/register`, `/auth/login`, `/auth/refresh`, and `/users/me/password`.

```json
{
  "accessToken": "eyJhbGciOiJIUzM4NCJ9...",
  "refreshToken": "wubpafIF8Gp2N5CVOYZMbUBVQNEESgWtrqQmUo88tIA",
  "tokenType": "Bearer",
  "expiresInSeconds": 3600
}
```

| Field              | Type    | Description                                              |
|--------------------|---------|-----------------------------------------------------------|
| `accessToken`      | string  | JWT to send as `Authorization: Bearer <accessToken>`      |
| `refreshToken`     | string  | Opaque, single-use token for `/auth/refresh`               |
| `tokenType`        | string  | Always `"Bearer"`                                          |
| `expiresInSeconds` | integer | Access token lifetime from the moment it was issued        |

---

### 6.2 Users

#### `UserUpdateRequest`

```json
{
  "email": "user@example.com",
  "currentPassword": "correct-password",
  "displayName": "Jane Smith",
  "dailyReadingMinutes": 30
}
```

| Field                 | Type    | Required | Constraint                                   |
|-----------------------|---------|----------|----------------------------------------------|
| `email`               | string  | No       | Valid email format, max 255 chars; blank is rejected with 400, omitted or `null` leaves it unchanged |
| `currentPassword`     | string  | Only to change `email` to a different address | Missing or wrong gives `400 INVALID_CURRENT_PASSWORD`; ignored otherwise |
| `displayName`         | string  | No       | Max 100 chars                                |
| `dailyReadingMinutes` | integer | No       | 1–1440; omitted or `null` leaves it unchanged |

#### `PasswordChangeRequest`

| Field             | Type   | Required | Validation      |
|-------------------|--------|----------|-----------------|
| `currentPassword` | string | Yes      | Must be correct |
| `newPassword`     | string | Yes      | 8–72 characters |

#### `UserResponse`

```json
{
  "id": "uid-abc123",
  "email": "user@example.com",
  "displayName": "Jane Smith",
  "totalBooks": 14,
  "wordsPerMinute": 200.0,
  "dailyReadingMinutes": 30,
  "createdAt": "2026-01-10T09:00:00",
  "updatedAt": "2026-05-16T10:30:00",
  "lastLoginAt": "2026-05-16T10:00:00"
}
```

| Field         | Type     | Nullable | Description                         |
|---------------|----------|----------|-------------------------------------|
| `id`          | string   | No       | Server-generated UUID, assigned at registration |
| `email`       | string   | Yes      | User email                          |
| `displayName` | string   | Yes      | Display name                        |
| `totalBooks`  | integer  | No       | Count of all saved book entries     |
| `wordsPerMinute` | number | Yes     | Speed from the latest completed reading test; null before the first |
| `dailyReadingMinutes` | integer | Yes | Daily reading commitment, set through the profile or a reading test's daily plan |
| `createdAt`   | datetime | Yes      | ISO-8601 local datetime             |
| `updatedAt`   | datetime | Yes      | ISO-8601 local datetime             |
| `lastLoginAt` | datetime | Yes      | ISO-8601 local datetime             |

---

### 6.3 Books

With `pageCount` on the book and `wordsPerMinute` / `dailyReadingMinutes` on the user, a client
can estimate any book. The backend uses 300 words per page, so
`hours = pageCount * 300 / wordsPerMinute / 60` and `days = hours * 60 / dailyReadingMinutes`.

A book has two separate pairs of dates, all without a time:

- `plannedStart` / `plannedFinish`: when the user plans to read it, as shown on the calendar.
- `startedAt` / `finishedAt`: when they actually did.

**The server never fills in any of them**, not even when a book moves to another shelf, because it does
not know the user's time zone or whether the book was read long ago. Send the dates yourself. In both
pairs, the finish must not be before the start: `400 INVALID_DATE_RANGE`.

#### `BookCreateRequest`

```json
{
  "googleBookId": "NggnmAEACAAJ",
  "isbn": "978-0134685991",
  "title": "Effective Java",
  "authors": ["Joshua Bloch"],
  "coverImageUrl": "https://books.google.com/...",
  "shelf": "want-to-read",
  "rating": null,
  "notes": null,
  "startedAt": null,
  "finishedAt": null,
  "pageCount": 416
}
```

| Field          | Type     | Required | Constraint                                          |
|----------------|----------|----------|-----------------------------------------------------|
| `title`        | string   | **Yes**  | Non-blank, max 500 chars                            |
| `shelf`        | string   | **Yes**  | `reading`, `finished`, or `want-to-read`            |
| `googleBookId` | string   | No       | Google Books volume ID, max 255 chars               |
| `isbn`         | string   | No       | ISBN-10 or ISBN-13 (hyphens/spaces accepted)        |
| `authors`      | string[] | No       | Max 50 author names, max 255 chars each             |
| `coverImageUrl`| string   | No       | Max 2048 chars                                      |
| `rating`       | integer  | No       | 1–5 inclusive                                       |
| `notes`        | string   | No       | Max 5000 chars                                      |
| `startedAt`    | date     | No       | Actual start, ISO-8601: `YYYY-MM-DD`                |
| `finishedAt`   | date     | No       | Actual finish, ISO-8601: `YYYY-MM-DD`; not before `startedAt` |
| `pageCount`    | integer  | No       | 1–50000                                             |

When `pageCount` is omitted and `googleBookId` is present, the backend tries one Google Books
lookup, which counts towards the user's page-count lookup limit. If that finds nothing, fails or is
over the limit, the book is still saved, with `pageCount: null`. Planned dates
and the current page cannot be set while creating a book.

A book the user already has, by `googleBookId` or `isbn`, gives `409 BOOK_ALREADY_ON_SHELF`. An ISBN-10
and its ISBN-13 form count as the same ISBN.

#### Importing books

`POST /api/books/import` saves many books at once, for example from a Goodreads export. Parse the file
in the client and send a `BookImportRequest` with **1 to 200 books**; split larger files into several
requests, sent one after the other.

```json
{
  "books": [
    {
      "title": "Effective Java",
      "authors": ["Joshua Bloch"],
      "isbn": "0134685997",
      "shelf": "finished",
      "rating": 5,
      "notes": null,
      "pageCount": 416,
      "startedAt": null,
      "finishedAt": "2024-03-22",
      "addedAt": "2023-12-01"
    },
    { "title": "Clean Code", "shelf": "to-read" }
  ]
}
```

The fields have the same limits as in `BookCreateRequest`, including at most 50 authors, and only `title` and `shelf` are required.
There are two differences:

- `isbn`: anything that is not an ISBN is left out, and the book is saved without it.
- `addedAt` (date) becomes the book's `createdAt`, so the books keep their order on the shelf. Without
  it, or if it is in the future, the time of the import is used. Books with the same date keep the
  order of the request.

Limits on the requests themselves:

- **One import at a time per user.** A second one gets `409 IMPORT_IN_PROGRESS` at once, without waiting,
  and nothing in it is saved. Wait a second or two and send the same request again. This also happens when
  a request is repeated after a timeout while the server is still working on the first one.
- **300 imports per hour per user** by default, then `429 RATE_LIMITED`. That is enough for a library of
  10,000 books without waiting. Requests refused with `IMPORT_IN_PROGRESS` do not count.
- **Keep each request under about 900 KB**, as a proxy in front of the API may refuse more than 1 MB with a
  `413` that has no `code`. Measure the bytes in UTF-8, not the characters, and send fewer than 200 books
  if needed.

Returns 200 with a `BookImportResponse`: one result per book, in the order of the request.

```json
{
  "results": [
    { "index": 0, "status": "CREATED", "message": null, "book": { "id": "64f1a2b3c4d5e6f7a8b9c0d1", ... } },
    { "index": 1, "status": "INVALID", "message": "Invalid shelf. Allowed values: reading, finished, want-to-read", "book": null }
  ]
}
```

| Field     | Type           | Nullable | Description                                             |
|-----------|----------------|----------|---------------------------------------------------------|
| `index`   | integer        | No       | Zero-based position of the book in the request          |
| `status`  | string (enum)  | No       | `CREATED`, `DUPLICATE`, or `INVALID`                    |
| `message` | string         | Yes      | What is wrong with the book; only set for `INVALID`     |
| `book`    | `BookResponse` | Yes      | The saved book; only set for `CREATED`                  |

A book is a `DUPLICATE` if the user, or an earlier book in the same request, already has:

- the same ISBN, with ISBN-10 and ISBN-13 treated as equal, or
- when either of the two has no ISBN, the same title and first author, ignoring case and extra spaces.

Existing books are never changed, so importing a file again adds nothing. That also makes it safe to
repeat a request whose response was lost.

A wrong value, even of the wrong type, only makes that one book `INVALID`. The whole request fails only when
one of the limits above is reached, or with `400 VALIDATION_ERROR` if there is no list of books, or not
between 1 and 200 of them. If the body is
not JSON or `books` is not a list, the 400 has no `code`. Google Books is not called, so the books have no
cover or `googleBookId`, and a missing page count stays `null`.

#### `BookUpdateRequest`

All fields are optional. Omitted or `null` fields are **not changed**. To remove a rating, use
[its own endpoint](#clearing-a-rating-or-schedule). To remove dates, or to set planned ones, use
[the date endpoints](#setting-dates).

```json
{
  "shelf": "finished",
  "rating": 5,
  "notes": "A must-read for Java developers.",
  "finishedAt": "2026-05-16"
}
```

| Field       | Type    | Constraint                                    |
|-------------|---------|-----------------------------------------------|
| `isbn`      | string  | ISBN-10 or ISBN-13 (hyphens/spaces accepted)  |
| `shelf`     | string  | `reading`, `finished`, or `want-to-read`      |
| `rating`    | integer | 1–5 inclusive                                 |
| `notes`     | string  | Max 5000 chars                                |
| `startedAt` | date    | Actual start, ISO-8601: `YYYY-MM-DD`          |
| `finishedAt`| date    | Actual finish, ISO-8601: `YYYY-MM-DD`         |
| `pageCount` | integer | 1–50000                                       |
| `currentPage` | integer | 0–50000, and not above the book's page count if that is known |

Dates are checked as they would be after the update, so sending only `finishedAt` fails if it is
before the stored `startedAt`. Likewise, `currentPage` is checked against the `pageCount` in the same
request, or else the stored one; above it gives `400 VALIDATION_ERROR` with `validationErrors: null`.
Lowering `pageCount` below the current page is allowed and leaves `currentPage` as it is, so **clamp it
when showing progress**.

#### `BookResponse`

```json
{
  "id": "64f1a2b3c4d5e6f7a8b9c0d1",
  "userId": "uid-abc123",
  "googleBookId": "NggnmAEACAAJ",
  "isbn": "9780134685991",
  "title": "Effective Java",
  "authors": ["Joshua Bloch"],
  "coverImageUrl": "https://books.google.com/...",
  "shelf": "finished",
  "rating": 5,
  "notes": "A must-read for Java developers.",
  "plannedStart": "2026-01-12",
  "plannedFinish": "2026-02-28",
  "startedAt": "2026-01-15",
  "finishedAt": "2026-03-22",
  "pageCount": 416,
  "currentPage": 416,
  "createdAt": "2026-01-10T09:00:00"
}
```

| Field          | Type     | Nullable |
|----------------|----------|----------|
| `id`           | string   | No       |
| `userId`       | string   | No       |
| `googleBookId` | string   | Yes      |
| `isbn`         | string   | Yes      |
| `title`        | string   | No       |
| `authors`      | string[] | Yes      |
| `coverImageUrl`| string   | Yes      |
| `shelf`        | string   | No       |
| `rating`       | integer  | Yes      |
| `notes`        | string   | Yes      |
| `plannedStart` | date     | Yes      |
| `plannedFinish`| date     | Yes      |
| `startedAt`    | date     | Yes      |
| `finishedAt`   | date     | Yes      |
| `pageCount`    | integer  | Yes      |
| `currentPage`  | integer  | Yes      |
| `createdAt`    | datetime | Yes      |

#### Setting dates

`PUT /api/books/{id}/schedule` with a `BookScheduleRequest` sets the planned dates:

```json
{ "plannedStart": "2026-06-01", "plannedFinish": "2026-06-20" }
```

`PUT /api/books/{id}/reading-dates` with a `BookReadingDatesRequest` sets the actual dates:

```json
{ "startedAt": "2026-06-03", "finishedAt": null }
```

Both store **both dates exactly as sent**. Unlike in `BookUpdateRequest`, a `null` or omitted date is
**cleared**, so always send both. Nothing else on the book changes. They return 200 with the updated
`BookResponse`, `400 INVALID_DATE_RANGE` if the finish is before the start (the same day is fine), and
404 `BOOK_NOT_FOUND` if the book isn't the caller's.

#### Clearing a rating or schedule

`DELETE /api/books/{id}/rating` removes the rating, and `DELETE /api/books/{id}/schedule` removes
`plannedStart` and `plannedFinish`, leaving the actual dates alone. Neither takes a request body. Both return 200 with the updated
`BookResponse`, also when there was nothing to clear, and 404 `BOOK_NOT_FOUND` if the book isn't
the caller's.

#### Page-count lookup

`POST /api/books/{id}/page-count/lookup` — no request body, returns `BookResponse`. Looks the
count up on Google Books and saves it if found, replacing the existing value unless that was
changed while the lookup was running. Counts outside 1–50000 are treated as not found. The response
is always the book as currently saved. When nothing is found, the book has no `googleBookId`, or Google Books is unavailable, it still returns 200 with
`pageCount` as it was. Returns 404 `BOOK_NOT_FOUND` if the book isn't the caller's, and
`429 RATE_LIMITED` after too many lookups by the same user (60 per hour by default; books without a
`googleBookId` do not count).

---

### 6.4 Book Search

**No auth required.** At least one of `title`, `author`, `publisher`, and `isbn` is required. A `year`
alone gives `400 VALIDATION_ERROR`, because Google Books cannot search by year.

| Parameter   | Type   | Description                                              |
|-------------|--------|----------------------------------------------------------|
| `title`     | string | Book title (partial match)                               |
| `author`    | string | Author name (partial match)                              |
| `publisher` | string | Publisher name (partial match)                           |
| `year`      | string | 4-digit publication year, to narrow the results of the above; not enough by itself |
| `isbn`      | string | ISBN-10 or ISBN-13 (hyphens/spaces accepted). When supplied, activates ISBN-only mode — other parameters are ignored. |

Results are cached on the server, for 24 hours by default. A client can search 60 times per minute by
default before getting `429 RATE_LIMITED`, so wait for a pause in typing before searching.

#### `BookSearchResult` (array response)

```json
[
  {
    "googleBookId": "NggnmAEACAAJ",
    "isbn": "9780134685991",
    "title": "Effective Java",
    "authors": ["Joshua Bloch"],
    "coverImageUrl": "https://books.google.com/...",
    "publisher": "Addison-Wesley Professional",
    "publishedDate": "2018-01-06",
    "pageCount": 416
  }
]
```

| Field           | Type     | Nullable |
|-----------------|----------|----------|
| `googleBookId`  | string   | Yes      |
| `isbn`          | string   | Yes      |
| `title`         | string   | Yes      |
| `authors`       | string[] | Yes      |
| `coverImageUrl` | string   | Yes      |
| `publisher`     | string   | Yes      |
| `publishedDate` | string   | Yes      |
| `pageCount`     | integer  | Yes      |

> `publishedDate` is a raw string from Google Books (e.g. `"2018"`, `"2018-01"`, or `"2018-01-06"`). Do not assume a fixed format.

#### `BookRatingSummaryResponse`

`GET /api/books/{googleBookId}/ratings` — no auth required. Aggregated across every user who
has saved this book under this Google Books volume id, not just the caller.

```json
{
  "googleBookId": "NggnmAEACAAJ",
  "averageRating": 4.3,
  "ratingCount": 3,
  "distribution": { "1": 0, "2": 0, "3": 0, "4": 2, "5": 1 }
}
```

| Field           | Type                 | Nullable | Description                                        |
|-----------------|----------------------|----------|-----------------------------------------------------|
| `googleBookId`  | string               | No       |                                                      |
| `averageRating` | number               | Yes      | Null when `ratingCount` is 0                        |
| `ratingCount`   | integer              | No       | Number of users who have rated this book            |
| `distribution`  | object (string→int)  | No       | Keys `"1"`–`"5"`; always present, zero-filled       |

---

### 6.5 Reading Tests

#### Reading Test Status Lifecycle

```
start → IN_PROGRESS → (complete) → SUBMITTED → (daily-plan) → SCORED
```

Only one `IN_PROGRESS` or `DRAFT` test may exist per user at a time.

#### `ReadingTestCompletionRequest`

```json
{
  "sampleReadSeconds": 75,
  "bookEntryIds": ["64f1a2b3c4d5e6f7a8b9c0d1", "64f1a2b3c4d5e6f7a8b9c0d2"]
}
```

| Field             | Type     | Required | Constraint                          |
|-------------------|----------|----------|-------------------------------------|
| `sampleReadSeconds` | integer | **Yes** | Positive integer; 400 if so large that the speed rounds to 0 |
| `bookEntryIds`    | string[] | No       | No blanks, no duplicates            |

Omitting `bookEntryIds` (or sending `null` or `[]`) gives empty `bookPlans` and zero totals.
Completing also saves `wordsPerMinute` on the user. Estimates use each book's stored `pageCount`;
Google Books is not called.

#### `ReadingTestDailyPlanRequest`

```json
{
  "dailyReadingMinutes": 45
}
```

| Field                 | Type    | Required | Constraint      |
|-----------------------|---------|----------|-----------------|
| `dailyReadingMinutes` | integer | **Yes**  | Positive integer |

Also saves `dailyReadingMinutes` on the user (capped at 1440). Works for tests without `bookPlans`.

#### `ReadingTestResponse`

```json
{
  "id": "65a1b2c3d4e5f6a7b8c9d0e1",
  "status": "SCORED",
  "promptText": "On a bright morning, Lina stepped out...",
  "promptWordCount": 250,
  "sampleReadSeconds": 75,
  "wordsPerMinute": 200.0,
  "selectedBookEntryIds": ["64f1a2b3c4d5e6f7a8b9c0d1"],
  "bookPlans": [
    {
      "bookEntryId": "64f1a2b3c4d5e6f7a8b9c0d1",
      "title": "Effective Java",
      "pageCount": 416,
      "isPageCountEstimate": false,
      "estimatedHours": 10.4,
      "estimatedDays": 0.43,
      "estimatedDaysAtDailyReading": 13.87
    }
  ],
  "totalEstimatedHours": 10.4,
  "totalEstimatedDays": 0.43,
  "totalEstimatedDurationDays": 0,
  "totalEstimatedDurationHours": 10.4,
  "dailyReadingMinutes": 45,
  "totalEstimatedDaysAtDailyReading": 13.87,
  "startedAt": "2026-05-16T09:00:00",
  "submittedAt": "2026-05-16T09:02:00",
  "createdAt": "2026-05-16T09:00:00",
  "updatedAt": "2026-05-16T09:05:00"
}
```

| Field                           | Type                   | Nullable | Notes                                          |
|---------------------------------|------------------------|----------|------------------------------------------------|
| `id`                            | string                 | No       |                                                |
| `status`                        | string (enum)          | No       | `IN_PROGRESS`, `SUBMITTED`, `SCORED`           |
| `promptText`                    | string                 | Yes      | Present after `start`; the passage to read     |
| `promptWordCount`               | integer                | Yes      |                                                |
| `sampleReadSeconds`             | integer                | Yes      | Present after `complete`                       |
| `wordsPerMinute`                | number                 | Yes      | Calibrated reading speed; present after `complete` |
| `selectedBookEntryIds`          | string[]               | No       | Empty list before `complete`                   |
| `bookPlans`                     | `BookPlanResponse[]`   | No       | Empty list before `complete`, or when no books were selected |
| `totalEstimatedHours`           | number                 | Yes      | Present after `complete`                       |
| `totalEstimatedDays`            | number                 | Yes      | Present after `complete`                       |
| `totalEstimatedDurationDays`    | integer                | Yes      | Whole-day component of total duration          |
| `totalEstimatedDurationHours`   | number                 | Yes      | Remaining hours component of total duration    |
| `dailyReadingMinutes`           | integer                | Yes      | Present after `daily-plan`                     |
| `totalEstimatedDaysAtDailyReading` | number              | Yes      | Present after `daily-plan`                     |
| `startedAt`                     | datetime               | Yes      |                                                |
| `submittedAt`                   | datetime               | Yes      | Present after `complete`                       |
| `createdAt`                     | datetime               | Yes      |                                                |
| `updatedAt`                     | datetime               | Yes      |                                                |

#### `BookPlanResponse` (nested in `bookPlans`)

| Field                       | Type    | Nullable | Notes                                                              |
|-----------------------------|---------|----------|--------------------------------------------------------------------|
| `bookEntryId`               | string  | No       |                                                                    |
| `title`                     | string  | No       |                                                                    |
| `pageCount`                 | integer | No       | The book's stored `pageCount`, or a fallback of 300 if it has none   |
| `isPageCountEstimate`       | boolean | No       | `true` when the book had no page count; show estimate indicator     |
| `estimatedHours`            | number  | No       | Rounded to 2 decimal places                                        |
| `estimatedDays`             | number  | No       | Rounded to 2 decimal places                                        |
| `estimatedDaysAtDailyReading` | number | Yes     | Present after `daily-plan` is applied                              |

**`isPageCountEstimate` guidance:** When `true`, display a UI indicator such as
`"~10.4 hours (estimated — page count unavailable)"`. The 300-page fallback represents a
typical novel length (260–350 pages). To replace it, set `pageCount` on the book or call the
[page-count lookup](#page-count-lookup); existing `bookPlans` are snapshots and do not change.

---

## 7. Sample Requests & Responses

### User Flow

#### Register

```http
POST /api/auth/register
Content-Type: application/json

{"email": "jane@example.com", "password": "correct-password", "displayName": "Jane Smith"}
```

```json
{
  "accessToken": "eyJhbGciOiJIUzM4NCJ9...",
  "refreshToken": "wubpafIF8Gp2N5CVOYZMbUBVQNEESgWtrqQmUo88tIA",
  "tokenType": "Bearer",
  "expiresInSeconds": 3600
}
```

A user profile is created in this call — there is no separate "first login creates a profile"
step anymore. Subsequent sessions use `POST /api/auth/login` with the same shape.

#### Get profile

```http
GET /api/users/me
Authorization: Bearer <token>
```

```json
{
  "id": "uid-abc123",
  "email": "jane@example.com",
  "displayName": "Jane Smith",
  "totalBooks": 3,
  "wordsPerMinute": null,
  "dailyReadingMinutes": null,
  "createdAt": "2026-01-10T09:00:00",
  "updatedAt": "2026-05-16T10:00:00",
  "lastLoginAt": "2026-05-16T10:00:00"
}
```

---

### Book Shelf Flow

#### 1. Search for a book (no auth needed)

```http
GET /api/books/search?title=Effective+Java&author=Bloch
```

```json
[
  {
    "googleBookId": "NggnmAEACAAJ",
    "isbn": "9780134685991",
    "title": "Effective Java",
    "authors": ["Joshua Bloch"],
    "coverImageUrl": "https://books.google.com/...",
    "publisher": "Addison-Wesley Professional",
    "publishedDate": "2018-01-06",
    "pageCount": 416
  }
]
```

#### 2. Save to shelf

```http
POST /api/books
Authorization: Bearer <token>
Content-Type: application/json

{
  "googleBookId": "NggnmAEACAAJ",
  "isbn": "978-0134685991",
  "title": "Effective Java",
  "authors": ["Joshua Bloch"],
  "coverImageUrl": "https://books.google.com/...",
  "shelf": "reading",
  "pageCount": 416
}
```

```json
HTTP 201 Created

{
  "id": "64f1a2b3c4d5e6f7a8b9c0d1",
  "userId": "uid-abc123",
  "googleBookId": "NggnmAEACAAJ",
  "isbn": "9780134685991",
  "title": "Effective Java",
  "authors": ["Joshua Bloch"],
  "coverImageUrl": "https://books.google.com/...",
  "shelf": "reading",
  "rating": null,
  "notes": null,
  "plannedStart": null,
  "plannedFinish": null,
  "startedAt": null,
  "finishedAt": null,
  "pageCount": 416,
  "currentPage": null,
  "createdAt": "2026-05-16T10:00:00"
}
```

#### 3. Mark as finished with rating

```http
PUT /api/books/64f1a2b3c4d5e6f7a8b9c0d1
Authorization: Bearer <token>
Content-Type: application/json

{
  "shelf": "finished",
  "rating": 5,
  "finishedAt": "2026-05-16"
}
```

```json
HTTP 200 OK

{
  "id": "64f1a2b3c4d5e6f7a8b9c0d1",
  "shelf": "finished",
  "rating": 5,
  "finishedAt": "2026-05-16",
  ...
}
```

#### 4. Browse finished shelf

```http
GET /api/shelves/finished?page=0&size=20
Authorization: Bearer <token>
```

```json
{
  "content": [ { ... } ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

---

### Reading Test Flow

#### 1. Start test

```http
POST /api/reading-tests/start
Authorization: Bearer <token>
```

```json
HTTP 201 Created

{
  "id": "65a1b2c3d4e5f6a7b8c9d0e1",
  "status": "IN_PROGRESS",
  "promptText": "On a bright morning, Lina stepped out onto the balcony...",
  "promptWordCount": 250,
  "bookPlans": [],
  "selectedBookEntryIds": [],
  ...
}
```

Display `promptText` to the user. Start a timer when they begin reading.

#### 2. Complete test

`bookEntryIds` is optional.

```http
POST /api/reading-tests/65a1b2c3d4e5f6a7b8c9d0e1/complete
Authorization: Bearer <token>
Content-Type: application/json

{
  "sampleReadSeconds": 75,
  "bookEntryIds": ["64f1a2b3c4d5e6f7a8b9c0d1"]
}
```

```json
HTTP 200 OK

{
  "id": "65a1b2c3d4e5f6a7b8c9d0e1",
  "status": "SUBMITTED",
  "wordsPerMinute": 200.0,
  "bookPlans": [
    {
      "bookEntryId": "64f1a2b3c4d5e6f7a8b9c0d1",
      "title": "Effective Java",
      "pageCount": 416,
      "isPageCountEstimate": false,
      "estimatedHours": 10.4,
      "estimatedDays": 0.43,
      "estimatedDaysAtDailyReading": null
    }
  ],
  "totalEstimatedHours": 10.4,
  "totalEstimatedDays": 0.43,
  "totalEstimatedDurationDays": 0,
  "totalEstimatedDurationHours": 10.4,
  ...
}
```

Check `isPageCountEstimate` per book plan. If `true`, show an estimate disclaimer.

#### 3. Apply daily reading plan (optional)

```http
POST /api/reading-tests/65a1b2c3d4e5f6a7b8c9d0e1/daily-plan
Authorization: Bearer <token>
Content-Type: application/json

{
  "dailyReadingMinutes": 45
}
```

```json
HTTP 200 OK

{
  "status": "SCORED",
  "dailyReadingMinutes": 45,
  "bookPlans": [
    {
      "estimatedDaysAtDailyReading": 13.87,
      ...
    }
  ],
  "totalEstimatedDaysAtDailyReading": 13.87,
  ...
}
```

---

## 8. Error Code Reference

Use the `code` field in error responses for deterministic frontend handling.

### 400 — Validation / Bad Request

| Code                            | Trigger                                                          |
|---------------------------------|------------------------------------------------------------------|
| `VALIDATION_ERROR`              | Bean validation failed (missing required field, format error, value too long, NUL character, year outside 1–9999), `currentPage` is above the page count, or a search has no title, author, publisher, or ISBN |
| `INVALID_PAGINATION_PARAMS`     | `page < 0` or `size < 1` or `size > 100`                       |
| `INVALID_SHELF`                 | Shelf name not in `[reading, finished, want-to-read]`            |
| `INVALID_RATING`                | Rating outside 1–5                                               |
| `INVALID_ISBN`                  | ISBN format invalid or normalisation failed                      |
| `INVALID_DATE_RANGE`            | A book's finish date is before its start date, or `from` is after `to` in list filters |
| `INVALID_RESET_TOKEN`           | Password reset token is unknown, expired, used, or replaced      |
| `INVALID_CURRENT_PASSWORD`      | Current password is wrong, or missing when changing the email    |
| `READING_TEST_MISSING_METADATA` | (reserved; books without a Google Books ID are accepted)        |
| `READING_TEST_MISSING_PAGE_COUNT` | (reserved; currently falls back to estimate, not error)        |

### 404 — Not Found

| Code                   | Trigger                                                      |
|------------------------|--------------------------------------------------------------|
| `USER_NOT_FOUND`       | Authenticated user not in database (deleted or first-login race) |
| `BOOK_NOT_FOUND`       | Book ID not found for the authenticated user                  |
| `READING_TEST_NOT_FOUND` | Reading test ID not found for the authenticated user        |

### 409 — Conflict

| Code                         | Trigger                                                       |
|------------------------------|---------------------------------------------------------------|
| `BOOK_ALREADY_ON_SHELF`      | Same book (by ISBN, in either form, or googleBookId) already saved, also when changing a book's ISBN |
| `IMPORT_IN_PROGRESS`         | The user has another import running. Safe to retry after a second or two |
| `ACTIVE_READING_TEST_EXISTS` | User already has a `DRAFT` or `IN_PROGRESS` test              |
| `INVALID_READING_TEST_STATE` | Test is not in the state required for the requested operation |
| `DUPLICATE_EMAIL`            | Email address already registered to another user              |

### 429 — Too Many Requests

| Code            | Trigger                                                                 |
|-----------------|---------------------------------------------------------------------------|
| `RATE_LIMITED`  | Too many `POST /api/auth/login` or `/register` calls from the same client (an IPv4 address or IPv6 /64 network) within the window (default 10 per 60s, see [deployment.md](deployment.md)) |
| `RATE_LIMITED`  | Too many calls to one of the password reset or change endpoints from the same client (default 10 per 5 min) |
| `RATE_LIMITED`  | Too many wrong current passwords for the same user, when changing the password or email (default 5 per 15 min) |
| `RATE_LIMITED`  | Too many `GET /api/books/search` calls from the same client (default 60 per minute) |
| `RATE_LIMITED`  | Too many page-count lookups by the same user (default 60 per hour) |
| `RATE_LIMITED`  | Too many `POST /api/books/import` calls by the same user (default 300 per hour) |

### 503 — Service Unavailable

| Code                      | Trigger                                         |
|---------------------------|-------------------------------------------------|
| `GOOGLE_BOOKS_UNAVAILABLE`| `GET /api/books/search` failed to reach Google Books API |
| `PASSWORD_RESET_UNAVAILABLE` | `POST /api/auth/password-reset/request` when the server has no email configuration, for any address |

> **Note:** `POST /api/reading-tests/{id}/complete` never calls Google Books. A book
> without a stored `pageCount` gets a 300-page fallback and `isPageCountEstimate: true`.
> `POST /api/books` and the page-count lookup do call it, but succeed without a page count
> when it is unavailable.

---

## 9. Environment Variable Reference

The backend's environment variables (database connection, JWT secret, token lifetimes,
Google Books key) are a deployment concern, not a frontend-integration one — see
[deployment.md](deployment.md) for the full reference.

The one setting that matters for frontend integration is **`APP_CORS_ALLOWED_ORIGINS`**:
your dev/prod frontend origin must be in that list, or every request will be blocked by
CORS before it reaches the API. Locally it defaults to `http://localhost:3000`.

---

## 10. API Versioning Strategy

### Current State

The API is **unversioned** (no `/v1/` prefix). This is appropriate while the frontend
and backend are developed in-house and deployed together.

### Policy for Introducing Breaking Changes

A change is **breaking** if it:
- Removes a field from a response body
- Renames a field in a request or response body
- Changes the type of an existing field
- Removes or renames an endpoint
- Changes the semantics of an existing field (e.g. a field that was optional becomes required)

A change is **non-breaking** if it:
- Adds a new optional field to a response body
- Adds a new endpoint
- Adds a new optional query parameter with a safe default
- Adds a new error code for a previously unhandled case

### Migration Plan (when versioning becomes necessary)

1. **Add a `v2` path prefix** for the changed endpoint(s), e.g. `GET /api/v2/shelves`
2. Keep the `v1` path operating unchanged until all frontend consumers have migrated
3. Deprecate `v1` with a response header: `Deprecation: true`
4. Remove `v1` after a confirmed cutover with a defined sunset date

Until a breaking change is needed, no version prefix will be added. Adding fields to
responses (additive changes) is always safe and does not require versioning.
