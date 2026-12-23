"""Parse the line protocol printed by apt-dater-host (plus adw-gate's extras).

Lines look like ``KEY: value``. The ones that matter:

    ADPROTO: 0.7
    LSBREL: Debian|13|trixie
    VIRT: Physical
    UNAME: Linux|aarch64
    FORBID: 0
    UUID: ...
    STATUS: <pkg>|<installed version>|<flag>
    KERNELINFO: <code> <running version>
    ADPERR: <error message>
    REBOOTREQ: 0|1            (adw-gate)
    REBOOTPKGS: pkg pkg       (adw-gate)
    UPTIME: <seconds>         (adw-gate)
    HOSTNAME: <name>          (adw-gate)
    SECURITY: <pkg>           (adw-gate)

STATUS flags: ``i`` installed, ``u=<ver>`` upgradable, ``h`` held,
``x`` installed but in no configured repository, ``b=<state>`` broken,
``d`` removed with config files left (``rc``), others as dpkg prints them.

KERNELINFO codes: 0 running the newest installed kernel, 1 reboot needed,
2 kernel not recognised (e.g. Raspberry Pi kernels), 9 error.
"""

from __future__ import annotations

from typing import Any


def parse(output: str) -> dict[str, Any]:
    info: dict[str, Any] = {
        "proto": None,
        "distro": None,
        "release": None,
        "codename": None,
        "virt": None,
        "kernel_name": None,
        "machine": None,
        "forbid": 0,
        "uuid": None,
        "kernel_code": None,
        "kernel_version": None,
        "reboot_flag": None,
        "reboot_pkgs": [],
        "uptime_s": None,
        "hostname": None,
        "installed_count": 0,
        "updates": [],
        "held": [],
        "extra": [],
        "broken": [],
        "errors": [],
    }
    security: set[str] = set()

    for raw in output.splitlines():
        line = raw.strip()
        if ": " not in line:
            continue
        key, _, value = line.partition(": ")
        value = value.strip()

        if key == "STATUS":
            parts = value.split("|")
            if len(parts) < 3:
                continue
            name, installed, flag = parts[0], parts[1], parts[2]
            if flag.startswith("u="):
                info["updates"].append(
                    {"name": name, "installed": installed, "candidate": flag[2:]}
                )
                info["installed_count"] += 1
            elif flag == "h":
                info["held"].append({"name": name, "installed": installed})
                info["installed_count"] += 1
            elif flag == "x":
                info["extra"].append({"name": name, "installed": installed})
                info["installed_count"] += 1
            elif flag.startswith("b"):
                info["broken"].append(
                    {"name": name, "installed": installed, "state": flag[2:] or flag}
                )
            elif flag == "i":
                info["installed_count"] += 1
            # "d" (deinstalled, config left) and others are not shown.
        elif key == "ADPROTO":
            info["proto"] = value
        elif key == "LSBREL":
            parts = (value.split("|") + ["", "", ""])[:3]
            info["distro"], info["release"], info["codename"] = (p or None for p in parts)
        elif key == "VIRT":
            info["virt"] = value
        elif key == "UNAME":
            parts = (value.split("|") + ["", ""])[:2]
            info["kernel_name"], info["machine"] = (p or None for p in parts)
        elif key == "FORBID":
            try:
                info["forbid"] = int(value)
            except ValueError:
                pass
        elif key == "UUID":
            info["uuid"] = value
        elif key == "KERNELINFO":
            code, _, version = value.partition(" ")
            try:
                info["kernel_code"] = int(code)
            except ValueError:
                pass
            info["kernel_version"] = version or None
        elif key == "ADPERR":
            info["errors"].append(value)
        elif key == "REBOOTREQ":
            info["reboot_flag"] = value == "1"
        elif key == "REBOOTPKGS":
            info["reboot_pkgs"] = value.split()
        elif key == "UPTIME":
            try:
                info["uptime_s"] = int(value)
            except ValueError:
                pass
        elif key == "HOSTNAME":
            info["hostname"] = value
        elif key == "SECURITY":
            security.add(value)

    for upd in info["updates"]:
        # apt-get -s prints the bare package name; dpkg may add ":arch".
        upd["security"] = upd["name"] in security or upd["name"].split(":")[0] in security
    info["updates"].sort(key=lambda u: (not u["security"], u["name"]))
    info["security_count"] = sum(1 for u in info["updates"] if u["security"])

    # Reboot: trust the /var/run/reboot-required flag when adw-gate sent it,
    # and also apt-dater-host's own kernel check when it could decide.
    if info["reboot_flag"] is True or info["kernel_code"] == 1:
        info["reboot_required"] = True
    elif info["reboot_flag"] is False and info["kernel_code"] in (0, 2, 9, None):
        info["reboot_required"] = False
    else:
        info["reboot_required"] = None

    return info
