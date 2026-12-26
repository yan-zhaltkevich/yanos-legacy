"""Project registry (from /etc/yanos/projects.json written by yanos-apply), systemd status, root helper client."""
from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path

log = logging.getLogger("yanos.projects")

UNIT_PROPS = ("ActiveState", "SubState", "MainPID", "ControlGroup", "NRestarts",
              "ActiveEnterTimestampMonotonic", "UnitFileState", "Result")


@dataclass(frozen=True)
class Project:
    name: str
    title: str
    type: str                     # web | static | bot-module | worker | external (runs on its own, YanOS only shows it)
    subdomain: str = ""
    port: int | None = None
    health: str = "/health"
    static_dir: str = "public"
    mini_app: str = ""
    idle_sleep: bool = False
    icon: str = ""
    description: str = ""
    extra: dict = field(default_factory=dict, compare=False)

    @property
    def unit(self) -> str:
        return f"yanos-app@{self.name}.service"

    @property
    def has_process(self) -> bool:
        return self.type not in ("static", "external")

    @property
    def serves_http(self) -> bool:
        return self.type in ("web", "static", "external") and bool(self.subdomain)


class Registry:
    def __init__(self, projects_file: Path, domain: str):
        self.file = Path(projects_file)
        self.domain = domain.lower()
        self._mtime: float | None = None
        self._projects: dict[str, Project] = {}

    def _reload(self) -> None:
        try:
            mtime = self.file.stat().st_mtime
        except FileNotFoundError:
            self._projects, self._mtime = {}, None
            return
        if mtime == self._mtime:
            return
        try:
            raw = json.loads(self.file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            log.error("cannot read %s: %s", self.file, e)
            return
        known = set(Project.__dataclass_fields__)
        projects = {}
        for item in raw.get("projects", []):
            projects[item["name"]] = Project(**{k: v for k, v in item.items() if k in known and k != "extra"},
                                             extra={k: v for k, v in item.items() if k not in known})
        self._projects, self._mtime = projects, mtime

    def all(self) -> list[Project]:
        self._reload()
        return sorted(self._projects.values(), key=lambda p: p.name)

    def get(self, name: str) -> Project | None:
        self._reload()
        return self._projects.get(name)

    def by_host(self, host: str) -> Project | None:
        suffix = "." + self.domain
        if not host.endswith(suffix):
            return None
        sub = host[: -len(suffix)]
        for p in self.all():
            if p.serves_http and p.subdomain == sub:
                return p
        return None

    def url(self, p: Project) -> str | None:
        return f"https://{p.subdomain}.{self.domain}/" if p.serves_http else None


async def _run(*cmd: str, timeout: float = 10) -> tuple[int, str]:
    try:
        proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE,
                                                    stderr=asyncio.subprocess.STDOUT)
    except FileNotFoundError:
        return 127, f"{cmd[0]}: not found"
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        return 124, "timeout"
    return proc.returncode or 0, out.decode(errors="replace")


async def unit_status(unit: str) -> dict:
    """Read-only systemd status (works unprivileged for any unit)."""
    code, out = await _run("systemctl", "show", unit, "--no-pager", *(f"-p{p}" for p in UNIT_PROPS))
    props = dict(line.split("=", 1) for line in out.splitlines() if "=" in line) if code == 0 else {}
    return {
        "active": props.get("ActiveState", "unknown"),
        "sub": props.get("SubState", ""),
        "pid": int(props.get("MainPID", "0") or 0),
        "cgroup": props.get("ControlGroup", ""),
        "restarts": int(props.get("NRestarts", "0") or 0),
        "since_mono_us": int(props.get("ActiveEnterTimestampMonotonic", "0") or 0),
        "enabled": props.get("UnitFileState", ""),
        "result": props.get("Result", ""),
    }


def read_releases(path: Path) -> dict:
    """State published by yanos-update (current tag, history, held/failed releases)."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"current": "", "history": [], "failed": [], "held": None, "available": []}
    if (data.get("held") or {}).get("tag") == data.get("current"):
        data["held"] = None  # the held release has since been installed by hand
    return data


class Ctl:
    """Client of the root helper (yanos-ctl.socket). One command per connection, strict allow-list on the other side."""

    def __init__(self, socket_path: Path):
        self.path = str(socket_path)

    async def call(self, *args: str, timeout: float = 30) -> tuple[int, str]:
        try:
            reader, writer = await asyncio.wait_for(asyncio.open_unix_connection(self.path), 5)
        except (OSError, asyncio.TimeoutError, AttributeError) as e:
            return 255, f"yanos-ctl unavailable: {e}"
        try:
            writer.write((" ".join(args) + "\n").encode())
            await writer.drain()
            out = await asyncio.wait_for(reader.read(), timeout)
        except asyncio.TimeoutError:
            return 124, "timeout"
        finally:
            writer.close()
        text = out.decode(errors="replace")
        code = 1
        lines = text.rstrip("\n").split("\n")
        if lines and lines[-1].startswith("__exit="):
            code = int(lines.pop()[7:] or 1)
        return code, "\n".join(lines)

    async def action(self, project: str, action: str) -> tuple[int, str]:
        assert action in ("start", "stop", "restart")
        return await self.call(action, project)

    async def logs(self, project: str, lines: int = 200) -> str:
        return (await self.call("logs", project, str(max(1, min(lines, 2000)))))[1]

    async def update_now(self) -> tuple[int, str]:
        return await self.call("update-now")

    async def rollback(self) -> tuple[int, str]:
        return await self.call("rollback")

    async def core_logs(self, lines: int = 200) -> str:
        return (await self.call("core-logs", str(max(1, min(lines, 2000)))))[1]
