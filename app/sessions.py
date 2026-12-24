"""Interactive upgrade/install sessions in a remote PTY, shown in the browser.

A session keeps running when the browser goes away (apt must not be cut off
halfway); reopening the host's terminal re-attaches and replays the output.
Each session is logged to history/<host>/<id>.log with a .json beside it.
"""

from __future__ import annotations

import asyncio
import codecs
import json
import logging
import re
import time
import uuid
from typing import Any, Awaitable, Callable

import asyncssh

from . import config, sshclient
from .store import Busy, Store

log = logging.getLogger("adw.sessions")

PKG_RE = re.compile(r"^[a-z0-9][a-z0-9.+-]*(:[a-z0-9-]+)?$")
REPLAY_LIMIT = 512 * 1024  # characters kept in memory for re-attaching

Sender = Callable[[dict[str, Any]], Awaitable[None]]


class Session:
    def __init__(self, store: Store, host: str, action: str, packages: list[str]):
        self.store = store
        self.host = host
        self.action = action
        self.packages = packages
        self.id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
        self.started_at = time.time()
        self.ended_at: float | None = None
        self.exit_code: int | None = None
        self.error: str | None = None
        self.replay = ""
        self.subscribers: dict[int, Sender] = {}
        self.proc: asyncssh.SSHClientProcess | None = None
        self.conn: asyncssh.SSHClientConnection | None = None
        self._decoder = codecs.getincrementaldecoder("utf-8")("replace")
        hist = config.HISTORY_DIR / host
        hist.mkdir(parents=True, exist_ok=True)
        self.log_path = hist / f"{self.id}.log"
        self.meta_path = hist / f"{self.id}.json"
        self._log = self.log_path.open("ab")

    @property
    def command(self) -> str:
        return " ".join(["apt-dater-host", self.action, *self.packages])

    @property
    def running(self) -> bool:
        return self.ended_at is None

    def meta(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "host": self.host,
            "action": self.action,
            "packages": self.packages,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "exit_code": self.exit_code,
            "error": self.error,
            "running": self.running,
        }

    def _write_meta(self) -> None:
        self.meta_path.write_text(json.dumps(self.meta()))

    async def start(self, cols: int, rows: int) -> None:
        host = self.store.hosts[self.host]
        self._write_meta()
        self.conn = await sshclient.connect(host.address, host.port, host.user)
        try:
            self.proc = await self.conn.create_process(
                self.command,
                term_type="xterm-256color",
                term_size=(cols, rows),
                encoding=None,
                stderr=asyncssh.STDOUT,
            )
        except (OSError, asyncssh.Error) as exc:
            self.conn.close()
            raise sshclient.SSHError(f"{host.address}: cannot start '{self.command}': {exc}") from exc
        asyncio.create_task(self._pump())

    async def _emit(self, msg: dict[str, Any]) -> None:
        for key, send in list(self.subscribers.items()):
            try:
                await send(msg)
            except Exception:
                self.subscribers.pop(key, None)

    async def _output(self, data: bytes) -> None:
        self._log.write(data)
        self._log.flush()
        text = self._decoder.decode(data)
        if not text:
            return
        self.replay = (self.replay + text)[-REPLAY_LIMIT:]
        await self._emit({"type": "output", "data": text})

    async def _pump(self) -> None:
        assert self.proc is not None
        try:
            while True:
                data = await self.proc.stdout.read(65536)
                if not data:
                    break
                await self._output(data)
            await self.proc.wait()
            self.exit_code = self.proc.exit_status
        except Exception as exc:  # connection dropped, host rebooted, ...
            log.warning("session %s on %s ended: %s", self.id, self.host, exc)
            self.error = str(exc) or exc.__class__.__name__
        finally:
            await self._finish()

    async def _finish(self) -> None:
        self.ended_at = time.time()
        if self.exit_code is None and self.error is None:
            self.error = "connection closed"
        self._log.close()
        self._write_meta()
        if self.conn is not None:
            self.conn.close()
        await self._emit({"type": "exit", "code": self.exit_code, "error": self.error})
        manager.release(self)
        # Refresh the host's status so the card shows the result.
        asyncio.create_task(self._recheck())

    async def _recheck(self) -> None:
        try:
            await self.store.check(self.host, "status")
        except Busy:
            pass
        except Exception:
            log.exception("post-session check failed for %s", self.host)

    def write(self, data: str) -> None:
        if self.proc is not None and self.running:
            self.proc.stdin.write(data.encode())

    def resize(self, cols: int, rows: int) -> None:
        if self.proc is not None and self.running:
            try:
                self.proc.change_terminal_size(cols, rows)
            except Exception:
                pass


class SessionManager:
    def __init__(self) -> None:
        self.store: Store | None = None
        self.active: dict[str, Session] = {}   # host name -> running session

    def get(self, host: str) -> Session | None:
        return self.active.get(host)

    async def start(
        self, host: str, action: str, packages: list[str], cols: int, rows: int
    ) -> Session:
        store = self.store
        assert store is not None
        if host not in store.hosts:
            raise KeyError(host)
        if action not in ("upgrade", "install"):
            raise ValueError("action must be upgrade or install")
        if action == "install":
            if not packages or not all(PKG_RE.match(p) for p in packages):
                raise ValueError("invalid package list")
        else:
            packages = []
        lock = store.locks[host]
        if lock.locked() or host in self.active:
            raise Busy(f"{host} is busy ({store.state[host].get('busy')})")
        await lock.acquire()
        session = Session(store, host, action, packages)
        self.active[host] = session
        store.set_busy(host, "upgrading" if action == "upgrade" else "installing")
        store.state[host]["session"] = session.id
        try:
            await session.start(cols, rows)
        except Exception as exc:
            session.error = str(exc)
            session.ended_at = time.time()
            session._log.close()
            session._write_meta()
            self.release(session)
            raise
        return session

    def release(self, session: Session) -> None:
        store = self.store
        if self.active.get(session.host) is session:
            self.active.pop(session.host)
        if store is not None and session.host in store.state:
            store.state[session.host]["session"] = None
            store.set_busy(session.host, None)
            lock = store.locks.get(session.host)
            if lock is not None and lock.locked():
                lock.release()


manager = SessionManager()


def history(host: str, limit: int = 50) -> list[dict[str, Any]]:
    folder = config.HISTORY_DIR / host
    if not folder.is_dir():
        return []
    items = []
    for meta in sorted(folder.glob("*.json"), reverse=True)[:limit]:
        try:
            items.append(json.loads(meta.read_text()))
        except ValueError:
            continue
    running = manager.get(host)
    for item in items:
        if running is not None and item["id"] == running.id:
            item.update(running.meta())
        elif item.get("running"):
            # Left over from before a restart of the app.
            item["running"] = False
            item["error"] = item.get("error") or "interrupted (app restarted)"
    return items


def record(host: str, action: str, text: str, *, exit_code: int | None, error: str | None) -> None:
    """Write a one-shot history entry (used for reboots)."""
    sid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    folder = config.HISTORY_DIR / host
    folder.mkdir(parents=True, exist_ok=True)
    now = time.time()
    (folder / f"{sid}.log").write_text(text)
    (folder / f"{sid}.json").write_text(
        json.dumps(
            {
                "id": sid,
                "host": host,
                "action": action,
                "packages": [],
                "started_at": now,
                "ended_at": now,
                "exit_code": exit_code,
                "error": error,
                "running": False,
            }
        )
    )
