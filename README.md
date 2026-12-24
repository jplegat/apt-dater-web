# apt-dater-web

A web UI for keeping Debian, Ubuntu and Raspberry Pi OS hosts up to date, in the
spirit of [apt-dater](https://github.com/DE-IBH/apt-dater).

- **Hosts** run Debian's `apt-dater-host` package (updated by apt like everything else)
  plus `adw-gate`, a small forced-command script.
- **The manager** is this app, in one container: FastAPI + asyncssh, a static UI and
  xterm.js. It speaks the apt-dater-host protocol over SSH.

## Features
- Dashboard of all hosts: pending updates, security updates, reboot needed, uptime.
- Refresh (`apt-get update`) per host or all; background refresh every 6 h by default.
- Update all (`apt-get dist-upgrade`) or selected packages in a live browser terminal: you
  can answer dpkg prompts. This installs pending package updates; it never moves a host
  to a new distro release (no `do-release-upgrade`). Sessions keep running if the browser closes; reopen to re-attach.
- Reboot, with automatic re-check once the host is back.
- History of updates and reboots with full logs.
- Add, edit and remove hosts from the UI: a wizard gives a one-line setup command
  for the new host, then tests the connection (host key, login, apt-dater-host, gate).

## Security model
- The app has its own SSH key (`data/ssh/id_ed25519`). On each host it is bound to
  `adw-gate` with `restrict,pty,command=...`, so it can only run
  `status|refresh|kernel|upgrade|install <pkgs>|reboot`: no shell, no forwarding.
  Package names are validated in both the app and the gate.
- Host keys are trusted on first use and pinned in `data/ssh/known_hosts`.
- State-changing API calls need an `X-ADW` header; WebSockets check `Origin`.
- Optional HTTP basic auth: set `ADW_PASSWORD` (and `ADW_USERNAME`).
  Without it, anyone on the LAN who can open the page can update and reboot hosts.
- Safari does not send basic-auth credentials on WebSocket handshakes, so the
  terminal WebSocket also accepts a ticket: the page gets one from
  `POST /api/ws-ticket` (which needs the login) and puts it in the socket URL.
  A ticket is random, works once and expires after 60 seconds.

## Layout of `/data`
```
hosts.yaml          hosts (edited by the UI)
state.json          last status per host
history/<host>/     <id>.log + <id>.json per update/reboot
ssh/id_ed25519      app key (generated on first start if missing)
ssh/known_hosts     pinned host keys
```

## Settings (environment)
| Variable | Default | |
|---|---|---|
| `ADW_PUBLIC_URL` | from request | Base URL used in the setup command |
| `ADW_CHECK_INTERVAL_MIN` | `360` | Background check interval; `0` disables |
| `ADW_CHECK_MODE` | `refresh` | `refresh` (apt-get update first) or `status` |
| `ADW_CONCURRENCY` | `4` | Hosts checked in parallel |
| `ADW_USERNAME` / `ADW_PASSWORD` | `admin` / empty | Basic auth when a password is set |

## Image and deploy
The image is published to GitHub Container Registry for amd64 and arm64:
```
ghcr.io/jplegat/apt-dater-web:latest     # main branch, rebuilt weekly for Debian updates
ghcr.io/jplegat/apt-dater-web:0.1.0      # release tags (git tag v0.1.0)
```
GitHub Actions (`.github/workflows/image.yml`) builds it on every push to `main`, on
`v*` tags, and every Monday (without cache, so Debian security updates get in).

Copy `compose.yaml` into a project folder on the Docker host (with Arcane: its
projects folder), set `ADW_PUBLIC_URL` and `ADW_PASSWORD`, and deploy. To update,
pull the image and redeploy (in Arcane: redeploy with *pull*, or its image-update
check).

To build locally instead: `docker build -t apt-dater-web .`

## Adding a host
Use **Add host** in the UI. It gives a one-line command to run on the new host as the
user the app will log in as:
```
curl -fsSL http://<app>/setup.sh | sh
```
It installs the `apt-dater-host` package and `/usr/local/sbin/adw-gate`, and appends
the app's restricted key to `~/.ssh/authorized_keys` (backing the file up first).
Then press **Test connection** and save.

## Troubleshooting

### Refresh fails: `Failed to execute 'sudo apt-get update' (256)`
apt-dater-host runs `apt-get` through `sudo`, and the app runs it without a terminal,
so sudo cannot ask for a password. On a host where sudo wants one, the SSH output is:
```
sudo: a terminal is required to read the password
sudo: a password is required
```
The UI then shows *"sudo asks <user> for a password on this host"*, and the host's
details panel has this fix ready to copy. Run it once on the host (it asks for your
password one last time), then press **Refresh**:
```
echo '<user> ALL=(root) NOPASSWD: /usr/bin/apt-get, /usr/bin/systemd-run --quiet --on-active=5 /bin/systemctl reboot' \
  | sudo tee /etc/sudoers.d/apt-dater-web >/dev/null \
  && sudo chmod 440 /etc/sudoers.d/apt-dater-web && sudo visudo -c
```
Only `apt-get` and the exact reboot command the gate uses run without a password;
anything else still asks. Raspberry Pi OS images usually allow passwordless sudo for
the first user already, which is why this tends to show up on Ubuntu hosts first.

While refresh fails, the app falls back to `status` (no sudo needed), so the host's
OS, kernel and reboot flag still show; its update list is only as fresh as the host's
last successful `apt-get update`.

### `dmesg: read kernel buffer failed: Operation not permitted`
Harmless. apt-dater-host reads the kernel log to work out kernel details, and Ubuntu
does not let normal users read it. The app ignores it.

### Raspberry Pi hosts show kernel state "not recognised"
apt-dater-host cannot match Raspberry Pi kernels to a package (`KERNELINFO 2`). The
gate also reports the `/var/run/reboot-required` flag that Debian and Ubuntu packages
set, and the UI uses that (plus apt-dater-host's own check where it works).

### Update window says "Could not connect" in Safari (iPhone, iPad, Mac)
Images before `4ac2a2d` (24 Dec 2026) needed the basic-auth login on the terminal
WebSocket, which Safari does not send, so the server refused it and nothing ran on
the host. Pull the current image. If the terminal still cannot connect, it now prints
the reason: an SSH error, or the WebSocket close code (`1008` means not authorised).

## Develop
```
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python fastapi==0.115.11 uvicorn==0.32.0 \
  websockets==15.0.1 asyncssh==2.20.0 pyyaml pydantic==2.10.6   # = Debian trixie versions
ADW_DATA=$PWD/data .venv/bin/python -m uvicorn app.main:app --port 8180
```
