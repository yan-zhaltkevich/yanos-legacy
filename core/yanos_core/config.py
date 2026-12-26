"""Core configuration: /etc/yanos/core.toml + secrets from the environment (/etc/yanos/secrets/core.env)."""
from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class External:
    """A service YanOS only watches (never manages), e.g. the friend's game."""
    unit: str
    title: str
    health: str | None = None
    url: str | None = None


@dataclass(frozen=True)
class Config:
    domain: str
    admin_host: str
    owner_id: int
    bot_username: str
    listen_port: int = 7000
    data_dir: Path = Path("/var/lib/yanos/core")
    projects_file: Path = Path("/etc/yanos/projects.json")
    projects_root: Path = Path("/opt/yanos/current/projects")
    ctl_socket: Path = Path("/run/yanos/ctl.sock")
    releases_file: Path = Path("/etc/yanos/releases.json")
    externals: tuple[External, ...] = ()
    launcher_host: str = ""  # default: os.<domain>
    background: bool = True  # bot + metrics loops (off in tests)
    bot_token: str = field(default="", repr=False)
    master_key: bytes = field(default=b"", repr=False)

    @property
    def launcher(self) -> str:
        return (self.launcher_host or f"os.{self.domain}").lower()

    @property
    def admin_url(self) -> str:
        return f"https://{self.admin_host}/"


def load(path: str | os.PathLike | None = None, env: dict[str, str] | None = None) -> Config:
    env = os.environ if env is None else env
    path = Path(path or env.get("YANOS_CONFIG", "/etc/yanos/core.toml"))
    raw = tomllib.loads(path.read_text(encoding="utf-8"))

    master_hex = env.get("YANOS_MASTER_KEY", "")
    if len(master_hex) < 64:
        raise SystemExit("YANOS_MASTER_KEY missing or too short (run deploy/pi/install.sh)")

    paths = raw.get("paths", {})
    return Config(
        domain=raw["domain"],
        admin_host=raw["admin_host"].lower(),
        owner_id=int(raw["owner_id"]),
        bot_username=raw.get("bot_username", "").lstrip("@"),
        listen_port=int(raw.get("listen_port", 7000)),
        launcher_host=raw.get("launcher_host", ""),
        data_dir=Path(paths.get("data_dir", "/var/lib/yanos/core")),
        projects_file=Path(paths.get("projects_file", "/etc/yanos/projects.json")),
        projects_root=Path(paths.get("projects_root", "/opt/yanos/current/projects")),
        ctl_socket=Path(paths.get("ctl_socket", "/run/yanos/ctl.sock")),
        releases_file=Path(paths.get("releases_file", "/etc/yanos/releases.json")),
        externals=tuple(External(**e) for e in raw.get("external", [])),
        bot_token=env.get("BOT_TOKEN", "").strip(),
        master_key=bytes.fromhex(master_hex),
    )
