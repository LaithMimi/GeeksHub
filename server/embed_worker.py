"""GeeksHub RAG embedding worker: a long-running process separate from the API.

Polls the materials table for embedding jobs (see utils/embed_queue.py) and
runs them one at a time, which also keeps Gemini calls under its rate limit.
Safe to run several copies: jobs are claimed with FOR UPDATE SKIP LOCKED.

Run from the repo root:   python server/embed_worker.py
Env: EMBED_POLL_SECONDS (default 5) — wait after the first empty poll.
     EMBED_MAX_IDLE_SECONDS (default 900) — the wait doubles on every further
     empty poll up to this cap, so Neon can suspend while the queue is idle.
     A new job may wait this long; the next jobs are then picked up at once.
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

# Neon suspends its compute after 5 minutes without queries, so the cap must be
# well above that for idle time to be free.
DEFAULT_MAX_IDLE_SECONDS = 900


def run(stop: threading.Event, poll_seconds: float,
        max_idle_seconds: float = DEFAULT_MAX_IDLE_SECONDS) -> None:
    logger.info("embed worker started (poll every %ss, up to %ss when idle)",
                poll_seconds, max_idle_seconds)
    idle_wait = poll_seconds
    while not stop.is_set():
        try:
            with Session(engine) as session:
                did_work = process_next_job(session)
        except Exception:
            logger.exception("embed worker: unexpected error, backing off")
            stop.wait(ERROR_BACKOFF_SECONDS)
            continue
        if did_work:
            idle_wait = poll_seconds
        else:
            stop.wait(idle_wait)
            idle_wait = min(idle_wait * 2, max_idle_seconds)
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
    run(
        stop,
        float(os.getenv("EMBED_POLL_SECONDS", "5")),
        float(os.getenv("EMBED_MAX_IDLE_SECONDS", str(DEFAULT_MAX_IDLE_SECONDS))),
    )


if __name__ == "__main__":
    main()
