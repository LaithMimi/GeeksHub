"""Process-level setup shared by the API (main.py) and the embedding worker.

Both must run BEFORE importing utils.shared, which builds the GCS client at
import time from GOOGLE_APPLICATION_CREDENTIALS.
"""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

_SERVER_DIR = Path(__file__).parent


def force_utf8_stdio() -> None:
    """Windows consoles default to cp1252, which can't encode Hebrew/Arabic
    course names or filenames; any log line containing one would crash the
    process (this used to kill embedding jobs mid-flight)."""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def resolve_gcp_credentials() -> None:
    """Make a relative GOOGLE_APPLICATION_CREDENTIALS path relative to server/,
    so it works from any working directory. Absolute paths (start.sh) are kept.

    server/.env is loaded first: otherwise the default below would be set
    before database.py's load_dotenv() runs, and since load_dotenv never
    overrides a set variable, a path configured only in .env would be ignored.
    """
    load_dotenv(_SERVER_DIR / ".env")
    cred = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "gcp_key.json")
    if not Path(cred).is_absolute():
        os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = str(_SERVER_DIR / cred)
