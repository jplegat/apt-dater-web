"""Paths and settings, all taken from the environment."""

from __future__ import annotations

import os
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
HOSTFILES_DIR = APP_DIR / "hostfiles"

DATA_DIR = Path(os.environ.get("ADW_DATA", "/data"))
HOSTS_FILE = DATA_DIR / "hosts.yaml"
STATE_FILE = DATA_DIR / "state.json"
HISTORY_DIR = DATA_DIR / "history"
SSH_DIR = DATA_DIR / "ssh"
KEY_FILE = SSH_DIR / "id_ed25519"
KNOWN_HOSTS_FILE = SSH_DIR / "known_hosts"


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


# Background check: every N minutes run `refresh` (apt-get update + status)
# or `status` (no apt-get update) on every host. 0 disables it.
CHECK_INTERVAL_MIN = _int("ADW_CHECK_INTERVAL_MIN", 360)
CHECK_MODE = os.environ.get("ADW_CHECK_MODE", "refresh")
if CHECK_MODE not in ("refresh", "status"):
    CHECK_MODE = "refresh"
CONCURRENCY = max(1, _int("ADW_CONCURRENCY", 4))
COMMAND_TIMEOUT_S = _int("ADW_COMMAND_TIMEOUT_S", 600)

# Optional HTTP basic auth for the whole UI (setup.sh and health stay open).
USERNAME = os.environ.get("ADW_USERNAME", "admin")
PASSWORD = os.environ.get("ADW_PASSWORD", "")

# Public URL of this app, used in the setup command shown to the user.
# Empty means "derive it from the browser's request".
PUBLIC_URL = os.environ.get("ADW_PUBLIC_URL", "").rstrip("/")

VERSION = "0.1.0"
