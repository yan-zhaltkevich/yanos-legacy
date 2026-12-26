"""Pi metrics + per-unit CPU/RAM (projects and watched external services). Read-only: /proc, /sys, systemctl show."""
from __future__ import annotations

import asyncio
import logging
import os
import time
from collections import deque
from pathlib import Path
from typing import Awaitable, Callable

import httpx

from .config import Config
from .projects import Ctl, Registry, unit_status

log = logging.getLogger("yanos.metrics")

SAMPLE_EVERY = 5          # seconds
HISTORY_FINE = 720        # 1 h of 5 s samples
HISTORY_COARSE = 1440     # 24 h of 1 min averages
HEALTH_EVERY = 30         # seconds, for external services
HEALTH_FAILS_TO_ALERT = 3

THROTTLE_BITS = {0: "низкое напряжение", 1: "частота ограничена", 2: "троттлинг", 3: "перегрев (soft limit)"}


def _read(path: str) -> str:
    try:
        return Path(path).read_text()
    except OSError:
        return ""


def cpu_times() -> tuple[int, int]:
    """(busy, total) jiffies from /proc/stat."""
    line = _read("/proc/stat").split("\n", 1)[0].split()
    if not line or line[0] != "cpu":
        return 0, 0
    vals = [int(v) for v in line[1:]]
    idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
    total = sum(vals[:8])
    return total - idle, total


def meminfo() -> dict[str, int]:
    out = {}
    for line in _read("/proc/meminfo").splitlines():
        k, _, v = line.partition(":")
        if v.strip():
            out[k] = int(v.split()[0]) * 1024
    return out


def temperature() -> float | None:
    raw = _read("/sys/class/thermal/thermal_zone0/temp").strip()
    return round(int(raw) / 1000, 1) if raw.isdigit() else None


def parse_throttled(raw: str) -> dict | None:
    """Accepts '0x50005', '50005' (sysfs) or 'throttled=0x50005' (vcgencmd)."""
    raw = raw.strip().rpartition("=")[2]
    if not raw:
        return None
    try:
        val = int(raw, 16)
    except ValueError:
        return None
    return {"raw": hex(val),
            "now": [t for b, t in THROTTLE_BITS.items() if val & (1 << b)],
            "since_boot": [t for b, t in THROTTLE_BITS.items() if val & (1 << (b + 16))]}


def net_bytes() -> tuple[int, int]:
    rx = tx = 0
    for line in _read("/proc/net/dev").splitlines()[2:]:
        name, _, rest = line.partition(":")
        if name.strip() in ("lo", "") or not rest:
            continue
        f = rest.split()
        rx, tx = rx + int(f[0]), tx + int(f[8])
    return rx, tx


def disk(path: str = "/") -> dict:
    try:
        st = os.statvfs(path)
    except (OSError, AttributeError):
        return {"total": 0, "used": 0, "free": 0}
    total, free = st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize
    return {"total": total, "used": total - st.f_bfree * st.f_frsize, "free": free}


def cgroup_usage(cgroup: str) -> tuple[int | None, int]:
    """(cpu usage in µs, RSS bytes summed over all processes of the cgroup, recursively)."""
    if not cgroup:
        return None, 0
    base = Path("/sys/fs/cgroup") / cgroup.lstrip("/")
    usec = None
    for line in _read(str(base / "cpu.stat")).splitlines():
        if line.startswith("usage_usec "):
            usec = int(line.split()[1])
    rss = 0
    try:
        procs_files = [base / "cgroup.procs", *base.glob("**/cgroup.procs")]
    except OSError:
        procs_files = []
    for pf in procs_files:
        for pid in _read(str(pf)).split():
            for line in _read(f"/proc/{pid}/status").splitlines():
                if line.startswith("VmRSS:"):
                    rss += int(line.split()[1]) * 1024
                    break
    return usec, rss


class Metrics:
    def __init__(self, cfg: Config, registry: Registry,
                 notify: Callable[[str], Awaitable[None]] | None = None, ctl: Ctl | None = None, db=None):
        self.cfg, self.registry, self.notify, self.ctl, self.db = cfg, registry, notify, ctl, db
        self._acc: dict[str, list[tuple[int, float, int]]] = {}   # unit -> samples of the current minute
        self._acc_sys: list[tuple[float, float, float]] = []
        self._acc_minute = int(time.time() // 60) * 60
        self._throttled: dict | None = None
        self._throttle_alerted = False
        self.system: dict = {}
        self.units: dict[str, dict] = {}          # unit -> status + cpu/mem
        self.health: dict[str, dict] = {}         # external unit -> {ok, code, fails, checked}
        self.fine: deque = deque(maxlen=HISTORY_FINE)
        self.coarse: deque = deque(maxlen=HISTORY_COARSE)
        self._prev_cpu = cpu_times()
        self._prev_net = (net_bytes(), time.monotonic())
        self._prev_unit_cpu: dict[str, tuple[int, float]] = {}
        self._minute: list[tuple] = []
        self._last_health = 0.0

    def watched_units(self) -> list[tuple[str, str]]:
        units = [(p.unit, "project") for p in self.registry.all() if p.has_process]
        units += [(e.unit, "external") for e in self.cfg.externals]
        units.append(("yanos-core.service", "core"))
        units.append(("cloudflared-yanos.service", "core"))
        return units

    async def sample(self) -> None:
        busy, total = cpu_times()
        pb, pt = self._prev_cpu
        cpu = round(100 * (busy - pb) / (total - pt), 1) if total > pt else 0.0
        self._prev_cpu = (busy, total)

        (rx, tx), now = net_bytes(), time.monotonic()
        (prx, ptx), pnow = self._prev_net
        dt = max(now - pnow, 1e-6)
        self._prev_net = ((rx, tx), now)

        mem = meminfo()
        try:
            load = os.getloadavg()
        except (OSError, AttributeError):
            load = (0.0, 0.0, 0.0)
        self.system = {
            "ts": int(time.time()),
            "cpu": cpu,
            "cores": os.cpu_count() or 1,
            "load": [round(x, 2) for x in load],
            "temp": temperature(),
            "throttled": self._throttled,
            "mem_total": mem.get("MemTotal", 0),
            "mem_available": mem.get("MemAvailable", 0),
            "swap_total": mem.get("SwapTotal", 0),
            "swap_free": mem.get("SwapFree", 0),
            "disk": disk("/"),
            "net_rx_bps": int((rx - prx) / dt),
            "net_tx_bps": int((tx - ptx) / dt),
            "uptime": float((_read("/proc/uptime").split() or ["0"])[0]),
        }
        used_pct = 100 * (1 - self.system["mem_available"] / self.system["mem_total"]) if self.system["mem_total"] else 0
        point = (self.system["ts"], cpu, self.system["temp"] or 0, round(used_pct, 1))
        self.fine.append(point)
        self._minute.append(point)
        if len(self._minute) >= 60 // SAMPLE_EVERY:
            n = len(self._minute)
            self.coarse.append((self._minute[-1][0], *(round(sum(p[i] for p in self._minute) / n, 1) for i in (1, 2, 3))))
            self._minute.clear()

        self._acc_sys.append((cpu, self.system["temp"] or 0.0, round(used_pct, 1)))
        await self._sample_units()
        self._flush_journal()
        if time.monotonic() - self._last_health >= HEALTH_EVERY:
            self._last_health = time.monotonic()
            await self._check_external_health()
            await self._read_throttled()

    async def _sample_units(self) -> None:
        mono = time.monotonic()
        fresh = {}
        for unit, kind in self.watched_units():
            st = await unit_status(unit)
            usec, rss = cgroup_usage(st["cgroup"]) if st["active"] == "active" else (None, 0)
            cpu = None
            if usec is not None:
                prev = self._prev_unit_cpu.get(unit)
                if prev and mono > prev[1]:
                    cpu = round((usec - prev[0]) / ((mono - prev[1]) * 1e6) * 100, 1)
                self._prev_unit_cpu[unit] = (usec, mono)
            st.update(kind=kind, cpu=cpu, rss=rss)
            self._acc.setdefault(unit, []).append((1 if st["active"] == "active" else 0, cpu or 0.0, rss))
            old = self.units.get(unit)
            if old and kind == "project" and old["active"] != st["active"] and st["active"] == "failed":
                await self._notify(f"❌ Проект упал: <b>{unit}</b> ({st['result']})")
            fresh[unit] = st
        self.units = fresh

    def _flush_journal(self) -> None:
        """Once a minute: one averaged row per unit (+ the Pi itself) into the load journal (kept for good)."""
        minute = int(time.time() // 60) * 60
        if minute == self._acc_minute or not self.db:
            return
        rows = []
        for unit, samples in self._acc.items():
            if samples:
                n = len(samples)
                rows.append((unit, max(s[0] for s in samples), round(sum(s[1] for s in samples) / n, 2),
                             int(sum(s[2] for s in samples) / n)))
        sys_row = None
        if self._acc_sys:
            n = len(self._acc_sys)
            sys_row = tuple(round(sum(x[i] for x in self._acc_sys) / n, 1) for i in range(3))
        try:
            self.db.record_load(self._acc_minute, rows, sys_row)
        except Exception:
            log.exception("load journal write failed")
        self._acc, self._acc_sys, self._acc_minute = {}, [], minute

    async def _check_external_health(self) -> None:
        async with httpx.AsyncClient(timeout=3) as client:
            for e in self.cfg.externals:
                if not e.health:
                    continue
                h = self.health.setdefault(e.unit, {"ok": None, "code": None, "fails": 0, "down": False, "checked": 0})
                try:
                    code = (await client.get(e.health)).status_code
                except httpx.HTTPError:
                    code = None
                ok = code is not None and code < 500
                h.update(ok=ok, code=code, checked=int(time.time()))
                if ok:
                    h["fails"] = 0
                    if h["down"]:
                        h["down"] = False
                        await self._notify(f"✅ {e.title}: снова отвечает")
                else:
                    h["fails"] += 1
                    if h["fails"] == HEALTH_FAILS_TO_ALERT:
                        h["down"] = True
                        await self._notify(f"⚠️ {e.title}: не отвечает ({h['fails']} проверки подряд, только наблюдение)")

    async def _read_throttled(self) -> None:
        sysfs = _read("/sys/devices/platform/soc/soc:firmware/get_throttled")
        if sysfs:
            self._throttled = parse_throttled(sysfs)
        elif self.ctl:
            code, out = await self.ctl.call("throttled", timeout=10)
            self._throttled = parse_throttled(out) if code == 0 else None
        if self._throttled and self._throttled["now"] and not self._throttle_alerted:
            self._throttle_alerted = True
            await self._notify(f"🔥 Raspberry Pi: {', '.join(self._throttled['now'])}")
        elif self._throttled and not self._throttled["now"]:
            self._throttle_alerted = False

    async def _notify(self, text: str) -> None:
        if self.notify:
            try:
                await self.notify(text)
            except Exception as e:  # never let alerts break sampling
                log.warning("notify failed: %s", type(e).__name__)

    async def run(self) -> None:
        while True:
            try:
                await self.sample()
            except Exception:
                log.exception("sample failed")
            await asyncio.sleep(SAMPLE_EVERY)

    def history(self, span: str = "1h") -> list[tuple]:
        return list(self.fine if span == "1h" else self.coarse)
