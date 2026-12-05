# GeeksHub — feature specs for the post-launch gaps

## Context
GeeksHub relaunched on Render + Neon (prod branch, fresh DB) with Vercel in front. A gap review found missing launch essentials (i18n, account self-service, staging, content), expected student features (ratings, comments, reporting, email, dedup, exam bank) and ops tooling (analytics, CSV import, localized catalog). This document specs each one so they can be picked independently. **No execution order is implied**; each section lists its own dependencies. Decisions: translate to **Hebrew + Arabic**; send email via **Resend** behind one helper.

Conventions for every item: Alembic migration in `server/migrations/versions/` (next is `0004_…`), pytest in `server/tests/` using the `seed`/`as_user` fixtures (`server/tests/conftest.py`), Vitest next to the component, React Query keys in `src/lib/queryKeys.ts`, one PR per item, CI must pass.

Size: S ≤ 1 day · M 2–4 days · L 1–2 weeks.

---

## A. Launch essentials

### A1. Hebrew / Arabic UI + RTL — L
**Found:** the switcher already exists (`languages` in `src/app/layouts/AppShell.tsx` and `AdminShell.tsx`, en/ar/he) and sets `<html dir/lang>` from `localStorage`, but every string is hard-coded English. `user_settings.language` exists server-side and is ignored. 444 logical vs 166 physical (`ml-/pl-/left-…`) Tailwind classes, so RTL is mostly ready.
- Add `i18next` + `react-i18next`; `src/i18n/{en,he,ar}.json`, namespaced per feature (`auth`, `courses`, `admin`, …).
- Single source of language: `user_settings.language` (fallback to `localStorage`, then browser). Move the duplicated switcher logic into `src/shared/hooks/useLanguage.ts` used by both shells.
- Replace strings feature by feature. Convert the 166 physical classes to logical (`ms-/me-/ps-/pe-/start-/end-`); mirror directional icons (chevrons, arrows) with `rtl:rotate-180`.
- Dates and numbers via `Intl` with the active locale.
- Backend error `detail` strings: return stable `code` alongside `detail`, and translate on the client.
- **Depends on:** C3 for catalog names (can ship UI first).
- **Tests:** a Vitest check that every key in `en.json` exists in `he.json`/`ar.json`; snapshot one page in `dir="rtl"`.

### A2. Resend verification email — S
- `POST /api/v1/resend-verification` (body: email), rate-limited `3/hour` with the existing `limiter`. Always returns 200 (no account enumeration, same as `forgot-password`).
- Server: look up the Auth0 user by email via the existing `get_auth0_admin()` (`server/routers/auth.py`), and if unverified call the Management API `jobs.verification_email`.
- UI: when signin returns 403 "Email not verified", show a "Resend email" button on the auth page.
- **Tests:** 200 for unknown email; Auth0 job called only for an unverified user (mock `get_auth0_admin`, like `test_p1_auth.py`).

### A3. Delete my account / export my data — M
- `GET /api/v1/me/export` → JSON of everything tied to the user (profile, settings, uploads metadata, requests, notes, tasks, points, notifications, activity).
- `DELETE /api/v1/me` with password re-confirmation via the `_auth0_id_if_password_valid` helper already in `server/routers/auth.py`.
- **Reuse `_purge_user_data`** (`server/routers/directory.py:177`), the same purge the admin delete uses, including best-effort GCS blob cleanup after commit. Then delete the Auth0 user and clear the cookie.
- Decision built in: uploads go with the account (matches the admin delete). Write an audit-log entry without PII.
- UI: Settings → "Privacy" section with "Download my data" and a type-your-email confirm dialog for delete.
- **Tests:** export contains the user's rows only; delete removes the DB rows and calls Auth0 delete; a wrong password is rejected.

### A4. Staging environment — S (mostly config)
- Render: second service `geekshub-api-staging` from `render.yaml` (`plan: starter`, `branch: main`, `autoDeploy`), `DATABASE_URL` → Neon **development** branch (`br-shiny-credit-aguxl6xc`), `ENVIRONMENT=staging`.
- Vercel: set `STAGING_API_URL` for Preview; `vercel.ts` already routes non-production there and warns when it's unset.
- Auth0: ideally a separate dev tenant; minimum, add preview URLs to allowed origins.
- Update `planning files/RUNBOOK.md` §1–2.
- **Verify:** a preview deploy's `/api/v1/health` hits the staging service (check the Render logs), and prod logs show nothing.

### A5. Content in production — S (ops, no code)
- Assign lecturers to the 12 flagged courses (the new admin flag on `/admin/courses` lists them).
- Add courses for the 6 majors that have none, using C2 (CSV import) once it exists, or the admin UI.
- Seed initial materials: re-upload the best development files through the normal flow so they're embedded for the AI assistant.
- **Done when:** the unstaffed list is empty, every major has courses, and there are 50+ approved materials.

---

## B. Features students expect

### B1. Rating / upvoting files — M
- Table `material_votes(user_id, material_id, value smallint ∈ {1,-1}, created_at)`, PK (user_id, material_id).
- `PUT /api/v1/files/{id}/vote` `{value: 1|-1|0}` (0 removes the vote); add `score` and `my_vote` to the file list and detail responses in `server/routers/files.py`. Sort option `?sort=top`.
- Gamification: award the uploader points via the existing `PointsTransaction` (one per voter, reversed on unvote, no self-votes).
- UI: up/down control on file cards and the viewer, with an optimistic update.
- **Tests:** one vote per user, no self-vote, score math, points reversal.

### B2. Comments / Q&A on a file — M
- Table `material_comments(id, material_id, user_id, parent_id NULL, body ≤ 2000, created_at, edited_at, deleted_at)`, one level of replies.
- `GET/POST /api/v1/files/{id}/comments`, `PATCH/DELETE /api/v1/comments/{id}` (author, or admin/moderator).
- Notify the uploader and the parent author via `UserNotification` (same pattern as `server/routers/admin.py:273`), and by email via B4.
- Rate limit `10/minute`. Render plain text only (no HTML).
- UI: a "Discussion" tab in the file viewer (`/files/:fileId`).
- **Tests:** permissions (only the author can edit), soft delete hides the body, the notification is created.

### B3. Report a file — S
- Table `material_reports(id, material_id, reporter_id, reason enum[wrong, outdated, duplicate, copyright, other], details, status enum[open, resolved, dismissed], resolved_by, created_at)`; one open report per (user, material).
- `POST /api/v1/files/{id}/report`; admin `GET /api/v1/admin/reports`, `POST …/{id}/resolve|dismiss` (resolving can delete the material through the existing delete path in `files.py`).
- Write each action to the audit log (`AuditLog`, already used in admin).
- UI: a "Report" item in the file menu; a "Reports" tab on the admin page (`/admin/files` or a new `/admin/reports`); open-report count on the dashboard next to the unstaffed-courses alert.
- **Tests:** duplicate open report rejected; a student can't list reports; resolve writes an audit entry.

### B4. Email notifications (Resend) — M
- `server/utils/email.py`: `send_email(to, subject, html, text)` using the Resend API; no-op plus a log line when `RESEND_API_KEY` is unset (local/CI). Add `RESEND_API_KEY`, `EMAIL_FROM` to `render.yaml` (`sync: false`).
- Verify a sending domain in Resend (e.g. `notify.questagency.ai`: SPF/DKIM DNS records).
- One choke point: a `notify(user, kind, title, body, link)` helper that writes the `UserNotification` row **and** emails it if the user's settings allow. Replace the direct `UserNotification(...)` constructions (`admin.py:273,291,398`, `files.py:389`) with it.
- Respect `user_settings.notify_new_materials` and `notify_admin_updates`; add an unsubscribe link (signed token, `GET /api/v1/email/unsubscribe`).
- Send outside the request: FastAPI `BackgroundTasks`.
- Templates in the user's language (A1).
- **Tests:** helper respects opt-outs; no send without a key; unsubscribe token flips the setting.

### B5. Duplicate detection on upload — S
- Add `content_sha256` (indexed) to `materials` and `file_requests`; compute while streaming the upload in `upload_course_file` (`server/routers/files.py:260`).
- An exact match within the same course → `409` with a link to the existing file. In the moderation queue, show "possible duplicate of …" when the hash matches another pending request.
- Backfill job for existing rows (hash the GCS objects), run once like the embeddings retry.
- Near-duplicates (same course + similar title) are a later improvement, not in this scope.
- **Tests:** second identical upload → 409; the same file in a different course is allowed.

### B6. Exam bank by year, semester and moed — M
- Add nullable `exam_semester` (1/2/3) and `exam_moed` (A/B/C) to `materials` and `file_requests`; `material_year` already holds the year.
- The upload form (`src/features/admin/components/request-modal/StepDetails.tsx`) shows these fields only when the type is Exam, and they're required then.
- `GET /api/v1/courses/{id}/exams` grouped as year → semester → moed, with solutions linked if the type is "Exam solution" (add that material type in a migration, like `0003_seed_material_types.py`).
- UI: rebuild the existing `/courses/:courseId/exams` route as a grid (years as rows, semester × moed as cells), with empty cells shown as "Missing — request it" (reuses `request-files`).
- **Tests:** grouping endpoint; fields required only for exams.

---

## C. Operations

### C1. Moderator analytics — M
- Log searches: table `search_events(id, user_id NULL, query, course_id NULL, results_count, created_at)`, written from the `search` branch of `GET /api/v1/files` (`files.py:58`). Keep 90 days.
- `GET /api/v1/moderator/analytics?days=30` → popular courses (from `file_viewing_sessions` / `user_course_activities`), zero-result searches (top 20), top uploaders (approved count + votes from B1), and request turnaround time (from `file_requests` timestamps).
- UI: a moderator Analytics page with simple bar charts and tables, reusing existing `card`/`table` UI.
- **Tests:** aggregates on seeded data; students get 403.

### C2. Bulk import of courses and lecturers (CSV) — M
- `POST /api/v1/directory/import` (admin), multipart CSV, **dry-run by default** (`?commit=true` to apply).
- Columns: `major_slug, code, name, name_he, name_ar, year, semester, lecturers` (lecturers separated by `;`).
- Upsert by course `code` and lecturer `name`; create lecturer↔course links. The response lists per-row created/updated/skipped/errors. One transaction: all or nothing on commit.
- Reuse `slugify` (`server/routers/directory.py:67`) and the same uniqueness checks as `create_course`.
- UI: "Import CSV" on `/admin/courses`, with a downloadable template, a preview table from the dry run, then Confirm.
- **Tests:** dry run writes nothing; a bad row reports an error with its line number; re-importing the same file is idempotent.

### C3. Localized catalog names — S
- Add nullable `name_he` and `name_ar` to `majors`, `courses`, `lecturers` (migration `0004_…`); backfill the 7 Hebrew major names you supplied.
- The API returns all three; the client picks by active language with an English fallback (a `localizedName(entity)` helper used everywhere names render).
- Admin forms (Majors/Courses/Lecturers pages) get the two extra optional fields; C2's CSV carries them.
- **Tests:** API returns the fields; the helper falls back to English.

---

## Cross-cutting dependencies
- **A1 ↔ C3:** the UI language picks which catalog name to show.
- **B4** is used by B2 (comment replies), B3 (report resolved), and request-fulfilled notifications.
- **B1** feeds C1 (top uploaders).
- **C2** speeds up A5.

## Critical files
- Backend: `server/models.py`, `server/routers/{files,admin,auth,directory}.py`, new `server/utils/email.py`, `server/migrations/versions/0004+`, `render.yaml`
- Frontend: `src/app/layouts/{AppShell,AdminShell}.tsx`, `src/lib/queryKeys.ts`, `src/features/files/*` (viewer, cards), `src/features/admin/pages/*`, `src/features/settings/*`, new `src/i18n/`

## Verification (per item)
1. `server\venv\Scripts\python.exe -m pytest server/tests -q` locally (Postgres on 55432) or in CI; `npm run test:run`; `npm run build`.
2. Migrations: CI runs `alembic upgrade head` on an empty pgvector DB; for prod-touching migrations, take a Neon snapshot of `br-raspy-breeze-ag2otomo` first.
3. After merge: Render deploy is `live`, `/api/v1/health` returns 200, the new endpoint answers 401 without a cookie, and a manual pass on `geekshub.questagency.ai` covers the feature (plus `dir="rtl"` for UI items).
4. Email items: send to a test inbox via Resend; check SPF/DKIM pass and that the unsubscribe link works.
