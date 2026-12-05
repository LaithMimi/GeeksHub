# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

GeeksHub is a course-material archive + AI study companion for Azrieli College (JCE). One repo holds two apps: a React SPA in `src/` and a FastAPI backend in `server/`.

## Commands

Frontend (repo root):

```bash
npm run dev            # Vite on :5173, proxies /api -> localhost:8000
npm run dev:all        # Vite + Uvicorn together (dev:back expects server/venv on Windows)
npm run build          # tsc -b && vite build
npm run lint           # ESLint
npx tsc --noEmit       # type check only
npm run test:run       # Vitest once (npm test = watch mode)
npx vitest run src/lib/__tests__/utils.test.ts      # single file
npx vitest run -t "test name"                        # single test by name
```

Backend (`server/`, Python 3.11, deps in root `requirements.txt`, env in `server/.env` — see README for the variable list):

```bash
cd server && uvicorn main:app --reload --port 8000
python seed.py                                        # first-run seed
```

Backend tests (`server/tests/`, pytest) need a disposable Postgres 17 + pgvector container on **localhost:55432** (`postgresql://postgres:testpass@localhost:55432/geekshub_test`). `conftest.py` forces `DATABASE_URL` to that URL before importing server modules and aborts if the engine points anywhere else, so the production Neon DB is never touched. GCS, Auth0 and Gemini are mocked.

```bash
cd server && pytest                                   # all
pytest tests/test_p1_auth.py -k test_auth_001         # single test
```

## Architecture

### Backend (`server/`)
- `main.py` registers one router per domain from `routers/` (auth, catalog, files, admin, gamification, activity, viewer, ai, tasks, settings, pinned_courses, notifications, directory, feedback), plus security headers, CORS, slowapi rate limiting, and a catch-all exception handler that returns a generic 500 (never leak exception text). API is served under `/api/v1`; health check is `/api/v1/health`.
- Modules import each other as top-level names (`from database import ...`, `from models import ...`) — `server/` itself must be on `sys.path` (`--app-dir server` in prod, `cd server` locally).
- Data layer: SQLModel models in `models.py`, request/response schemas in `schemas.py`, Neon Postgres + pgvector. Schema is managed by Alembic in production (`start.sh` runs `alembic upgrade head`); the app does not call `create_all` at startup.
- Auth: Auth0 issues the JWT; the backend sets it as an **HttpOnly `auth_token` cookie** (Bearer header accepted as fallback). `utils/auth_utils.get_verified_user` verifies via JWKS, rejects revoked tokens (`RevokedToken` table, populated at signout), and loads the local `User`. Signup is restricted to `ALLOWED_DOMAINS` in `routers/auth.py` (`@post.jce.ac.il`).
- Roles: `STUDENT < ADMIN < MODERATOR`. `get_admin_user` admits ADMIN and MODERATOR; `get_moderator_user` admits MODERATOR only. Use these as FastAPI dependencies for gating.
- Files live in Google Cloud Storage (`utils/shared.py` holds the module-level client). Uploads go through a moderation queue (FileRequest → admin approve/reject); approval triggers background chunking + Gemini embeddings for RAG (`utils/ai_utils.py`). In production, stale embedding jobs are re-queued on startup.
- AI chat (`routers/ai.py`) uses Gemini 2.5 Flash grounded in the open document plus RAG over course materials.
- `server/main.py` forces UTF-8 stdout — Hebrew course/file names crash prints on Windows cp1252 consoles otherwise.

### Frontend (`src/`)
- Feature-first layout: `features/<domain>/{api,components,hooks,pages}`. Cross-feature code goes in `shared/`; app wiring (layouts, lazy-loaded routes in `app/router/index.tsx`) in `app/`. `components/ui/` is shadcn/ui CLI output — don't hand-edit.
- Data flow: page → feature hook (TanStack Query, keys from `lib/queryKeys.ts`) → feature `api/*Service.ts` → `lib/apiClient.ts`.
- `apiClient` is the only fetch wrapper: sends `credentials: "include"`, converts **snake_case response keys to camelCase** automatically (request params/bodies are still snake_case for the backend), throws typed `ApiError` (status 0 = network failure), and on 401 from non-auth endpoints clears the cached session and redirects to `/auth`.
- No token is ever stored in JS; only the user profile is cached under `SESSION_KEY` for fast boot, reconciled by `AuthContext` via `/me`.
- Role-based shells: `AppShell` (students), `AdminShell`, `ModeratorShell`, plus `CourseShell`/`FileShell` for nested course/file views.
- Shared domain types are in `types/domain.ts`. Path alias `@` → `src/`.
- Tests: Vitest + jsdom + Testing Library, MSW handlers in `src/test/mocks/`. Test files match `src/**/*.{test,spec}.{ts,tsx}`.

### Deployment
- Frontend on Vercel: `vercel.json` rewrites `/api/v1/*` to the Railway backend so the cookie stays same-origin.
- Backend on Railway via `Dockerfile.backend` + `start.sh` (materializes `$GCP_KEY_JSON` to a key file, runs migrations, starts uvicorn with proxy headers). `docker-compose.yml` is an alternative local/full-stack setup.

## Project docs

`planning files/` holds design and QA docs (architecture/folder guides, production readiness audit, test plan/description/report). `planning files/GUIDELINES.md` describes the owner's review preferences: DRY, heavy testing, explicit over clever, "engineered enough", handle more edge cases — and to present numbered issues with lettered options and ask before choosing a direction.
