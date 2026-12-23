"""Hosts (hosts.yaml), their last known status (state.json) and checks."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from typing import Any

import yaml
from pydantic import BaseModel, Field, field_validator

from . import config, parser, sshclient

log = logging.getLogger("adw.store")

NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$")
ADDR_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$")
USER_RE = re.compile(r"^[a-z_][a-z0-9_.-]{0,31}$")


class Host(BaseModel):
    name: str
    address: str
    port: int = Field(22, ge=1, le=65535)
    user: str
    group: str = ""

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not NAME_RE.match(v):
            raise ValueError("letters, digits, '.', '_' or '-' (max 63)")
        return v

    @field_validator("address")
    @classmethod
    def _address(cls, v: str) -> str:
        v = v.strip()
        if not ADDR_RE.match(v):
            raise ValueError("a hostname or IP address")
        return v

    @field_validator("user")
    @classmethod
    def _user(cls, v: str) -> str:
        v = v.strip()
        if not USER_RE.match(v):
            raise ValueError("a Unix user name")
        return v

    @field_validator("group")
    @classmethod
    def _group(cls, v: str) -> str:
        return v.strip()[:40]


def sudo_fix(user: str) -> str:
    """Shell command that lets `user` run what apt-dater-host and the gate need, without a password."""
    rule = (
        f"{user} ALL=(root) NOPASSWD: /usr/bin/apt-get, "
        "/usr/bin/systemd-run --quiet --on-active=5 /bin/systemctl reboot"
    )
    return (
        f"echo '{rule}' | sudo tee /etc/sudoers.d/apt-dater-web >/dev/null && "
        "sudo chmod 440 /etc/sudoers.d/apt-dater-web && sudo visudo -c"
    )


class Busy(Exception):
    pass


class Store:
    def __init__(self) -> None:
        self.hosts: dict[str, Host] = {}
        self.state: dict[str, dict[str, Any]] = {}
        self.locks: dict[str, asyncio.Lock] = {}
        self.sem = asyncio.Semaphore(config.CONCURRENCY)
        self.last_check_all: float | None = None

    # ---- persistence -------------------------------------------------------
    def load(self) -> None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        if config.HOSTS_FILE.exists():
            raw = yaml.safe_load(config.HOSTS_FILE.read_text()) or {}
            for item in raw.get("hosts", []) or []:
                try:
                    host = Host(**item)
                    self.hosts[host.name] = host
                except Exception as exc:  # keep going; show it in the log
                    log.error("skipping invalid host %r: %s", item, exc)
        if config.STATE_FILE.exists():
            try:
                self.state = json.loads(config.STATE_FILE.read_text())
            except ValueError:
                self.state = {}
        for name in self.hosts:
            st = self.state.setdefault(name, {})
            st["busy"] = None  # nothing survives a restart
            self.locks.setdefault(name, asyncio.Lock())
        self.state = {k: v for k, v in self.state.items() if k in self.hosts}

    def save_hosts(self) -> None:
        data = {
            "hosts": [
                h.model_dump() for h in sorted(self.hosts.values(), key=lambda h: h.name)
            ]
        }
        tmp = config.HOSTS_FILE.with_suffix(".tmp")
        tmp.write_text(
            "# Managed by apt-dater-web; editing by hand is fine while it is stopped.\n"
            + yaml.safe_dump(data, sort_keys=False)
        )
        tmp.replace(config.HOSTS_FILE)

    def save_state(self) -> None:
        tmp = config.STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state))
        tmp.replace(config.STATE_FILE)

    # ---- hosts -------------------------------------------------------------
    def add(self, host: Host) -> None:
        if host.name in self.hosts:
            raise ValueError(f"a host named '{host.name}' already exists")
        self.hosts[host.name] = host
        self.state[host.name] = {"busy": None}
        self.locks[host.name] = asyncio.Lock()
        self.save_hosts()
        self.save_state()

    def update(self, name: str, host: Host) -> None:
        if name not in self.hosts:
            raise KeyError(name)
        if self.locks[name].locked():
            raise Busy(f"{name} is busy")
        if host.name != name:
            if host.name in self.hosts:
                raise ValueError(f"a host named '{host.name}' already exists")
            self.hosts.pop(name)
            self.state[host.name] = self.state.pop(name, {"busy": None})
            self.locks[host.name] = self.locks.pop(name)
        self.hosts[host.name] = host
        self.save_hosts()
        self.save_state()

    def remove(self, name: str) -> None:
        if name not in self.hosts:
            raise KeyError(name)
        if self.locks[name].locked():
            raise Busy(f"{name} is busy")
        self.hosts.pop(name)
        self.state.pop(name, None)
        self.locks.pop(name, None)
        self.save_hosts()
        self.save_state()

    def view(self, name: str) -> dict[str, Any]:
        host = self.hosts[name]
        st = self.state.get(name, {})
        return {**host.model_dump(), **st}

    def views(self) -> list[dict[str, Any]]:
        return [self.view(n) for n in sorted(self.hosts, key=lambda n: (self.hosts[n].group, n))]

    # ---- checks ------------------------------------------------------------
    def set_busy(self, name: str, what: str | None) -> None:
        if name in self.state:
            self.state[name]["busy"] = what

    async def check(self, name: str, mode: str = "status") -> dict[str, Any]:
        """Run `status` or `refresh` on one host and store the result."""
        if mode not in ("status", "refresh"):
            raise ValueError("mode must be status or refresh")
        host = self.hosts[name]
        lock = self.locks[name]
        if lock.locked():
            raise Busy(f"{name} is busy ({self.state[name].get('busy')})")
        async with lock, self.sem:
            self.set_busy(name, "refreshing" if mode == "refresh" else "checking")
            started = time.time()
            try:
                rc, out, err = await sshclient.run(
                    host.address, host.port, host.user, f"apt-dater-host {mode}"
                )
                info = parser.parse(out)
                if mode == "refresh" and info["proto"] is not None and not info["installed_count"]:
                    # apt-get update failed before any package list was printed:
                    # show the current list (status needs no sudo), keep the error.
                    _rc, s_out, _err = await sshclient.run(
                        host.address, host.port, host.user, "apt-dater-host status"
                    )
                    s_info = parser.parse(s_out)
                    if s_info["installed_count"]:
                        s_info["errors"] = info["errors"] + s_info["errors"]
                        info = s_info
                problem = None
                if info["proto"] is None:
                    problem = (err.strip() or out.strip() or f"exit code {rc}")[-500:]
                elif info["errors"]:
                    problem = "; ".join(info["errors"])
                elif rc != 0:
                    problem = (err.strip() or f"exit code {rc}")[-500:]
                st = self.state[name]
                st["fix"] = None
                if "a password is required" in err or "a terminal is required" in err:
                    problem = (
                        f"sudo asks {host.user} for a password on this host, so apt-get "
                        "update cannot run from here. Open the host for a one-line fix."
                    )
                    st["fix"] = sudo_fix(host.user)
                if info["proto"] is not None and info["installed_count"]:
                    st["status"] = info
                    st["checked_at"] = time.time()
                    if mode == "refresh":
                        st["refreshed_at"] = st["checked_at"]
                st["error"] = problem
            except sshclient.SSHError as exc:
                self.state[name]["error"] = str(exc)
            finally:
                self.state[name]["last_attempt"] = time.time()
                self.state[name]["duration_s"] = round(time.time() - started, 1)
                self.set_busy(name, None)
                self.save_state()
        return self.view(name)

    async def check_all(self, mode: str = "status") -> None:
        async def one(n: str) -> None:
            try:
                await self.check(n, mode)
            except Busy:
                pass
            except Exception:
                log.exception("check %s failed", n)

        await asyncio.gather(*(one(n) for n in list(self.hosts)))
        self.last_check_all = time.time()
