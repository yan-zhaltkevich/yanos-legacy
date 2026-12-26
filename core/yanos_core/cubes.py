"""«Кубики»: a ClassiCube (Minecraft Classic protocol 7) server for YanOS friends, run as its own project (projects/cubes).

The browser plays with the ClassiCube web client (BSD-3, projects/cubes/static); it reaches this server over a WebSocket
that the YanOS core passes through only after the YanOS login, with the player signed into the header. So there is no
classicube.net account, no "mppass": the name in the game is the YanOS nickname (in Latin letters — the classic protocol
knows only code page 437).

One shared world, 256×64×256, made once from a seed and kept as a gzip file in the project's data folder; it is written
back at most every SAVE_EVERY seconds and only when something changed (the Pi's SD card). No physics: water and lava
stay where they are put.
"""
from __future__ import annotations

import asyncio
import gzip
import json
import logging
import math
import os
import random
import re
import struct
import time
from pathlib import Path

log = logging.getLogger("yanos.cubes")

X, Y, Z = 256, 64, 256
WATER = 31
SAVE_EVERY = 120
MAX_PLAYERS = 32
REACH = 10                      # blocks from the player's head a block may be changed
RATE = 40                       # block changes a second, at most
# block ids of Minecraft Classic 0.30 (ClassiCube draws them from terrain.png)
AIR, STONE, GRASS, DIRT, COBBLE, PLANKS, SAPLING, BEDROCK, WATER_F, WATER_S, LAVA_F, LAVA_S, SAND, GRAVEL = range(14)
LOG, LEAVES, DANDELION, ROSE, BROWN_MUSH = 17, 18, 37, 38, 39
LAST_BLOCK = 49
NOT_PLACEABLE = {BEDROCK, WATER_F, LAVA_F}
# client -> server packet sizes (id included)
SIZES = {0x00: 131, 0x05: 9, 0x08: 10, 0x0D: 66}

_TRANSLIT = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюяієїґ",
                     ["a", "b", "v", "g", "d", "e", "e", "zh", "z", "i", "y", "k", "l", "m", "n", "o", "p", "r", "s", "t", "u",
                      "f", "h", "ts", "ch", "sh", "sch", "", "y", "", "e", "yu", "ya", "i", "e", "yi", "g"]))


def latin_name(nick: str, uid: int) -> str:
    out = []
    for ch in (nick or "").strip():
        lo = ch.lower()
        t = _TRANSLIT.get(lo, ch if re.fullmatch(r"[A-Za-z0-9_]", ch) else ("_" if ch in " -." else ""))
        out.append(t.capitalize() if ch != lo and t else t)
    name = re.sub(r"_+", "_", "".join(out)).strip("_")[:16]
    return name if len(name) >= 2 else f"Player{uid % 10000}"


def pstr(s: str) -> bytes:
    """A classic string: 64 bytes, code page 437, padded with spaces."""
    return s.encode("cp437", "replace")[:64].ljust(64, b" ")


def ustr(b: bytes) -> str:
    return b.decode("cp437", "replace").rstrip(" ")


# --- the world -------------------------------------------------------------------------------------------
def _noise(rnd: random.Random, scale: int) -> list[list[float]]:
    """Value noise on a grid, smoothly read anywhere: a list of rows X×Z."""
    gx, gz = X // scale + 2, Z // scale + 2
    g = [[rnd.random() for _ in range(gz)] for _ in range(gx)]
    out = []
    for x in range(X):
        fx, ix = (x / scale) % 1, x // scale
        sx = fx * fx * (3 - 2 * fx)
        row = []
        for z in range(Z):
            fz, iz = (z / scale) % 1, z // scale
            sz = fz * fz * (3 - 2 * fz)
            a = g[ix][iz] + (g[ix + 1][iz] - g[ix][iz]) * sx
            b = g[ix][iz + 1] + (g[ix + 1][iz + 1] - g[ix][iz + 1]) * sx
            row.append(a + (b - a) * sz)
        out.append(row)
    return out


class World:
    def __init__(self, blocks: bytearray, spawn: tuple[int, int, int], seed: int):
        self.blocks, self.spawn, self.seed = blocks, spawn, seed
        self.dirty = False
        self.version = 0                          # every change: the level sent to newcomers is made again

    @staticmethod
    def index(x: int, y: int, z: int) -> int:
        return (y * Z + z) * X + x

    def get(self, x: int, y: int, z: int) -> int:
        return self.blocks[self.index(x, y, z)]

    def set(self, x: int, y: int, z: int, b: int) -> None:
        self.blocks[self.index(x, y, z)] = b
        self.dirty = True
        self.version += 1

    @staticmethod
    def inside(x: int, y: int, z: int) -> bool:
        return 0 <= x < X and 0 <= y < Y and 0 <= z < Z

    @classmethod
    def generate(cls, seed: int) -> "World":
        """Hills, lakes, beaches, trees and flowers. Each layer is made at C speed (bytes.translate on the heights)."""
        rnd = random.Random(seed)
        n1, n2, n3, n4 = _noise(rnd, 64), _noise(rnd, 32), _noise(rnd, 16), _noise(rnd, 96)
        heights = bytearray(X * Z)                       # same order as one layer: z * X + x
        for z in range(Z):
            for x in range(X):
                mount = max(0.0, n4[x][z] - 0.55) * 60    # a few high hills
                h = 26 + n1[x][z] * 14 + n2[x][z] * 6 + n3[x][z] * 3 + mount
                heights[z * X + x] = max(4, min(Y - 10, int(h)))
        blocks = bytearray()
        for y in range(Y):
            table = bytearray(256)
            for h in range(256):
                beach = h <= WATER + 1
                if y == 0:
                    b = BEDROCK
                elif y < h - 3:
                    b = STONE
                elif y < h:
                    b = SAND if beach else DIRT
                elif y == h:
                    b = (SAND if h >= WATER - 2 else GRAVEL) if beach else GRASS
                elif y <= WATER:
                    b = WATER_S
                else:
                    b = AIR
                table[h] = b
            blocks += heights.translate(table)
        w = cls(blocks, (X // 2, 0, Z // 2), seed)
        for _ in range(420):                            # trees on grass, away from the edges
            x, z = rnd.randrange(3, X - 3), rnd.randrange(3, Z - 3)
            h = heights[z * X + x]
            if w.get(x, h, z) == GRASS and h + 7 < Y:
                w._tree(x, h + 1, z, rnd)
        for _ in range(900):
            x, z = rnd.randrange(X), rnd.randrange(Z)
            h = heights[z * X + x]
            if w.get(x, h, z) == GRASS and w.get(x, h + 1, z) == AIR:
                w.set(x, h + 1, z, rnd.choice((DANDELION, ROSE, DANDELION, BROWN_MUSH if rnd.random() < 0.1 else ROSE)))
        sx, sz = X // 2, Z // 2                          # spawn: the nearest dry land to the middle
        for r in range(0, 120):
            found = None
            for dx in range(-r, r + 1):
                for dz in (-r, r):
                    x, z = sx + dx, sz + dz
                    if 0 <= x < X and 0 <= z < Z and heights[z * X + x] > WATER + 1:
                        found = (x, z)
                        break
                if found:
                    break
            if found:
                sx, sz = found
                break
        w.spawn = (sx, w.top(sx, sz) + 1, sz)
        w.dirty = True
        return w

    def _tree(self, x: int, y: int, z: int, rnd: random.Random) -> None:
        tall = rnd.randint(4, 6)
        for dy in range(tall - 2, tall + 2):
            r = 2 if dy < tall else 1
            for dx in range(-r, r + 1):
                for dz in range(-r, r + 1):
                    if abs(dx) == r and abs(dz) == r and (dy >= tall or rnd.random() < 0.5):
                        continue
                    if self.inside(x + dx, y + dy, z + dz) and self.get(x + dx, y + dy, z + dz) == AIR:
                        self.set(x + dx, y + dy, z + dz, LEAVES)
        for dy in range(tall):
            self.set(x, y + dy, z, LOG)
        self.set(x, y - 1, z, DIRT)

    def top(self, x: int, z: int) -> int:
        for y in range(Y - 1, -1, -1):
            if self.get(x, y, z) not in (AIR, LEAVES, DANDELION, ROSE, BROWN_MUSH):
                return y
        return 0

    # --- the file -------------------------------------------------------------------------------------
    def save(self, path: Path) -> None:
        head = json.dumps({"x": X, "y": Y, "z": Z, "spawn": self.spawn, "seed": self.seed}).encode()
        data = struct.pack(">I", len(head)) + head + gzip.compress(bytes(self.blocks), 5)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)

    @classmethod
    def load(cls, path: Path) -> "World":
        data = path.read_bytes()
        n = struct.unpack(">I", data[:4])[0]
        head = json.loads(data[4:4 + n])
        blocks = bytearray(gzip.decompress(data[4 + n:]))
        if (head["x"], head["y"], head["z"]) != (X, Y, Z) or len(blocks) != X * Y * Z:
            raise ValueError("world size")
        return cls(blocks, tuple(head["spawn"]), head.get("seed", 0))

    def level_data(self) -> bytes:
        return gzip.compress(struct.pack(">I", len(self.blocks)) + bytes(self.blocks), 4)


# --- players -----------------------------------------------------------------------------------------------
class Player:
    def __init__(self, server: "Cubes", uid: int, name: str, op: bool, send):
        self.server, self.uid, self.name, self.op, self._send = server, uid, name, op, send
        self.pid = -1
        self.pos = (0, 0, 0, 0, 0)              # x, y, z (1/32 block), yaw, pitch
        self.budget, self.budget_at = float(RATE), time.monotonic()
        self.closed = False

    async def send(self, data: bytes) -> None:
        if self.closed:
            return
        try:
            await self._send(data)
        except Exception:  # noqa: BLE001 — the socket is gone: the reader loop ends it
            self.closed = True

    def spend(self) -> bool:
        now = time.monotonic()
        self.budget = min(RATE, self.budget + (now - self.budget_at) * RATE)
        self.budget_at = now
        if self.budget < 1:
            return False
        self.budget -= 1
        return True


def p_spawn(pid: int, name: str, pos) -> bytes:
    x, y, z, yaw, pitch = pos
    return struct.pack(">Bb64shhhBB", 0x07, pid, pstr(name), x, y, z, yaw, pitch)


def p_move(pid: int, pos) -> bytes:
    x, y, z, yaw, pitch = pos
    return struct.pack(">BbhhhBB", 0x08, pid, x, y, z, yaw, pitch)


def p_block(x: int, y: int, z: int, b: int) -> bytes:
    return struct.pack(">BhhhB", 0x06, x, y, z, b)


def p_message(text: str, pid: int = -1) -> bytes:
    return struct.pack(">Bb64s", 0x0D, pid, pstr(text))


def p_kick(reason: str) -> bytes:
    return b"\x0e" + pstr(reason)


class Cubes:
    def __init__(self, data_dir: Path, motd: str = "YanOS"):
        self.path = Path(data_dir) / "world.cw"
        self.motd = motd
        self.world: World | None = None
        self.players: dict[int, Player] = {}      # pid -> player
        self._level: tuple[int, bytes] | None = None   # (world version, the level as sent)
        self._lock = asyncio.Lock()

    async def start(self) -> None:
        if self.world:
            return
        if self.path.exists():
            try:
                self.world = await asyncio.to_thread(World.load, self.path)
                return
            except (OSError, ValueError) as e:
                log.warning("world unreadable (%s): a new one", type(e).__name__)
                os.replace(self.path, self.path.with_suffix(f".bad-{int(time.time())}"))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.world = await asyncio.to_thread(World.generate, int.from_bytes(os.urandom(4), "big"))
        await self.save()

    async def save(self) -> None:
        if self.world and self.world.dirty:
            self.world.dirty = False
            await asyncio.to_thread(self.world.save, self.path)

    async def run_saver(self) -> None:
        while True:
            await asyncio.sleep(SAVE_EVERY)
            try:
                await self.save()
            except OSError as e:
                log.warning("world save failed: %s", e)

    def online(self) -> list[str]:
        return sorted(p.name for p in self.players.values())

    async def broadcast(self, data: bytes, skip: Player | None = None) -> None:
        await asyncio.gather(*(p.send(data) for p in list(self.players.values()) if p is not skip))

    # --- one connection ----------------------------------------------------------------------------------
    async def session(self, recv, send, uid: int, nick: str, owner: bool) -> None:
        """recv() -> bytes | None (None: gone); send(bytes). The YanOS user is already checked by the caller."""
        await self.start()
        buf = bytearray()

        async def packet() -> bytes | None:
            while True:
                if buf:
                    size = SIZES.get(buf[0])
                    if size is None:
                        return None                       # unknown packet: a broken or foreign client
                    if len(buf) >= size:
                        pkt = bytes(buf[:size])
                        del buf[:size]
                        return pkt
                data = await recv()
                if data is None:
                    return None
                buf.extend(data)

        try:
            first = await asyncio.wait_for(packet(), 15)
        except asyncio.TimeoutError:
            return
        if not first or first[0] != 0x00 or first[1] != 7:
            await send(p_kick("Unsupported client"))
            return
        for p in list(self.players.values()):            # the same person again: the old window goes
            if p.uid == uid:
                await p.send(p_kick("Opened in another window"))
                p.closed = True
                await self._leave(p)
        free = next((i for i in range(MAX_PLAYERS) if i not in self.players), None)
        if free is None:
            await send(p_kick("The world is full"))
            return
        name = base = latin_name(nick, uid)
        taken = {p.name.lower() for p in self.players.values()}
        n = 2
        while name.lower() in taken:
            name, n = f"{base[:14]}{n}", n + 1
        me = Player(self, uid, name, owner, send)
        await me.send(struct.pack(">BB64s64sB", 0x00, 7, pstr("YanOS Cubes"), pstr(self.motd), 0x64 if owner else 0x00))
        await self._send_level(me)
        w = self.world
        sx, sy, sz = w.spawn
        me.pos = (sx * 32 + 16, sy * 32 + 51, sz * 32 + 16, 0, 0)
        me.pid = free
        self.players[free] = me
        await me.send(p_spawn(-1, name, me.pos))
        for p in list(self.players.values()):
            if p is not me:
                await me.send(p_spawn(p.pid, p.name, p.pos))
        await self.broadcast(p_spawn(me.pid, name, me.pos), skip=me)
        await self.broadcast(p_message(f"&e{name} joined the world"))
        await me.send(p_message("&7Commands: /spawn  /who  /tp <name>"))
        log.info("cubes: %s in (%d online)", name, len(self.players))
        pinger = asyncio.get_running_loop().create_task(self._ping(me))
        try:
            while not me.closed:
                pkt = await packet()
                if pkt is None:
                    break
                await self._handle(me, pkt)
        finally:
            pinger.cancel()
            await self._leave(me)

    async def _ping(self, me: Player) -> None:
        while not me.closed:
            await asyncio.sleep(5)
            await me.send(b"\x01")

    async def _leave(self, me: Player) -> None:
        if self.players.get(me.pid) is me:
            del self.players[me.pid]
            await self.broadcast(struct.pack(">Bb", 0x0C, me.pid))
            await self.broadcast(p_message(f"&e{me.name} left"))

    async def _send_level(self, me: Player) -> None:
        async with self._lock:
            v = self.world.version
            if self._level is None or self._level[0] != v:
                self._level = (v, await asyncio.to_thread(self.world.level_data))
            level = self._level[1]
        await me.send(b"\x02")
        out, total = bytearray(), len(level)
        for i in range(0, total, 1024):
            part = level[i:i + 1024]
            out += struct.pack(">Bh", 0x03, len(part)) + part.ljust(1024, b"\0") + bytes([min(100, (i + 1024) * 100 // total)])
            if len(out) >= 64 * 1027:
                await me.send(bytes(out))
                out.clear()
        if out:
            await me.send(bytes(out))
        await me.send(struct.pack(">Bhhh", 0x04, X, Y, Z))

    async def _handle(self, me: Player, pkt: bytes) -> None:
        kind, w = pkt[0], self.world
        if kind == 0x08:
            _, _, x, y, z, yaw, pitch = struct.unpack(">BBhhhBB", pkt)
            me.pos = (x, y, z, yaw, pitch)
            await self.broadcast(p_move(me.pid, me.pos), skip=me)
        elif kind == 0x05:
            _, x, y, z, mode, b = struct.unpack(">BhhhBB", pkt)
            if not w.inside(x, y, z):
                return
            cur = w.get(x, y, z)
            new = AIR if mode == 0 else b
            hx, hy, hz = me.pos[0] / 32, me.pos[1] / 32, me.pos[2] / 32
            ok = (me.spend() and new <= LAST_BLOCK and math.dist((hx, hy, hz), (x + .5, y + .5, z + .5)) <= REACH
                  and (me.op or (cur != BEDROCK and new not in NOT_PLACEABLE)))
            if not ok:
                await me.send(p_block(x, y, z, cur))       # undo it on that screen
                return
            if new == cur:
                return
            w.set(x, y, z, new)
            if new == AIR and y + 1 < Y and w.get(x, y + 1, z) in (DANDELION, ROSE, BROWN_MUSH, SAPLING):
                w.set(x, y + 1, z, AIR)                   # a flower does not float
                await self.broadcast(p_block(x, y + 1, z, AIR))
            await self.broadcast(p_block(x, y, z, new), skip=me)
            if mode == 1 and b != new:
                await me.send(p_block(x, y, z, new))
        elif kind == 0x0D:
            text = ustr(pkt[2:]).strip()
            if not text:
                return
            if text.startswith("/"):
                await self._command(me, text[1:].split())
            else:
                await self.broadcast(p_message(f"&f{me.name}: &7{text}"[:64]))
                if len(f"{me.name}: {text}") > 60:
                    rest = text[64 - len(me.name) - 6:]
                    for i in range(0, len(rest), 58):
                        await self.broadcast(p_message("&7> " + rest[i:i + 58]))

    async def _command(self, me: Player, args: list[str]) -> None:
        cmd = (args[0] if args else "").lower()
        if cmd == "spawn":
            sx, sy, sz = self.world.spawn
            me.pos = (sx * 32 + 16, sy * 32 + 51, sz * 32 + 16, me.pos[3], me.pos[4])
            await me.send(p_move(-1, me.pos))
            await self.broadcast(p_move(me.pid, me.pos), skip=me)
        elif cmd == "who":
            await me.send(p_message("&eOnline: &f" + ", ".join(self.online())))
        elif cmd == "tp" and len(args) > 1:
            t = next((p for p in self.players.values() if p.name.lower() == args[1].lower()), None)
            if not t:
                await me.send(p_message("&cNo such player"))
                return
            me.pos = t.pos
            await me.send(p_move(-1, me.pos))
            await self.broadcast(p_move(me.pid, me.pos), skip=me)
        elif cmd == "setspawn" and me.op:
            x, y, z = me.pos[0] // 32, me.pos[1] // 32, me.pos[2] // 32
            self.world.spawn = (x, max(1, y - 1), z)
            self.world.dirty = True
            await me.send(p_message("&aSpawn set here"))
        else:
            await me.send(p_message("&7Commands: /spawn  /who  /tp <name>"))
