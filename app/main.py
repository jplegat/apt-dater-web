"""apt-dater-web: a web UI that manages Debian/Ubuntu hosts through apt-dater-host."""

from __future__ import annotations

import asyncio
import base64
import binascii
import hmac
import logging
import re
import secrets
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from . import config, sessions, sshclient
from .store import Busy, Host, Store

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
)
log = logging.getLogger("adw")
logging.getLogger("asyncssh").setLevel(logging.WARNING)

store = Store()
sessions.manager.store = store
PUBLIC_KEY = ""
ID_RE = re.compile(r"^[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$")

# Host keys seen by "Test connection", so saving can trust exactly that key.
tested_keys: dict[str, tuple[float, sshclient.HostKey]] = {}


async def scheduler() -> None:
    await asyncio.sleep(5)
    # On start, get a status for hosts that have none yet (cheap, no apt-get update).
    never = [n for n in store.hosts if not store.state.get(n, {}).get("checked_at")]
    await asyncio.gather(*(_quiet_check(n, "status") for n in never))
    if config.CHECK_INTERVAL_MIN <= 0:
        return
    while True:
        await asyncio.sleep(config.CHECK_INTERVAL_MIN * 60)
        log.info("scheduled %s of all hosts", config.CHECK_MODE)
        await store.check_all(config.CHECK_MODE)


async def _quiet_check(name: str, mode: str) -> None:
    try:
        await store.check(name, mode)
    except Exception as exc:
        log.info("check %s: %s", name, exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global PUBLIC_KEY
    store.load()
    PUBLIC_KEY = sshclient.ensure_key()
    log.info("apt-dater-web %s, %d host(s), key: %s", config.VERSION, len(store.hosts), PUBLIC_KEY)
    task = asyncio.create_task(scheduler())
    yield
    task.cancel()


app = FastAPI(title="apt-dater-web", version=config.VERSION, lifespan=lifespan, docs_url=None, redoc_url=None)


# ---- auth and CSRF -------------------------------------------------------------
OPEN_PATHS = ("/setup.sh", "/api/health")


def _auth_ok(header: str | None) -> bool:
    if not config.PASSWORD:
        return True
    if not header or not header.lower().startswith("basic "):
        return False
    try:
        user, _, pw = base64.b64decode(header[6:]).decode().partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return False
    return hmac.compare_digest(user, config.USERNAME) & hmac.compare_digest(pw, config.PASSWORD)


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if path not in OPEN_PATHS and not _auth_ok(request.headers.get("authorization")):
        return PlainTextResponse(
            "authentication required", 401, headers={"WWW-Authenticate": 'Basic realm="apt-dater-web"'}
        )
    # State-changing API calls must carry a header that a cross-site form or
    # image cannot send without a CORS preflight (which this app never allows).
    if path.startswith("/api/") and request.method not in ("GET", "HEAD") and request.headers.get("x-adw") != "1":
        return PlainTextResponse("missing X-ADW header", 403)
    return await call_next(request)


# Single-use tickets for opening a terminal WebSocket. Safari (iOS and macOS)
# does not send basic-auth credentials on WebSocket handshakes, so the page
# gets a ticket over the authenticated API and puts it in the socket URL.
TICKET_TTL_S = 60
ws_tickets: dict[str, float] = {}


@app.post("/api/ws-ticket")
async def ws_ticket() -> dict[str, str]:
    now = time.time()
    for t, exp in list(ws_tickets.items()):
        if exp < now:
            ws_tickets.pop(t, None)
    ticket = secrets.token_urlsafe(24)
    ws_tickets[ticket] = now + TICKET_TTL_S
    return {"ticket": ticket}


def _ws_allowed(ws: WebSocket) -> bool:
    if config.PASSWORD and not _auth_ok(ws.headers.get("authorization")):
        exp = ws_tickets.pop(ws.query_params.get("ticket", ""), 0)
        if exp < time.time():
            return False
    origin = ws.headers.get("origin")
    if origin:
        host = ws.headers.get("host", "")
        if origin.split("://", 1)[-1] != host:
            return False
    return True


# ---- helpers -----------------------------------------------------------------------
def _host_or_404(name: str) -> Host:
    host = store.hosts.get(name)
    if host is None:
        raise HTTPException(404, f"no host named '{name}'")
    return host


def _host_view(name: str) -> dict[str, Any]:
    view = store.view(name)
    s = sessions.manager.get(name)
    view["session"] = s.meta() if s else None
    return view


def _public_url(request: Request) -> str:
    if config.PUBLIC_URL:
        return config.PUBLIC_URL
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", "localhost"))
    return f"{proto}://{host}"


# ---- API ---------------------------------------------------------------------------
@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "version": config.VERSION}


@app.get("/api/info")
async def info(request: Request) -> dict[str, Any]:
    base = _public_url(request)
    return {
        "version": config.VERSION,
        "public_key": PUBLIC_KEY,
        "setup_url": f"{base}/setup.sh",
        "setup_command": f"curl -fsSL {base}/setup.sh | sh",
        "check_interval_min": config.CHECK_INTERVAL_MIN,
        "check_mode": config.CHECK_MODE,
        "last_check_all": store.last_check_all,
        "auth": bool(config.PASSWORD),
    }


@app.get("/api/hosts")
async def list_hosts() -> list[dict[str, Any]]:
    return [_host_view(n) for n in sorted(store.hosts, key=lambda n: (store.hosts[n].group.lower(), n.lower()))]


@app.get("/api/hosts/{name}")
async def get_host(name: str) -> dict[str, Any]:
    _host_or_404(name)
    return _host_view(name)


class TestRequest(BaseModel):
    address: str
    port: int = Field(22, ge=1, le=65535)
    user: str


@app.post("/api/test")
async def test_connection(req: TestRequest) -> dict[str, Any]:
    """Check a host before saving it: host key, login, apt-dater-host, sudo."""
    try:
        probe = Host(name="probe", address=req.address, port=req.port, user=req.user)
    except ValidationError as exc:
        raise HTTPException(422, _validation_message(exc))
    result: dict[str, Any] = {"ok": False, "steps": []}
    steps = result["steps"]

    try:
        hk = await sshclient.fetch_host_key(probe.address, probe.port)
    except sshclient.SSHError as exc:
        steps.append({"step": "reach", "ok": False, "detail": str(exc)})
        return result
    tested_keys[f"{probe.address}:{probe.port}"] = (time.time(), hk)
    known = sshclient.is_known(probe.address, probe.port)
    result["host_key"] = {"type": hk.key_type, "fingerprint": hk.fingerprint, "known": known}
    steps.append({"step": "reach", "ok": True, "detail": f"{hk.key_type} {hk.fingerprint}"})

    try:
        rc, out, err = await sshclient.run(
            probe.address, probe.port, probe.user, "apt-dater-host status",
            trust=None if known else hk, timeout=120,
        )
    except sshclient.SSHError as exc:
        steps.append({"step": "login", "ok": False, "detail": str(exc)})
        return result
    steps.append({"step": "login", "ok": True, "detail": f"logged in as {probe.user}"})

    from .parser import parse

    parsed = parse(out)
    text = (err or out).strip()
    if parsed["proto"] is None:
        if "not allowed" in text or "ADW-ERR" in text:
            detail = "the key works but adw-gate refused: " + text[-200:]
        elif "not found" in text:
            detail = "apt-dater-host is not installed (run the setup command)"
        else:
            detail = text[-300:] or f"exit code {rc}"
        steps.append({"step": "apt-dater-host", "ok": False, "detail": detail})
        return result
    gate = parsed["reboot_flag"] is not None
    steps.append({
        "step": "apt-dater-host",
        "ok": True,
        "detail": f"protocol {parsed['proto']}, {parsed['distro']} {parsed['release']} ({parsed['codename']}), "
                  f"{len(parsed['updates'])} update(s)",
    })
    steps.append({
        "step": "restricted key",
        "ok": gate,
        "warn": not gate,
        "detail": "key is bound to adw-gate" if gate
        else "key is not bound to adw-gate: reboot and reboot detection will not work (re-run the setup command)",
    })
    result["ok"] = True
    result["summary"] = {
        "distro": parsed["distro"], "release": parsed["release"], "codename": parsed["codename"],
        "machine": parsed["machine"], "hostname": parsed["hostname"], "updates": len(parsed["updates"]),
    }
    return result


def _validation_message(exc: ValidationError) -> str:
    return "; ".join(f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors())


def _trust_tested_key(host: Host) -> None:
    entry = tested_keys.pop(f"{host.address}:{host.port}", None)
    if entry and time.time() - entry[0] < 1800 and not sshclient.is_known(host.address, host.port):
        sshclient.remember_host_key(entry[1])


@app.post("/api/hosts", status_code=201)
async def add_host(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        host = Host(**payload)
    except ValidationError as exc:
        raise HTTPException(422, _validation_message(exc))
    try:
        store.add(host)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    _trust_tested_key(host)
    asyncio.create_task(_quiet_check(host.name, "status"))
    return _host_view(host.name)


@app.put("/api/hosts/{name}")
async def edit_host(name: str, payload: dict[str, Any]) -> dict[str, Any]:
    old = _host_or_404(name)
    try:
        host = Host(**payload)
    except ValidationError as exc:
        raise HTTPException(422, _validation_message(exc))
    try:
        store.update(name, host)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except Busy as exc:
        raise HTTPException(409, str(exc))
    if (old.address, old.port) != (host.address, host.port):
        _trust_tested_key(host)
    return _host_view(host.name)


@app.delete("/api/hosts/{name}")
async def delete_host(name: str, forget_key: bool = False) -> dict[str, Any]:
    host = _host_or_404(name)
    try:
        store.remove(name)
    except Busy as exc:
        raise HTTPException(409, str(exc))
    if forget_key and not any(
        (h.address, h.port) == (host.address, host.port) for h in store.hosts.values()
    ):
        sshclient.forget_host_key(host.address, host.port)
    return {"ok": True}


class CheckRequest(BaseModel):
    mode: str = "status"


@app.post("/api/hosts/{name}/check")
async def check_host(name: str, req: CheckRequest) -> dict[str, Any]:
    _host_or_404(name)
    try:
        await store.check(name, req.mode)
    except Busy as exc:
        raise HTTPException(409, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return _host_view(name)


@app.post("/api/check-all")
async def check_all(req: CheckRequest) -> dict[str, Any]:
    if req.mode not in ("status", "refresh"):
        raise HTTPException(422, "mode must be status or refresh")
    asyncio.create_task(store.check_all(req.mode))
    await asyncio.sleep(0.2)  # let the hosts show as busy in the reply
    return {"ok": True, "hosts": await list_hosts()}


@app.post("/api/hosts/{name}/reboot")
async def reboot_host(name: str) -> dict[str, Any]:
    host = _host_or_404(name)
    lock = store.locks[name]
    if lock.locked():
        raise HTTPException(409, f"{name} is busy")
    async with lock:
        try:
            rc, out, err = await sshclient.run(host.address, host.port, host.user, "reboot", timeout=30)
        except sshclient.SSHError as exc:
            raise HTTPException(502, str(exc))
    text = (out + err).strip()
    sessions.record(name, "reboot", text + "\n", exit_code=rc, error=None if rc == 0 else text[-300:])
    if rc != 0:
        raise HTTPException(502, text[-300:] or f"exit code {rc}")
    store.set_busy(name, "rebooting")
    asyncio.create_task(_after_reboot(name))
    return _host_view(name)


async def _after_reboot(name: str) -> None:
    await asyncio.sleep(40)
    for _ in range(20):
        if name not in store.hosts:
            return
        store.set_busy(name, None)
        try:
            view = await store.check(name, "status")
            if not view.get("error"):
                return
        except Busy:
            return
        except Exception:
            pass
        store.set_busy(name, "rebooting")
        await asyncio.sleep(15)
    store.set_busy(name, None)


@app.get("/api/hosts/{name}/history")
async def host_history(name: str) -> list[dict[str, Any]]:
    _host_or_404(name)
    return sessions.history(name)


@app.get("/api/hosts/{name}/history/{sid}")
async def host_history_log(name: str, sid: str) -> PlainTextResponse:
    _host_or_404(name)
    if not ID_RE.match(sid):
        raise HTTPException(404, "no such entry")
    path = config.HISTORY_DIR / name / f"{sid}.log"
    if not path.is_file():
        raise HTTPException(404, "no such entry")
    return PlainTextResponse(path.read_bytes().decode("utf-8", "replace"))


# ---- terminal websocket ------------------------------------------------------------
@app.websocket("/ws/hosts/{name}/session")
async def session_ws(ws: WebSocket, name: str) -> None:
    if not _ws_allowed(ws):
        await ws.close(code=1008)
        return
    await ws.accept()
    q = ws.query_params
    cols = _clamp(q.get("cols"), 20, 400, 100)
    rows = _clamp(q.get("rows"), 5, 200, 30)

    if name not in store.hosts:
        await ws.send_json({"type": "error", "message": f"no host named '{name}'"})
        await ws.close()
        return

    session = sessions.manager.get(name)
    if session is None:
        action = q.get("action", "")
        if not action:
            await ws.send_json({"type": "error", "message": "nothing is running on this host"})
            await ws.close()
            return
        packages = [p for p in q.get("packages", "").split(",") if p]
        try:
            session = await sessions.manager.start(name, action, packages, cols, rows)
        except (Busy, ValueError, KeyError, sshclient.SSHError) as exc:
            await ws.send_json({"type": "error", "message": str(exc)})
            await ws.close()
            return
    else:
        session.resize(cols, rows)

    await ws.send_json({"type": "hello", "session": session.meta(), "replay": session.replay})
    key = id(ws)
    session.subscribers[key] = ws.send_json
    if not session.running:  # finished between start and subscribe
        await ws.send_json({"type": "exit", "code": session.exit_code, "error": session.error})
    try:
        while True:
            msg = await ws.receive_json()
            kind = msg.get("type")
            if kind == "input" and isinstance(msg.get("data"), str):
                session.write(msg["data"])
            elif kind == "resize":
                session.resize(_clamp(msg.get("cols"), 20, 400, cols), _clamp(msg.get("rows"), 5, 200, rows))
    except (WebSocketDisconnect, RuntimeError, ValueError):
        pass
    finally:
        session.subscribers.pop(key, None)


def _clamp(value: Any, lo: int, hi: int, default: int) -> int:
    try:
        return max(lo, min(hi, int(value)))
    except (TypeError, ValueError):
        return default


# ---- host setup script and the UI -------------------------------------------------
@app.get("/setup.sh")
async def setup_script(request: Request) -> PlainTextResponse:
    gate = (config.HOSTFILES_DIR / "adw-gate").read_text().rstrip("\n")
    tmpl = (config.HOSTFILES_DIR / "setup.sh.tmpl").read_text()
    script = (
        tmpl.replace("__PUBKEY__", PUBLIC_KEY)
        .replace("__SETUP_URL__", f"{_public_url(request)}/setup.sh")
        .replace("__GATE__", gate)
    )
    return PlainTextResponse(script, media_type="text/x-shellscript")


@app.get("/")
async def index() -> FileResponse:
    return FileResponse(config.STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/static", StaticFiles(directory=config.STATIC_DIR), name="static")
