# GeeksHub Operations Runbook

Covers PRA-010. Keep this next to `PRODUCTION_READINESS_AUDIT.md` and update it whenever infrastructure changes.

## 1. System map

| Piece | Where | Notes |
|---|---|---|
| Frontend (React SPA) | Vercel | `vercel.ts` sends `/api/v1/*` to Render (`PRODUCTION_API_URL`, default `https://geekshub-api.onrender.com`). Production uses the prod API; Preview uses `STAGING_API_URL`. |
| API (FastAPI) | Render, web service `geekshub-api` (`render.yaml`, Frankfurt) | `Dockerfile.backend` → `start.sh` runs `alembic upgrade head`, then uvicorn. Health check: `GET /api/v1/health` (process only, no DB query, so Neon can sleep). Database check: `GET /api/v1/health/db` (503 when the DB is down; don't poll it). |
| Database | Neon Postgres + pgvector | Schema is managed by Alembic (`server/migrations`). |
| Files | GCS bucket `$BUCKET_NAME` | `pending_uploads/` → `<Course_Name>/` on approval. Rejected files go to `trash_bin/`. |
| Auth | Auth0 | JWT in an httpOnly cookie `auth_token`. |
| AI | Gemini (embeddings + chat), Cloud Vision (OCR) | Embedding jobs are tracked on `materials.embedding_status`. |
| Errors | Sentry (backend `SENTRY_DSN`, frontend `VITE_SENTRY_DSN`) | Every response carries `X-Request-ID`. Search the logs for it. |

## 2. Environment variables

**Render (API):** (set in the Render dashboard → service → Environment; `render.yaml` lists them) `DATABASE_URL`, `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AUTH0_M2M_ID`, `AUTH0_M2M_SECRET`, `BUCKET_NAME`, `GEMINI_API_KEY`, `GCP_KEY_JSON` (the whole service-account JSON), `FRONTEND_URL` (exact Vercel origin, for CORS), `ENVIRONMENT=production`, `SENTRY_DSN`. Optional: `LOG_LEVEL`, `SENTRY_TRACES_SAMPLE_RATE`, `COOKIE_SAMESITE`.

**Vercel (frontend):** `VITE_SENTRY_DSN`. Leave `VITE_API_URL` **unset** so the SPA calls `/api/v1` on its own origin. This is required for the `SameSite=Lax` cookie. Preview environment: `STAGING_API_URL`. Optional: `SENTRY_AUTH_TOKEN` (organization token), `SENTRY_ORG` and `SENTRY_PROJECT` upload source maps during the build, so Sentry shows real file names and lines. All three must belong to the same Sentry organization as `VITE_SENTRY_DSN`. If the upload fails, the build log says `[sentry] Source map upload failed` and the deploy continues.

## 3. Deploy

1. Open a PR. CI (`.github/workflows/ci.yml`) must be green: pytest against pgvector, a migration check, then the frontend tests and build.
2. Merge to `main`. Vercel and Render auto-deploy.
3. Render runs `alembic upgrade head` (in `start.sh`) before starting. **If a migration fails, the container exits and Render keeps the previous deployment serving.** Read the deploy logs, fix, and redeploy.
4. Smoke test: `curl -i https://<prod-domain>/api/v1/health/db` should return 200 `{"database":"connected"}`. Then sign in, open a PDF, and ask the AI chat one question.

### Schema changes
```bash
cd server
alembic revision --autogenerate -m "describe change"   # against a local/staging DB
# review the generated file, then commit it with the model change
alembic upgrade head                                   # test locally
```
Write migrations that are backward compatible: add first, backfill, and drop in a later release. The old version keeps serving until the new container passes its health check.

## 4. Rollback

| What | How |
|---|---|
| Frontend | Vercel → Deployments → previous production deployment → **Promote to Production**. Or run `vercel rollback`. |
| API code | Render → `geekshub-api` → Events → previous deploy → **Rollback**. |
| Schema | Only if the bad release added a migration: `cd server && DATABASE_URL=... alembic downgrade -1`. Do this **before** redeploying the old code. If the migration's downgrade is destructive, restore from Neon instead (below). |

## 5. Database restore (Neon)

Neon keeps point-in-time history. The window depends on your plan, so check it in the console.

1. Neon console → project → **Branches** → *Create branch* from `main` **at a timestamp** just before the incident.
2. Verify the data on the new branch with the SQL editor or `psql`.
3. Either point Render's `DATABASE_URL` at the new branch's connection string and redeploy (fastest), or use Neon's **Restore** to reset `main` to that point in time.
4. Record what happened, and when, in the incident notes.

**Drill:** once before launch, then quarterly. Restore to a scratch branch, point a local API at it, and check that sign-in and catalog work. Write down how long it took.

## 6. Common incidents

| Symptom | Check | Fix |
|---|---|---|
| Health check returns 503 / Render restarting | Neon status, `DATABASE_URL`, connection limits (pool is 5 per worker) | Restore Neon; rotate the URL if the credentials changed |
| Everyone gets 429 on sign-in | Logs: is `request.client.host` the same IP for every request? | Confirm `--proxy-headers` is in `start.sh` |
| Users logged out right after sign-in | Browser devtools: is the cookie being blocked? | `VITE_API_URL` must be unset in Vercel (same-origin). Otherwise set `COOKIE_SAMESITE=none` on Render |
| AI chat says it doesn't know a newly approved file | `GET /api/v1/admin/embeddings/status` | `POST /api/v1/admin/embeddings/retry` (10 per call; Gemini RPM). Failed jobs also resume on every API restart |
| Approval returns 500 "Cloud storage error" | GCS credentials (`GCP_KEY_JSON`), bucket IAM | Nothing is half-applied: the DB isn't touched until the file copy succeeds |
| Gemini quota errors | Google AI Studio quota page | Wait, then use the embedding retry endpoint |

## 7. Secrets rotation

Rotate in the provider (Auth0 M2M secret, Gemini key, GCP service-account key, Neon password). Update the Render environment variable (Render redeploys on save). For the GCP key, paste the new JSON into `GCP_KEY_JSON` and delete the old key in the GCP IAM console.
