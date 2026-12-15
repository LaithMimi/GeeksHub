"""GeeksHub RAG embedding worker: a long-running process separate from the API.

Polls the materials table for embedding jobs (see utils/embed_queue.py) and
runs them one at a time, which also keeps Gemini calls under its rate limit.
Safe to run several copies: jobs are claimed with FOR UPDATE SKIP LOCKED.

Run from the repo root:   python server/embed_worker.py
Env: EMBED_POLL_SECONDS (default 5) — idle wait between empty polls.
"""
from runtime_setup import force_utf8_stdio, resolve_gcp_credentials

# Before anything logs or imports utils.shared (which builds the GCS client).
force_utf8_stdio()
resolve_gcp_credentials()

import logging
import os
import signal
import threading

from sqlmodel import Session

from database import engine
from observability import configure_logging, init_sentry
from utils.embed_queue import process_next_job

logger = logging.getLogger("geekshub.embed_worker")

# Back off after an unexpected error (e.g. Neon briefly unreachable) so a
# persistent fault doesn't turn into a tight log-spamming loop.
ERROR_BACKOFF_SECONDS = 30


def run(stop: threading.Event, poll_seconds: float) -> None:
    logger.info("embed worker started (poll every %ss)", poll_seconds)
    while not stop.is_set():
        try:
            with Session(engine) as session:
                did_work = process_next_job(session)
        except Exception:
            logger.exception("embed worker: unexpected error, backing off")
            stop.wait(ERROR_BACKOFF_SECONDS)
            continue
        if not did_work:
            stop.wait(poll_seconds)
    logger.info("embed worker stopped")


def main() -> None:
    configure_logging()
    init_sentry()
    stop = threading.Event()

    def _request_stop(signum, _frame):
        # Finish the job in progress, then exit. If the platform kills us first,
        # the job stays "processing" and is reclaimed once it goes stale.
        logger.info("embed worker: received signal %s, stopping after current job", signum)
        stop.set()

    signal.signal(signal.SIGTERM, _request_stop)
    signal.signal(signal.SIGINT, _request_stop)
    run(stop, float(os.getenv("EMBED_POLL_SECONDS", "5")))


if __name__ == "__main__":
    main()
