# GeeksHub Operations Runbook

Covers PRA-010. Keep this next to `PRODUCTION_READINESS_AUDIT.md` and update it whenever infrastructure changes.

## 1. System map

| Piece | Where | Notes |
|---|---|---|
| Frontend (React SPA) | Vercel project `geeks-hub` | `vercel.ts` rewrites `/api/v1/*` to Render. **Production** deployments use `PRODUCTION_API_URL` (set to `https://geekshub-api-q2jf.onrender.com`; code default `https://geekshub-api.onrender.com`). **Preview** deployments use `STAGING_API_URL`; if it is unset they fall back to production, and the build logs a warning. |
| API, production (FastAPI) | Render web service `geekshub-api-q2jf` (`srv-dca5rhmk1f9s738sngmg`, Frankfurt), `ENVIRONMENT=production` | Managed by the Render Blueprint `geekshub` (`render.yaml`, auto-sync on `main`). `Dockerfile.backend` → `start.sh` runs `alembic upgrade head`, then uvicorn. Health check: `GET /api/v1/health` (503 when the DB is down). |
| API, staging | Render web service `geekshub-api-staging` (`render.yaml`), `ENVIRONMENT=staging` | Same image, deploys `main` on every push. Serves Vercel Preview deployments only. |
| Database | Neon project `wandering-hat-09093702` (Postgres + pgvector) | Branch `production` (`br-raspy-breeze-ag2otomo`) → production API. Branch `development` (`br-shiny-credit-aguxl6xc`) → staging API (and local development). Schema is managed by Alembic (`server/migrations`); each API migrates its own branch on boot. |
| Files | GCS bucket `$BUCKET_NAME` | `pending_uploads/` → `<Course_Name>/` on approval. Rejected files go to `trash_bin/`. Production and staging use **different buckets and service accounts**. |
| Auth | Auth0 tenant `dev-zcz3dvcxhx58zuxr.us.auth0.com` | JWT in an httpOnly cookie `auth_token`. Sign-in is server-side (password grant through the M2M app), so the browser never redirects to Auth0. |
| AI | Gemini (embeddings + chat), Cloud Vision (OCR) | Embedding jobs are tracked on `materials.embedding_status`. Staging has its own Gemini key. |
| Errors | Sentry (backend `SENTRY_DSN`, frontend `VITE_SENTRY_DSN`) | Events carry `environment=production` or `staging`. Every response carries `X-Request-ID`. Search the logs for it. |

### What `ENVIRONMENT` changes (`server/runtime_env.py`)

`production` and `staging` are both "deployed" and behave the same: `Secure` cookies, JSON logs, and embedding jobs resume on restart. Anything else (default `development`) means local/CI: plain-text logs and non-`Secure` cookies. Every other difference between production and staging comes from env-var **values**, never from code paths.

## 2. Environment variables

**Render (API), both services:** set in the Render dashboard → service → Environment (`render.yaml` lists the names). `DATABASE_URL`, `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AUTH0_M2M_ID`, `AUTH0_M2M_SECRET`, `BUCKET_NAME`, `GEMINI_API_KEY`, `GCP_KEY_JSON` (the whole service-account JSON), `FRONTEND_URL` (exact Vercel origin, for CORS), `ENVIRONMENT`, `SENTRY_DSN`. Optional: `LOG_LEVEL`, `SENTRY_TRACES_SAMPLE_RATE`, `COOKIE_SAMESITE`, `CORS_ORIGIN_REGEX` (extra allowed origins as a regex; staging sets it to the team's `*.vercel.app` preview URLs).

**Vercel (frontend):** `VITE_SENTRY_DSN`. Leave `VITE_API_URL` **unset** so the SPA calls `/api/v1` on its own origin. This is required for the `SameSite=Lax` cookie, and it is why previews need no CORS or cookie changes: the browser only ever talks to the preview URL. `PRODUCTION_API_URL` (Production only) and `STAGING_API_URL` (Preview only).

### Production vs staging values

| Variable | Production (`geekshub-api-q2jf`) | Staging (`geekshub-api-staging`) |
|---|---|---|
| `ENVIRONMENT` | `production` | `staging` (in `render.yaml`) |
| `FRONTEND_URL` | `https://geekshub.questagency.ai` | `https://geeks-hub-git-main-laithmimis-projects.vercel.app` (in `render.yaml`) |
| `CORS_ORIGIN_REGEX` | unset | `^https://geeks(-hub)?-[a-z0-9-]+-laithmimis-projects\.vercel\.app$` (in `render.yaml`) |
| `DATABASE_URL` | Neon `production` branch, pooled | Neon `development` branch, **pooled** connection string. Must never be the production host. |
| `BUCKET_NAME` | production bucket | a **separate** staging bucket (for example `<prod-bucket>-staging`) |
| `GCP_KEY_JSON` | production service account | a **separate** service account with Storage Object Admin on the staging bucket only (plus Vision API access), and **no** role on the production bucket |
| `GEMINI_API_KEY` | production key | a **separate** key (ideally in its own Google Cloud / AI Studio project) so staging can't use up production quota |
| `AUTH0_*` | tenant `dev-zcz3dvcxhx58zuxr` | see "Auth0 and staging" below |
| `SENTRY_DSN` | backend DSN | the same DSN is fine (filter by `environment:staging`), or a separate project |

The code has no bucket-prefix setting (`BUCKET_NAME` is used as-is, with fixed top-level folders), so separation **must** come from a separate bucket plus a service account that cannot reach the production bucket. Then even a wrong `BUCKET_NAME` fails with 403 instead of touching production files.

### Auth0 and staging

Users live in Auth0 **and** in the database. With one shared tenant, a staging sign-up creates a real user in the production `Username-Password-Authentication` connection, and a staging password reset changes that person's production password. Pick one:

- **Recommended:** a separate Auth0 tenant for staging (for example `geekshub-staging`) with the same setup as production: a `Username-Password-Authentication` database connection, an API whose identifier becomes `AUTH0_AUDIENCE`, and an application with the **Password** grant enabled, which is authorized for the Management API with the same scopes as the production M2M app, with Tenant Settings → **Default Directory** = `Username-Password-Authentication`. Its domain, client ID and secret become staging's `AUTH0_*`.
- **Acceptable for a small team:** reuse the production tenant's values. Only use test accounts on staging, and remember that resets and sign-ups there are real.

Allowed Callback / Web Origin / Logout URLs are **not** used today, because nothing redirects the browser to Auth0. If the app later adopts Universal Login or the Auth0 SPA SDK, add `https://*-laithmimis-projects.vercel.app` (wildcard subdomain) to the staging application's Allowed Callback URLs, Allowed Logout URLs and Allowed Web Origins, never to the production application.

### Staging setup checklist (manual, in the dashboards)

Do steps 1–4 **before** merging the PR that adds `geekshub-api-staging` to `render.yaml`. The Blueprint auto-syncs `main`, so the merge itself creates the staging service (a billed Starter instance).

1. **Neon** → project `wandering-hat-09093702` → branch `development` (`br-shiny-credit-aguxl6xc`) → **Connect** → check *Connection pooling* → copy the connection string. This is staging's `DATABASE_URL`. The branch has its own data (forked in Jan 2026, before production had real users); `alembic upgrade head` brings its schema up to date on the first boot. Don't use *Reset from parent*: that copies production user data into staging.
2. **Google Cloud** → Cloud Storage → create the staging bucket (same region and settings as production). IAM → create a service account `geekshub-staging`, grant it *Storage Object Admin* on the staging bucket only and *Service Usage Consumer* on the project (for the Vision API), and create a JSON key. That JSON is staging's `GCP_KEY_JSON`, and the bucket name is `BUCKET_NAME`.
3. **Google AI Studio** → create a new API key (preferably in a separate project). This is staging's `GEMINI_API_KEY`.
4. **Auth0** → decide per "Auth0 and staging" above, and collect `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AUTH0_M2M_ID`, `AUTH0_M2M_SECRET`.
5. **Merge** the PR. **Render** → Blueprints → `geekshub` → confirm that the sync created `geekshub-api-staging` (approve it if Render asks). If the Blueprint sync fails, check its error first (it showed status `error` in Dec 2026).
6. **Render** → `geekshub-api-staging` → Environment: fill every empty `sync: false` variable with the values from steps 1–4, plus `SENTRY_DSN`. Save; Render redeploys. Wait for the deploy to go live (the health check must pass).
7. Copy the service URL from the top of the Render service page (for example `https://geekshub-api-staging.onrender.com`; Render may append a suffix like `-xxxx`).
8. **Vercel** → project `geeks-hub` → Settings → Environment Variables → add `STAGING_API_URL` = that URL, Environment **Preview** only (not Production, not Development). Save.
9. **Vercel** → Deployments → redeploy the latest Preview deployment (env vars only apply to new builds). Its build log must **not** show `[vercel.ts] STAGING_API_URL is not set`.

### Verifying staging

1. `curl -s <staging-render-url>/api/v1/health` → `{"status":"online","database":"connected"}`.
2. Open `https://<preview-url>/api/v1/health` in a browser that is logged in to Vercel (previews have Vercel Authentication on), or run `vercel curl <preview-url>/api/v1/health`. It should return the same JSON.
3. Render → `geekshub-api-staging` → Logs: the request appears (JSON line with the `X-Request-ID` echoed in the response headers). Render → `geekshub-api-q2jf` → Logs: **nothing** for that request ID.
4. Sign in on the preview with a staging/test account, then open a course. Uploads land in the staging bucket, and rows appear in the Neon `development` branch, not `production`.

## 3. Deploy

1. Open a PR. CI (`.github/workflows/ci.yml`) must be green: pytest against pgvector, a migration check, then the frontend tests and build.
2. Merge to `main`. Vercel and Render auto-deploy.
3. Render runs `alembic upgrade head` (in `start.sh`) before starting. **If a migration fails, the container exits and Render keeps the previous deployment serving.** Read the deploy logs, fix, and redeploy.
4. Smoke test: `curl -i https://<prod-domain>/api/v1/health` should return 200 `{"database":"connected"}`. Then sign in, open a PDF, and ask the AI chat one question.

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
