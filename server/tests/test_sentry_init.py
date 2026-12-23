"""Setting SENTRY_DSN must never stop the API from booting."""
import os
import subprocess
import sys
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[1]


def test_init_sentry_with_a_dsn_does_not_crash():
    # Runs in a subprocess: sentry_sdk.init patches FastAPI/Starlette globally.
    # sentry-sdk 2.42 raised ImportError here because jinja2 isn't installed.
    env = {**os.environ, "SENTRY_DSN": "https://public@o0.ingest.example.invalid/1"}
    code = (
        "import sentry_sdk, fastapi\n"
        "from observability import init_sentry\n"
        "init_sentry()\n"
        "assert sentry_sdk.get_client().is_active()\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=SERVER_DIR, env=env, capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr


def test_an_unhandled_error_is_reported_to_sentry_once():
    code = (
        "import google.cloud.storage as gcs\n"
        "from unittest.mock import MagicMock\n"
        "gcs.Client = MagicMock()\n"
        "import sentry_sdk\n"
        "from fastapi.testclient import TestClient\n"
        "from main import app\n"
        "events = []\n"
        "sentry_sdk.get_client().options['before_send'] = lambda e, hint: events.append(e)\n"
        "@app.get('/boom')\n"
        "def boom():\n"
        "    raise RuntimeError('kaboom')\n"
        "r = TestClient(app, raise_server_exceptions=False).get('/boom')\n"
        "assert r.status_code == 500 and 'kaboom' not in r.text, r.text\n"
        "assert len(events) == 1, [e.get('logentry') or e.get('exception') for e in events]\n"
        "assert 'kaboom' in [v['value'] for v in events[0]['exception']['values']]\n"
    )
    env = {
        **os.environ,
        "SENTRY_DSN": "https://public@o0.ingest.example.invalid/1",
        "SENTRY_TRACES_SAMPLE_RATE": "0",
        "PROXY_SHARED_SECRET": "",
    }
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=SERVER_DIR, env=env, capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    # The traceback must still reach our own logs.
    assert "RuntimeError: kaboom" in result.stdout
