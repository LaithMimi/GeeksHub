# GeeksHub

**The course-material archive and AI study companion for Azrieli College of Engineering.**

Students upload past exams, slides, and notes. Admins moderate the content. Everyone studies smarter with an AI assistant that answers questions from the actual course files — not from the internet.

---

## What it does

- **Browse materials** by major → year → semester → course → type
- **Upload files** (PDF, PPTX, DOCX, images) for review; earn reputation points when approved
- **Study with AI** — Gemini 2.5 Flash answers questions grounded in the exact document you're reading, with RAG search across all course materials
- **Earn XP** for genuinely reading documents (tracked via viewer heartbeat, not just opens)
- **Schedule study sessions** on a drag-to-create 7-day timeline backed by a tasks API
- **Admin moderation queue** with bulk approve/reject, undo, and full audit log

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, TanStack Query, React Router 7, Tailwind CSS, Shadcn/ui |
| Backend | FastAPI, SQLModel, Uvicorn |
| Database | PostgreSQL via [Neon](https://neon.tech) + pgvector (RAG embeddings) |
| Auth | Auth0 (Username-Password; HTTP-only cookie) |
| Storage | Google Cloud Storage |
| AI | Google Gemini 2.5 Flash (chat) + gemini-embedding-001 (RAG) |

---

## Getting started

### Prerequisites

- Node.js ≥ 18
- Python 3.11
- A [Neon](https://neon.tech) database
- A [Google Cloud Storage](https://cloud.google.com/storage) bucket + service account key
- An [Auth0](https://auth0.com) tenant (Username-Password-Authentication connection)
- A [Google Gemini API key](https://aistudio.google.com/app/apikey)

### Frontend

```bash
npm install
npm run dev          # http://localhost:5173
```

### Backend

```bash
cd server
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt

# create server/.env — see Environment variables below
uvicorn main:app --reload --port 8000

# first run: seed the database
python seed.py
```

### Run both together

```bash
npm run dev:all      # Vite :5173 + Uvicorn :8000 + embedding worker via concurrently
```

---

## Environment variables

Create `server/.env`:

```env
DATABASE_URL=postgresql://...
AUTH0_DOMAIN=your-tenant.us.auth0.com
AUTH0_M2M_ID=your-m2m-client-id
AUTH0_M2M_SECRET=your-m2m-client-secret
AUTH0_AUDIENCE=https://your-api-audience
GEMINI_API_KEY=your-gemini-key
BUCKET_NAME=your-gcs-bucket
GOOGLE_APPLICATION_CREDENTIALS=gcp_key.json
FRONTEND_URL=http://localhost:5173
ENVIRONMENT=development

# Optional — email notifications via Resend. Leave unset locally: in-app
# notifications still work and emails are skipped with a log line.
# RESEND_API_KEY=re_...
# EMAIL_FROM=GeeksHub <notify@your-verified-domain>
# EMAIL_TOKEN_SECRET=long-random-string   # signs unsubscribe links

# Production only — leave unset locally. Same value in Vercel and on Render;
# the API then rejects requests that didn't come through the Vercel proxy.
# Set it in Vercel first (see server/utils/proxy_guard.py).
# PROXY_SHARED_SECRET=long-random-string

# Optional — white-labelling (see "White-labelling" below).
# BRAND_NAME=GeeksHub
# BRAND_INSTITUTION=Azrieli College of Engineering
# ALLOWED_EMAIL_DOMAINS=post.jce.ac.il
```

Frontend uses a Vite proxy in development — no `.env` needed unless deploying separately.

---

## Useful commands

```bash
npm run build          # production build
npm run test:run       # Vitest unit tests (18 tests)
npx tsc --noEmit       # type check
npm run lint           # ESLint
```

---

## Access control

Registration is restricted to `@post.jce.ac.il` email addresses by default. To use another domain, set `ALLOWED_EMAIL_DOMAINS` on the backend and `VITE_BRAND_EMAIL_DOMAIN` on the frontend to the same value (see below).

---

## White-labelling

The name, institution, sign-up domain, logo and link-preview tags come from configuration, so the same code can run for another college. Defaults are the GeeksHub / Azrieli values in `src/config/brandDefaults.ts`; blank values count as unset.

**Frontend** (build-time; set in Vercel or a root `.env`, then rebuild):

| Variable | Default | Used for |
| --- | --- | --- |
| `VITE_BRAND_NAME` | `GeeksHub` | Product name in the UI (`{{brand}}` in translations), page titles, link previews |
| `VITE_BRAND_INSTITUTION` | `Azrieli College (JCE)` | Institution in English (`{{institution}}`). Also used in Hebrew and Arabic unless the next two are set |
| `VITE_BRAND_INSTITUTION_HE` | Hebrew Azrieli name | Institution in Hebrew. Not inherited from the default when `VITE_BRAND_INSTITUTION` is set |
| `VITE_BRAND_INSTITUTION_AR` | Arabic Azrieli name | Institution in Arabic. Same rule |
| `VITE_BRAND_EMAIL_DOMAIN` | `post.jce.ac.il` | Sign-up validation, email placeholders, `{{domain}}`. Must match `ALLOWED_EMAIL_DOMAINS` |
| `VITE_BRAND_LOGO` | `/logo.svg` | Logo mark (path under `public/` or absolute URL) |
| `VITE_BRAND_LOGO_DARK` | `/logo-dark.svg`, or `VITE_BRAND_LOGO` when that is set | Logo in dark mode |
| `VITE_BRAND_FAVICON` | `/logo.svg`, or `VITE_BRAND_LOGO` when that is set | Browser tab icon |
| `VITE_BRAND_OG_IMAGE` | `/og-image.png` | 1200×630 link-preview image |
| `VITE_BRAND_THEME_COLOR` | `#0a0d14` | Browser chrome colour |
| `VITE_SITE_URL` | `https://geekshub.questagency.ai` | Canonical URL and `og:url` |
| `VITE_CONTACT_EMAIL` | empty | Contact address on the privacy and terms pages (hidden when empty) |

Translations use `{{brand}}`, `{{institution}}` and `{{domain}}`; i18next fills them in every `t()` call through `interpolation.defaultVariables` (`src/i18n/index.ts`), so components don't pass them. Write new copy with these placeholders instead of the product or college name.

**Backend** (runtime; `server/.env` or Render):

| Variable | Default | Used for |
| --- | --- | --- |
| `ALLOWED_EMAIL_DOMAINS` | `post.jce.ac.il` | Comma-separated sign-up domains, with or without `@` |
| `BRAND_NAME` | `GeeksHub` | Notification emails, the unsubscribe page, the AI tutor's prompt |
| `BRAND_INSTITUTION` | `Azrieli College of Engineering` | The AI tutor's prompt |

Example: `VITE_BRAND_NAME=Foo VITE_BRAND_INSTITUTION="Foo U" VITE_BRAND_EMAIL_DOMAIN=foo.edu npm run build`, with `ALLOWED_EMAIL_DOMAINS=foo.edu BRAND_NAME=Foo BRAND_INSTITUTION="Foo U"` on the API.

---

## Project structure

```
server/          FastAPI backend
src/
  app/           Layouts + router
  features/      One folder per domain (auth, dashboard, courses, files, admin, gamification, assistant, profile, settings)
  shared/        Cross-feature components and hooks
  components/ui/ Shadcn/ui primitives
  lib/           apiClient, utils, logger
  types/         domain.ts
```

→ [Full architecture on the Wiki](../../wiki/Architecture)

---

## Documentation

| Document | Link |
|---|---|
| Architecture | [Wiki → Architecture](../../wiki/Architecture) |
| Getting Started (detailed) | [Wiki → Getting-Started](../../wiki/Getting-Started) |
| API Reference | [Wiki → API-Reference](../../wiki/API-Reference) |
| Database Schema | [Wiki → Database](../../wiki/Database) |
| Product Flows | [Wiki → Product-Flows](../../wiki/Product-Flows) |
| Infrastructure & Deployment | [Wiki → Infrastructure](../../wiki/Infrastructure) |
| Troubleshooting | [Wiki → Troubleshooting](../../wiki/Troubleshooting) |

---

## License

Private 
