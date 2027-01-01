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
| `APP_RATE_LIMIT_AUTH_MAX_ATTEMPTS`    | `10`    | Max `/api/auth/login` or `/register` calls per window, per client |
| `APP_RATE_LIMIT_AUTH_WINDOW_SECONDS`  | `60`    | Sliding window length for the above                  |
| `APP_RATE_LIMIT_PASSWORD_MAX_ATTEMPTS` | `10`   | Max calls to each password reset or change endpoint per window, per client |
| `APP_RATE_LIMIT_PASSWORD_WINDOW_SECONDS` | `300` | Window length for the above                          |
| `APP_RATE_LIMIT_CURRENT_PASSWORD_MAX_ATTEMPTS` | `5` | Max wrong current passwords per window, per user, when changing the password or email |
| `APP_RATE_LIMIT_CURRENT_PASSWORD_WINDOW_SECONDS` | `900` | Window length for the above                  |
| `APP_RATE_LIMIT_RESET_EMAIL_MAX_ATTEMPTS` | `3` | Max password reset emails per window, per address   |
| `APP_RATE_LIMIT_RESET_EMAIL_WINDOW_SECONDS` | `0` | Window length for the above. `0` means the lifetime of a reset link, and longer windows are cut to that: otherwise anyone could use up an address's emails and leave its owner without a working link |
| `APP_RATE_LIMIT_SEARCH_MAX_ATTEMPTS`  | `60`    | Max `GET /api/books/search` calls per window, per client |
| `APP_RATE_LIMIT_SEARCH_WINDOW_SECONDS` | `60`   | Window length for the above                          |
| `APP_RATE_LIMIT_PAGE_COUNT_LOOKUP_MAX_ATTEMPTS` | `60` | Max page-count lookups per window, per user  |
| `APP_RATE_LIMIT_PAGE_COUNT_LOOKUP_WINDOW_SECONDS` | `3600` | Window length for the above              |
| `APP_RATE_LIMIT_IMPORT_MAX_ATTEMPTS`  | `300`   | Max `POST /api/books/import` calls per window, per user. Each holds up to 200 books |
| `APP_RATE_LIMIT_IMPORT_WINDOW_SECONDS` | `3600` | Window length for the above                          |
| `APP_SEARCH_CACHE_TTL_MINUTES`        | `1440`  | How long Google Books search results are remembered. `0` turns the cache off |
| `APP_SEARCH_CACHE_MAX_ENTRIES`        | `1000`  | Number of searches to remember; the least recently used are dropped first. `0` turns the cache off |
| `APP_RATE_LIMIT_TRUSTED_PROXY_COUNT`  | `0`     | Number of proxies in front of the app. **Must be set behind a proxy**, see below |

Rate limiting and the search cache are kept in memory per instance — fine for a single-instance
deployment, but they won't be shared across multiple instances behind a load balancer.

The import limit leaves room for a library of 10,000 books: 50 full requests, or up to about 200 when
long notes make the requests smaller. In addition, each user can run only one import at a time. That is
also tracked per instance, and not configurable.

The search limit and cache protect the Google Books quota, which all users share. Searches answered
from the cache count towards the limit too. Failed searches are never cached.

A client is an IPv4 address or an IPv6 /64 network, since one customer usually gets at least a whole
/64. Each limit counts up to 50,000 clients, users, or addresses separately. Beyond that, for example
during an attack from many networks, those already counted keep their counts, and new ones share 1,000
counters. New clients may then be refused because of others, until idle entries are removed (within
about two windows of the attack ending).

### Email for Password Resets

Password reset emails go through any SMTP server. Without these variables the app starts normally,
logs a warning, and answers reset requests with `503 PASSWORD_RESET_UNAVAILABLE`.

| Variable          | Default | Description                                                            |
|-------------------|---------|------------------------------------------------------------------------|
| `SMTP_HOST`       | _(empty)_ | SMTP server. Empty turns password reset off                          |
| `SMTP_PORT`       | `587`   | SMTP port                                                              |
| `SMTP_USERNAME`   | _(empty)_ | Leave empty for a server without login                               |
| `SMTP_PASSWORD`   | _(empty)_ | Password or API key for the SMTP server                              |
| `SMTP_STARTTLS`   | `true`  | Encrypt with STARTTLS, and refuse to send if the server does not offer it |
| `SMTP_IMPLICIT_TLS` | `false` | Use TLS from the start of the connection, for servers that only offer port 465. `SMTP_STARTTLS` then has no effect |
| `APP_MAIL_FROM`   | _(empty)_ | Sender address; required with `SMTP_HOST`. Your provider must allow it |
| `APP_FRONTEND_URL` | _(empty)_ | Public address of the frontend, used for the link; required with `SMTP_HOST` |
| `APP_PASSWORD_RESET_TOKEN_TTL_MINUTES` | `30` | How long a reset link works                          |

For example:

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USERNAME=shelflife
SMTP_PASSWORD='***'
APP_MAIL_FROM='ShelfLife <no-reply@shelflife.example.com>'
APP_FRONTEND_URL=https://shelflife.example.com
```

Use a port with STARTTLS, usually 587. If your server only offers port 465, which uses TLS from the
start, set both `SMTP_PORT=465` and `SMTP_IMPLICIT_TLS=true`. Set `SMTP_STARTTLS=false` without
`SMTP_IMPLICIT_TLS=true` only for a server on the same machine or a trusted network: the emails
contain links that can take over an account.

A failed email does not affect the response. It is logged with the types of the errors only, since
a mail server's message can quote the link.

A password reset or change revokes the user's refresh tokens, but access tokens already issued stay
valid until they expire. Lower `JWT_ACCESS_TOKEN_TTL_MINUTES` to shorten that.

### Rate Limiting Behind a Proxy

**If the app runs behind a reverse proxy, load balancer, or CDN, you must set
`APP_RATE_LIMIT_TRUSTED_PROXY_COUNT`.** With the default of `0`, the app uses the address that
connects to it. Behind a proxy that is the proxy's address for every request, so **all users share
one limit** and a few logins can lock everyone out.

Set it to the number of proxies each request passes through, for example `1` for a single nginx or
load balancer, or `2` for a CDN in front of a load balancer. Each proxy must append the address it
received the request from, without a port, to `X-Forwarded-For`. The app then uses the Nth address
from the right. If that is not an IP address, it uses the address that connected to it, so a proxy
that adds a port makes all users share one limit.

- **Too high:** clients can fake their address and dodge the limit.
- **Too low:** users share a limit, because the address used is one of your own proxies.
- **Reachable directly as well:** clients that bypass the proxy can fake the header, so only let
  the proxy connect to the app.

`server.forward-headers-strategy` is set to `none` so that Spring Boot does not rewrite these
addresses first. Leave it that way.

### Request Size Behind a Proxy

Imports are by far the largest requests. The app does not limit the size of a JSON body itself, so the
proxy should, but not below what an import needs:

- **The ShelfLife frontend** keeps each request under about 900 KB, so a limit of **1 MB** is enough.
  That is the default of nginx (`client_max_body_size 1m`).
- **Other API clients** can send 200 books with notes of 5,000 characters each. In UTF-8 a character
  takes up to 3 bytes in most non-Latin scripts, so the notes alone can reach 3 MB. Allow **5 MB** for
  these, for example `client_max_body_size 5m;` in nginx.

A proxy that refuses a request usually answers `413` with a body of its own, not the JSON error format
of the API.

### Local Development Overrides

| Variable                     | Default (local profile)                      | Description                              |
|------------------------------|-----------------------------------------------|-------------------------------------------|
| `DATABASE_URL`               | `jdbc:postgresql://localhost:5432/shelflife`  | Override for a remote dev DB              |
| `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `shelflife` / `shelflife`         | Override for a remote dev DB              |
| `APP_CORS_ALLOWED_ORIGINS`   | `http://localhost:3000`                       | Override for a different frontend dev port |
| `GOOGLE_BOOKS_API_KEY`       | _(empty — lower quota)_                       | Use a key in local development            |
| `APP_FRONTEND_URL`           | `http://localhost:3000`                       | Override for a different frontend dev port |
| `SMTP_HOST`                  | _(empty)_                                     | When empty, password reset links are written to the log instead of emailed. Set it, with `APP_MAIL_FROM`, to send real email |

## CORS Configuration

**CORS (Cross-Origin Resource Sharing)** is required for frontend applications to communicate with the backend.

#### Local Development
Configured in `application-local.yml` (copied from `application-local.yml.example`, see the README) to allow localhost development:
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
- [ ] `APP_RATE_LIMIT_TRUSTED_PROXY_COUNT` set to the number of proxies in front of the app, if any
- [ ] Proxies in front of the app, if any, accept request bodies of at least 1 MB
- [ ] `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `APP_MAIL_FROM` set, or password reset knowingly left off
- [ ] `APP_FRONTEND_URL` set to the public `https://` address of the frontend
- [ ] No "Password reset is unavailable" warning at startup, and a test reset email arrives
- [ ] No `spring.profiles.active=local` in production environment (it writes reset links to the log)
- [ ] Application starts without IllegalStateException errors

## Troubleshooting

**Importing books fails with 413:**
- A proxy in front of the app refuses the request size, see [Request Size Behind a Proxy](#request-size-behind-a-proxy)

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
- Only relevant outside the `local` profile; `application-local.yml`, copied from `application-local.yml.example`, has a dev-only default
- Set `JWT_SECRET` to a random value of at least 32 characters

**401 on every authenticated request:**
- Confirm you're sending an access token (not the refresh token) in the `Authorization: Bearer <token>` header
- Access tokens expire after `JWT_ACCESS_TOKEN_TTL_MINUTES` (default 60 min) — call `POST /api/auth/refresh` to get a new one

**Password reset returns 503:**
- Look for `Password reset is unavailable` in the startup log; it names the missing variables

**Password reset emails do not arrive:**
- The response is always 202, so look for `Could not send the password reset email` in the log
- `MailAuthenticationException` means the username or password is wrong; `ConnectException` or `SocketTimeoutException` that the host or port is wrong or blocked, or that port 465 is used without `SMTP_IMPLICIT_TLS=true`
- No log entry: the address has no account, or it already got the maximum number of emails for now (3 per 30 minutes by default)

**CORS errors from frontend:**
- Verify frontend origin is in CORS allowed-origins (e.g., `http://localhost:3000`)
- If using a different frontend port, add it to `application-local.yml`
