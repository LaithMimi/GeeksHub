# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

GeeksHub is a course-material archive + AI study companion for Azrieli College (JCE). One repo holds two apps: a React 19 SPA in `src/` and a FastAPI backend in `server/`.

## Commands

Frontend (repo root, Node 24):

```bash
npm run dev            # Vite on :5173, proxies /api -> localhost:8000
npm run dev:all        # Vite + Uvicorn + embedding worker (dev:back/dev:worker expect server\venv on Windows)
npm run build          # tsc -b && vite build  (what CI runs)
npm run lint           # ESLint
npm run test:run       # Vitest once (npm test = watch mode)
npx vitest run src/lib/__tests__/utils.test.ts   # single file
npx vitest run -t "test name"                     # single test by name
```

Backend (Python 3.12, deps in root `requirements.txt`, env in `server/.env` — see README for the variable list):

```bash
cd server && uvicorn main:app --reload --port 8000
cd server && python seed.py                         # first-run seed
cd server && alembic revision --autogenerate -m "..."  # new migration
cd server && alembic upgrade head
```

Backend tests need a disposable Postgres 17 + pgvector container on **localhost:55432** (`postgresql://postgres:testpass@localhost:55432/geekshub_test`, image `pgvector/pgvector:pg17`). `server/tests/conftest.py` forces `DATABASE_URL` to that URL before importing server modules and aborts if the engine points anywhere else, so the production Neon DB in `server/.env` is never touched. GCS, Auth0 and Gemini are mocked.

```bash
python -m pytest server/tests -q                                   # all (from repo root, as CI does)
python -m pytest server/tests/test_p1_auth.py -k test_auth_001     # single test
```

CI (`.github/workflows/ci.yml`) runs `alembic upgrade head` + `alembic check` on an empty DB (so every model change needs a migration), pytest, `npm run test:run`, and `npm run build`. Lint is not in CI.

## Architecture

### Backend (`server/`)
- `main.py` registers one router per domain from `routers/` (auth, catalog, files, admin, gamification, activity, viewer, ai, tasks, settings, pinned_courses, notifications, directory, feedback), plus security headers, CORS, slowapi rate limiting, request-id/Sentry observability, and a catch-all exception handler that returns a generic 500 — never leak exception text to clients. API lives under `/api/v1`; health check is `/api/v1/health`.
- Modules import each other as top-level names (`from database import ...`, `from models import ...`), so `server/` must be on `sys.path` (`--app-dir server` in prod, `cd server` locally).
- Data: SQLModel models in `models.py`, Pydantic schemas in `schemas.py`, Neon Postgres + pgvector. Schema is owned by Alembic (`server/migrations/versions/`); the app never calls `create_all`. Some request bodies (e.g. directory) are camelCase by design.
- Auth: Auth0 issues the JWT; the backend sets it as an **HttpOnly `auth_token` cookie** (Bearer header accepted as fallback). `utils/auth_utils.get_verified_user` verifies via JWKS, rejects revoked tokens (`RevokedToken`, written at signout), and loads the local `User`. Signup is restricted to `ALLOWED_DOMAINS` in `routers/auth.py` (`@post.jce.ac.il`).
- Roles: `STUDENT < ADMIN < MODERATOR`. Gate routes with the dependencies in `auth_utils`: `get_admin_user` (ADMIN + MODERATOR), `get_moderator_user` (MODERATOR only), `get_subscribed_user` (AI features: staff or `user.is_subscribed`, see `has_ai_access`).
- Files live in Google Cloud Storage (module-level client in `utils/shared.py`). The PDF viewer downloads straight from GCS with the 15-minute signed URL that `GET /files/{id}` returns (needs bucket CORS from `server/gcs-cors.json`: `gcloud storage buckets update gs://$BUCKET_NAME --cors-file=server/gcs-cors.json`), and falls back to the API's `/files/{id}/stream` for origins not listed there (Vercel previews) or expired URLs. Uploads go through a moderation queue (FileRequest → admin approve/reject); approval only marks the new Material `embedding_status="pending"`. A separate worker process (`server/embed_worker.py`, Render `geekshub-embed-worker`) claims jobs from that column (`utils/embed_queue.py`, `FOR UPDATE SKIP LOCKED`) and does chunking + OCR + Gemini embeddings for RAG (`utils/ai_utils.py`), retrying stalled/failed jobs itself. Without the worker running, nothing gets embedded.
- AI chat (`routers/ai.py`) uses Gemini (`CHAT_MODEL`, currently `gemini-3.1-flash-lite`; embeddings use `gemini-embedding-001` in `utils/ai_utils.py`) grounded in the open document plus RAG over course materials.
- `main.py` forces UTF-8 stdout — Hebrew course/file names crash `print()` on Windows cp1252 consoles otherwise.

### Frontend (`src/`)
- Feature-first layout: `features/<domain>/{api,components,hooks,pages}`. Cross-feature code goes in `shared/`; app wiring (layouts, lazy routes in `app/router/index.tsx`) in `app/`. `components/ui/` is shadcn/ui CLI output — avoid hand-editing.
- Data flow: page → feature hook (TanStack Query, keys from `lib/queryKeys.ts`) → feature `api/*Service.ts` → `lib/apiClient.ts`.
- `apiClient` is the only fetch wrapper: sends `credentials: "include"`, converts **snake_case response keys to camelCase** automatically (request bodies stay in the backend's casing), throws typed `ApiError` (status 0 = network failure), and on 401 from non-auth endpoints clears the cached session and redirects to `/auth`.
- No token is ever stored in JS; only the user profile is cached under `SESSION_KEY` for fast boot, reconciled by `AuthContext` via `/me`.
- Role-based shells: `AppShell` (students), `AdminShell`, `ModeratorShell`, plus `CourseShell`/`FileShell` for nested views.
- i18n: i18next with `en`, `he`, `ar` (`src/i18n/locales/*.json`); he/ar are RTL and `<html dir>` follows the active language. All user-facing strings go through `t()`. `src/i18n/__tests__/locales.test.ts` fails if he/ar are missing any English key or have mismatched `{{placeholders}}` — add every new key to all three files. Use logical CSS (`ms-`/`me-`/`start`/`end`) rather than left/right so RTL works.
- Shared domain types in `types/domain.ts`. Path alias `@` → `src/`.
- Tests: Vitest + jsdom + Testing Library, MSW handlers in `src/test/mocks/`. Files match `src/**/*.{test,spec}.{ts,tsx}`.
- Known bug class: components keyed on a route param (e.g. `fileId`) are reused by React Router across param changes, so effects can persist/save the previous item's state. Reset per-item refs/state on param change and gate saves until the load resolves.

### Deployment
- Frontend on Vercel. `vercel.ts` (not `vercel.json`) rewrites `/api/v1/*` to the backend so the auth cookie stays same-origin: production → Render (`PRODUCTION_API_URL`, default `geekshub-api.onrender.com`); previews → `STAGING_API_URL` (staging Render service on a Neon branch).
- Backend on Render (`render.yaml`) via `Dockerfile.backend` + `start.sh`, which materializes `$GCP_KEY_JSON` to a key file, runs `alembic upgrade head`, and starts uvicorn with proxy headers (`start.sh worker` runs the embedding worker instead, without migrating). `docker-compose.yml` is an alternative full-stack local setup.

## Workflow

- Before merging a PR, read and address review-bot comments on it.
- `planning files/` holds design and QA docs (architecture, roadmap, runbook, production-readiness audit, test plan/description/report). `planning files/GUIDELINES.md` states the owner's review preferences: DRY, heavy testing, explicit over clever, "engineered enough", handle more edge cases — and for reviews, present numbered issues with lettered options, recommend one, and ask before choosing a direction.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
