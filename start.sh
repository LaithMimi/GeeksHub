#!/usr/bin/env bash
# Boot the GeeksHub FastAPI backend on Render.
#
# Render has no committed secret files. If a GCP service-account key is
# provided as JSON in $GCP_KEY_JSON, materialize it to a file so that
# google-cloud-storage / google-cloud-vision can read it via the standard
# GOOGLE_APPLICATION_CREDENTIALS path. main.py keeps this value as-is when it
# is already absolute.
set -euo pipefail

if [ -n "${GCP_KEY_JSON:-}" ]; then
  printf '%s' "$GCP_KEY_JSON" > /tmp/gcp_key.json
  export GOOGLE_APPLICATION_CREDENTIALS=/tmp/gcp_key.json
fi

# Role: "web" (default) serves the API; "worker" runs the RAG embedding worker.
ROLE="${1:-web}"

if [ "$ROLE" = "worker" ]; then
  # The web service owns migrations; the worker must not race it.
  exec python server/embed_worker.py
fi

# --app-dir puts server/ on sys.path so `main:app` and its `import database`
# / `import routers` resolve. $PORT is provided by Render.
#
# Apply pending database migrations before serving traffic (see server/migrations).
(cd server && alembic upgrade head)

# --proxy-headers: rate limits key on the leftmost X-Forwarded-For entry, the
# client IP Vercel writes. Only honest on the Vercel path, so set
# PROXY_SHARED_SECRET to reject requests sent straight to Render
# (server/utils/proxy_guard.py).
exec uvicorn main:app --app-dir server --host 0.0.0.0 --port "${PORT:-8000}" \
  --proxy-headers --forwarded-allow-ips='*'
