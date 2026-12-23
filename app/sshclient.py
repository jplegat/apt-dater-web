"""SSH access to managed hosts, with the app's own key and known_hosts file."""

from __future__ import annotations

import asyncio
import logging
import os
from dataclasses import dataclass

import asyncssh

from . import config

log = logging.getLogger("adw.ssh")


# Ask for the strongest common key type, like OpenSSH does, so the fingerprint
# shown matches what `ssh` users see. Connections later use whatever type is
# recorded in known_hosts.
PREFERRED_HOST_KEY_ALGS = (
    "ssh-ed25519",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "rsa-sha2-512",
    "rsa-sha2-256",
)


class SSHError(Exception):
    """A failure worth showing to the user as-is."""


@dataclass
class HostKey:
    pattern: str          # known_hosts host field, e.g. "10.0.0.5" or "[10.0.0.5]:2222"
    key: asyncssh.SSHKey

    @property
    def key_type(self) -> str:
        return self.key.get_algorithm()

    @property
    def fingerprint(self) -> str:
        return self.key.get_fingerprint("sha256")

    @property
    def line(self) -> str:
        body = self.key.export_public_key("openssh").decode().split()
        return f"{self.pattern} {body[0]} {body[1]}"


def known_hosts_pattern(address: str, port: int) -> str:
    return address if port == 22 else f"[{address}]:{port}"


def ensure_key() -> str:
    """Create the app key on first start; return the public key line."""
    config.SSH_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(config.SSH_DIR, 0o700)
    if not config.KEY_FILE.exists():
        log.info("generating SSH key %s", config.KEY_FILE)
        key = asyncssh.generate_private_key("ssh-ed25519", comment="apt-dater-web")
        key.write_private_key(str(config.KEY_FILE))
        key.write_public_key(str(config.KEY_FILE) + ".pub")
    os.chmod(config.KEY_FILE, 0o600)
    config.KNOWN_HOSTS_FILE.touch(exist_ok=True)
    pub = asyncssh.read_private_key(str(config.KEY_FILE)).export_public_key("openssh")
    parts = pub.decode().split()
    return f"{parts[0]} {parts[1]} apt-dater-web"


def _known_patterns() -> set[str]:
    patterns: set[str] = set()
    try:
        for line in config.KNOWN_HOSTS_FILE.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            patterns.update(line.split()[0].split(","))
    except FileNotFoundError:
        pass
    return patterns


def is_known(address: str, port: int) -> bool:
    return known_hosts_pattern(address, port) in _known_patterns()


def remember_host_key(hk: HostKey) -> None:
    if hk.pattern in _known_patterns():
        return
    with config.KNOWN_HOSTS_FILE.open("a") as fh:
        fh.write(hk.line + "\n")
    log.info("added %s %s to known_hosts", hk.pattern, hk.fingerprint)


def forget_host_key(address: str, port: int) -> None:
    pattern = known_hosts_pattern(address, port)
    try:
        lines = config.KNOWN_HOSTS_FILE.read_text().splitlines()
    except FileNotFoundError:
        return
    kept = [l for l in lines if pattern not in l.split()[0].split(",")] if lines else []
    config.KNOWN_HOSTS_FILE.write_text("".join(l + "\n" for l in kept))


async def fetch_host_key(address: str, port: int) -> HostKey:
    try:
        key = await asyncio.wait_for(
            asyncssh.get_server_host_key(
                address, port, config=None, server_host_key_algs=PREFERRED_HOST_KEY_ALGS
            ),
            timeout=10,
        )
    except (OSError, asyncio.TimeoutError, asyncssh.Error) as exc:
        raise SSHError(f"cannot reach {address}:{port}: {_describe(exc)}") from exc
    if key is None:
        raise SSHError(f"{address}:{port} did not offer a host key")
    return HostKey(known_hosts_pattern(address, port), key)


def _describe(exc: BaseException) -> str:
    if isinstance(exc, asyncio.TimeoutError):
        return "timed out"
    if isinstance(exc, asyncssh.PermissionDenied):
        return "permission denied (is the app key in authorized_keys?)"
    if isinstance(exc, asyncssh.HostKeyNotVerifiable):
        return "host key does not match known_hosts (host reinstalled? re-test it in the UI)"
    if isinstance(exc, ConnectionRefusedError):
        return "connection refused"
    return str(exc) or exc.__class__.__name__


async def connect(
    address: str,
    port: int,
    user: str,
    *,
    trust: HostKey | None = None,
) -> asyncssh.SSHClientConnection:
    """Connect with the app key.

    Unknown hosts are trusted on first use (like StrictHostKeyChecking=accept-new);
    a changed key is refused. With ``trust``, that key alone is accepted and
    nothing is written (used by "Test connection" before a host is saved).
    """
    if trust is not None:
        known_hosts = ([trust.key], [], [])
    else:
        if not is_known(address, port):
            remember_host_key(await fetch_host_key(address, port))
        known_hosts = str(config.KNOWN_HOSTS_FILE)
    try:
        return await asyncio.wait_for(
            asyncssh.connect(
                address,
                port=port,
                username=user,
                client_keys=[str(config.KEY_FILE)],
                known_hosts=known_hosts,
                agent_path=None,
                config=None,
                preferred_auth="publickey",
                keepalive_interval=30,
                login_timeout=15,
            ),
            timeout=20,
        )
    except (OSError, asyncio.TimeoutError, asyncssh.Error) as exc:
        raise SSHError(f"{user}@{address}:{port}: {_describe(exc)}") from exc


async def run(
    address: str,
    port: int,
    user: str,
    command: str,
    *,
    trust: HostKey | None = None,
    timeout: int | None = None,
) -> tuple[int, str, str]:
    conn = await connect(address, port, user, trust=trust)
    try:
        result = await conn.run(
            command, check=False, timeout=timeout or config.COMMAND_TIMEOUT_S
        )
    except asyncssh.TimeoutError as exc:
        raise SSHError(f"'{command}' timed out on {address}") from exc
    except (OSError, asyncssh.Error) as exc:
        raise SSHError(f"{address}: {_describe(exc)}") from exc
    finally:
        conn.close()
    rc = result.exit_status if result.exit_status is not None else -1
    return rc, str(result.stdout or ""), str(result.stderr or "")
