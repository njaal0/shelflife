# Deployment & Production Configuration

Environment variables, CORS rules, startup validation, and troubleshooting for running
ShelfLife outside the `local` profile. For the API contract itself, see
[frontend-handoff.md](frontend-handoff.md).

## Required Environment Variables

| Variable                            | Description                                                           | Example                           |
|-------------------------------------|-----------------------------------------------------------------------|-----------------------------------|
| `DATABASE_URL`                      | PostgreSQL JDBC connection string (required)                          | `jdbc:postgresql://db.example.com:5432/shelflife` |
| `DATABASE_USERNAME`                 | PostgreSQL username (required)                                        | `shelflife`                       |
| `DATABASE_PASSWORD`                 | PostgreSQL password (required)                                        | `***`                             |
| `JWT_SECRET`                        | HMAC signing secret for access tokens — at least 32 characters (required) | a long random string, e.g. from `openssl rand -base64 48` |
| `APP_CORS_ALLOWED_ORIGINS`          | Comma-separated list of allowed frontend origins (required)          | `https://myapp.com,https://staging.myapp.com` |
| `GOOGLE_BOOKS_API_KEY`              | Google Books API key for authenticated requests (recommended)        | `AIza...`                         |

## Optional Environment Variables

| Variable                              | Default | Description                                         |
|-----------------------------------------|---------|-------------------------------------------------------|
| `JWT_ACCESS_TOKEN_TTL_MINUTES`        | `60`    | Access token lifetime                                |
| `JWT_REFRESH_TOKEN_TTL_DAYS`          | `30`    | Refresh token lifetime                               |
| `APP_RATE_LIMIT_AUTH_MAX_ATTEMPTS`    | `10`    | Max `/api/auth/login` or `/register` calls per window, per client IP |
| `APP_RATE_LIMIT_AUTH_WINDOW_SECONDS`  | `60`    | Sliding window length for the above                  |

Rate limiting is tracked in memory per instance — fine for a single-instance deployment, but it
won't be shared across multiple instances behind a load balancer.

### Local Development Overrides

| Variable                     | Default (local profile)                      | Description                              |
|------------------------------|-----------------------------------------------|-------------------------------------------|
| `DATABASE_URL`               | `jdbc:postgresql://localhost:5432/shelflife`  | Override for a remote dev DB              |
| `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `shelflife` / `shelflife`         | Override for a remote dev DB              |
| `APP_CORS_ALLOWED_ORIGINS`   | `http://localhost:3000`                       | Override for a different frontend dev port |
| `GOOGLE_BOOKS_API_KEY`       | _(empty — lower quota)_                       | Use a key in local development            |

## CORS Configuration

**CORS (Cross-Origin Resource Sharing)** is required for frontend applications to communicate with the backend.

#### Local Development
Configured in `application-local.yml` to allow localhost development:
```yaml
app:
  cors:
    allowed-origins:
      - http://localhost:3000
      - http://localhost:3001
      - http://127.0.0.1:3000
```

#### Production Deployment
Set `APP_CORS_ALLOWED_ORIGINS` to exact frontend URLs. Examples:
- Single origin: `https://shelflife.example.com`
- Multiple origins: `https://shelflife.example.com,https://staging.shelflife.example.com`

**Important CORS Rules:**
- Wildcards (`*`) are **not allowed** when credentials are enabled (security requirement)
- Localhost origins are **not allowed** outside local profile (security requirement)
- Origins must be exact matches (scheme + domain + port)
- Trailing slashes are normalized (both `https://example.com` and `https://example.com/` match)

**CORS Validation Errors:**
If CORS origins are misconfigured, the application fails to start with error:
```
IllegalStateException: app.cors.allowed-origins must contain at least one origin
```

## Startup Validation

The application validates configuration at startup and fails fast if issues are detected:

| Condition | Error Message |
|-----------|---------------|
| Missing `JWT_SECRET` outside `local` profile | `jwt.secret must be configured outside local profile` |
| `JWT_SECRET` shorter than 32 characters outside `local` profile | `jwt.secret must be at least 32 characters outside local profile` |
| Missing `APP_CORS_ALLOWED_ORIGINS` | `app.cors.allowed-origins must contain at least one origin` |
| Wildcard in CORS origins | `app.cors.allowed-origins must not contain wildcard '*'` |
| Localhost in CORS origins | `app.cors.allowed-origins must not contain localhost origins outside local profile` |
| Mixed `local` + non-local profiles | `The local profile must not be combined with non-local profiles` |

**Pre-deployment checklist:**
- [ ] `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` set to a production PostgreSQL instance
- [ ] `JWT_SECRET` set to a random value of at least 32 characters, different from any local/dev value, not committed to the repo
- [ ] `GOOGLE_BOOKS_API_KEY` set (if higher quota needed)
- [ ] `APP_CORS_ALLOWED_ORIGINS` set to production frontend URL(s) only
- [ ] No `spring.profiles.active=local` in production environment
- [ ] Application starts without IllegalStateException errors

## Troubleshooting

**Port 8080 already in use:**
```bash
mvn spring-boot:run -Dspring-boot.run.profiles=local -Dspring-boot.run.arguments="--server.port=8888"
```

**PostgreSQL connection refused:**
```bash
# Verify PostgreSQL is running
# If local via Homebrew: brew services list
# If Docker: check the container is up
# If hosted: verify DATABASE_URL/DATABASE_USERNAME/DATABASE_PASSWORD

psql "postgresql://shelflife:shelflife@localhost:5432/shelflife" -c "\dt"
```

**Flyway migration checksum/validation errors:**
- Never hand-edit an already-applied migration file under `src/main/resources/db/migration` — add a new `V{n}__description.sql` file instead
- On a throwaway local database, you can drop and recreate it to let Flyway re-apply from scratch

**"jwt.secret must be configured outside local profile" on startup:**
- Only relevant outside the `local` profile; `application-local.yml` ships a dev-only default
- Set `JWT_SECRET` to a random value of at least 32 characters

**401 on every authenticated request:**
- Confirm you're sending an access token (not the refresh token) in the `Authorization: Bearer <token>` header
- Access tokens expire after `JWT_ACCESS_TOKEN_TTL_MINUTES` (default 60 min) — call `POST /api/auth/refresh` to get a new one

**CORS errors from frontend:**
- Verify frontend origin is in CORS allowed-origins (e.g., `http://localhost:3000`)
- If using a different frontend port, add it to `application-local.yml`
