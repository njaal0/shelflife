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

- **Book Search**: Public Google Books search by title, author, publisher, year, or ISBN
- **Library**: One bookcase with "Reading", "Want to read", and "Finished" shelves; pick a spine to rate it, add notes, or set dates
- **Ratings**: Rate a book 1-5 stars; see the community average and distribution across every user who's saved it
- **Reading Speed Planner**: A short timed test calibrates your words-per-minute, then estimates how long the books you pick will take
- **Reading Calendar**: Schedule a book onto a month calendar using that estimate; see it as a continuous span from start to finish
- **User Profiles**: Email/password accounts with JWT auth and profile management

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

# Run — Flyway applies schema migrations automatically
mvn spring-boot:run -Dspring-boot.run.profiles=local
```

The `local` profile needs no further setup: it ships a dev-only JWT secret and allows CORS
from `http://localhost:3000`. Authentication works exactly as it does in production — there's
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
cd frontend && npm run build   # frontend type-check + build
```

Having trouble? See [docs/deployment.md](docs/deployment.md#troubleshooting) for Postgres,
Flyway, CORS, and JWT-secret issues.
