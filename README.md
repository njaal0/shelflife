# ShelfLife

ShelfLife is a personal bookshelf and reading planner: search for books, track them across
shelves, rate them and see how others rated them, calibrate your reading speed, and schedule
what to read next on a calendar built from that estimate.

A Spring Boot + PostgreSQL backend (this directory) and a React + Vite frontend
([`frontend/`](frontend)).

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/landing.png" alt="Landing page, with a small reading test you can try before signing up" width="420"><br><sub>Landing page, with a small reading test you can try before signing up</sub></td>
    <td align="center"><img src="docs/screenshots/shelves.png" alt="Library: your books as spines, with details beside the shelf" width="420"><br><sub>Library: your books as spines, with details beside the shelf</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/shelves-dark.png" alt="Library in the dark theme" width="420"><br><sub>Library in the dark theme</sub></td>
    <td align="center"><img src="docs/screenshots/add-a-book.png" alt="Add a book from the search box on any page" width="420"><br><sub>Add a book from the search box on any page</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/reading-speed-1.png" alt="Reading speed test: how it works" width="420"><br><sub>Reading speed test: how it works</sub></td>
    <td align="center"><img src="docs/screenshots/reading-speed-2.png" alt="Reading speed test: the clock runs while you read" width="420"><br><sub>Reading speed test: the clock runs while you read</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/calendar.png" alt="Calendar: schedule a book from your reading estimate" width="420"><br><sub>Calendar: schedule a book from your reading estimate</sub></td>
    <td align="center"><img src="docs/screenshots/profile.png" alt="Profile" width="420"><br><sub>Profile</sub></td>
  </tr>
</table>

## Features

- **Book Search**: Public Google Books search by title, author, or publisher, optionally narrowed by year, or by ISBN; answers are cached to spare the Google quota
- **Goodreads Import**: Bring your library over from a Goodreads export, with a preview first and no duplicates
- **Library**: One bookcase with "Reading", "Want to read", and "Finished" shelves; pick a spine to rate it, add notes, or set dates
- **Reading Progress**: Record the page you have reached and when you actually started and finished, separately from what you planned
- **Ratings**: Rate a book 1-5 stars; see the community average and distribution across every user who's saved it
- **Reading Speed Planner**: A short timed test calibrates your words-per-minute, then estimates how long any book with a page count will take you
- **Reading Calendar**: Schedule a book onto a month calendar using that estimate; see it as a continuous span from start to finish
- **User Profiles**: Email/password accounts with JWT auth, password reset by email, and profile management

## Tech Stack

**Backend**
- Java 17, Spring Boot 3
- PostgreSQL via Spring Data JPA, with Flyway migrations
- Spring Security with self-issued JWT access/refresh tokens
- Google Books API integration

**Frontend** ([`frontend/`](frontend))
- React + TypeScript + Vite
- Plain REST calls to the backend — no framework-specific code, chosen so it can be wrapped with Capacitor for a mobile build later

## Documentation

- **API contract** (endpoint matrix, request/response shapes, error codes) — the reference for integrating against this backend: [docs/frontend-handoff.md](docs/frontend-handoff.md)
- **Deployment & environment variables** (production config, CORS, startup validation, troubleshooting): [docs/deployment.md](docs/deployment.md)
- **Reading-test design notes**: [docs/reading-test-backend-design.md](docs/reading-test-backend-design.md)
- **Frontend structure**: [frontend/README.md](frontend/README.md)

## Quickstart

### Backend

Prerequisites: Java 17+, Maven 3.8+, PostgreSQL.

```bash
# Postgres — Homebrew example (see docs/deployment.md for Docker/hosted options)
brew install postgresql@16 && brew services start postgresql@16
createuser shelflife --pwprompt && createdb shelflife -O shelflife

# Local settings (git ignores the copy)
cp src/main/resources/application-local.yml.example src/main/resources/application-local.yml

# Run — Flyway applies schema migrations automatically
mvn spring-boot:run -Dspring-boot.run.profiles=local
```

The copied `local` profile needs no changes: it has a dev-only JWT secret, allows CORS from
`http://localhost:3000`, and writes password reset links to the log. Authentication works exactly as it does in production — there's
no bypass, so register a user to get a token:

```bash
curl -X POST http://localhost:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"correct-password"}'
# => {"accessToken": "...", "refreshToken": "...", "tokenType": "Bearer", "expiresInSeconds": 3600}
```

Interactive API docs: http://localhost:8080/swagger-ui.html

### Frontend

```bash
cd frontend
npm install
cp .env.example .env   # points at http://localhost:8080 by default
npm run dev            # http://localhost:3000
```

### Running Tests

```bash
mvn test                       # backend
cd frontend && npm test        # frontend
npm run build                  # frontend type-check + build
```

Without further setup, `mvn test` skips the integration tests that need a real Postgres. To run
them too, create a separate database and point `TEST_DATABASE_URL` at it:

```bash
createdb shelflife_test -O shelflife
TEST_DATABASE_URL=jdbc:postgresql://localhost:5432/shelflife_test \
TEST_DATABASE_USERNAME=shelflife \
TEST_DATABASE_PASSWORD=shelflife \
mvn test
```

These tests **delete all data** in that database, so they refuse to run unless its name ends in
`_test`. They never use `DATABASE_URL`. The username and password default to
`shelflife`. CI always runs them.

Having trouble? See [docs/deployment.md](docs/deployment.md#troubleshooting) for Postgres,
Flyway, CORS, and JWT-secret issues.
