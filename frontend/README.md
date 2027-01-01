# ShelfLife Frontend

React + TypeScript + Vite, talking to the Spring Boot backend in `../` over REST with JWT auth.
Chosen with mobile in mind: plain web APIs (no React Native–specific code), so wrapping it with
[Capacitor](https://capacitorjs.com/) later to ship as an iOS/Android app needs no rework.

## Setup

```bash
npm install
cp .env.example .env   # points at http://localhost:8080 by default
npm run dev            # http://localhost:3000
```

The backend's local CORS config (`app.cors.allowed-origins` in `application-local.yml`) only
allows `http://localhost:3000`, so this dev server is pinned to that port (`vite.config.ts`).
Start the backend first (`mvn spring-boot:run -Dspring-boot.run.profiles=local` from the repo
root) — Postgres needs to be running too.

## Structure

- `src/api/` — typed fetch wrappers for every backend endpoint (`client.ts` handles the access
  token, silent refresh-on-401, and typed `ApiError`s; one file per resource)
- `src/auth/AuthContext.tsx` — current user, login/register/logout, token storage
- `src/books/BooksContext.tsx` — the user's saved books, shared across pages and the nav search
- `src/components/` — shared UI; `Nav` holds the two main links, `NavSearch` (quick add) and `AccountMenu`
- `src/pages/` — one file per route

## Scripts

- `npm run dev` — dev server
- `npm run build` — type-check (`tsc -b`) and production build
- `npm test` — run the tests once
- `npm run preview` — serve the production build locally
