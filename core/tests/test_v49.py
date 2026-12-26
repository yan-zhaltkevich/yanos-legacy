"""«Кубики» (cubes.py): a Classic protocol session, two players see each other's blocks, the rules, the world file."""
import asyncio
import gzip
import struct

from yanos_core import cubes as C


def ident(name="x"):
    return struct.pack(">BB64s64sB", 0x00, 7, C.pstr(name), C.pstr(""), 0)


class Client:
    def __init__(self, server, uid, nick, owner=False):
        self.inbox, self.out = asyncio.Queue(), bytearray()
        self.task = asyncio.get_running_loop().create_task(server.session(self.inbox.get, self._send, uid, nick, owner))

    async def _send(self, data):
        self.out += data

    def put(self, data):
        self.inbox.put_nowait(data)

    def packets(self, kind):
        """All server packets of one kind so far (walks the stream by known sizes)."""
        sizes = {0x00: 131, 0x01: 1, 0x02: 1, 0x03: 1028, 0x04: 7, 0x06: 8, 0x07: 74, 0x08: 10, 0x0C: 2, 0x0D: 66, 0x0E: 65}
        i, found = 0, []
        while i < len(self.out):
            n = sizes[self.out[i]]
            if self.out[i] == kind:
                found.append(bytes(self.out[i:i + n]))
            i += n
        return found

    async def close(self):
        self.put(None)
        await asyncio.wait_for(self.task, 5)


def test_session_blocks_and_rules(tmp_path):
    async def go():
        server = C.Cubes(tmp_path)
        await server.start()
        a = Client(server, 1, "Ян", owner=False)
        a.put(ident())
        await asyncio.sleep(0.2)
        assert a.packets(0x00)[0][2:66].rstrip() == b"YanOS Cubes"
        level = b"".join(p[3:3 + struct.unpack(">h", p[1:3])[0]] for p in a.packets(0x03))
        raw = gzip.decompress(level)
        assert struct.unpack(">I", raw[:4])[0] == C.X * C.Y * C.Z and raw[4:] == bytes(server.world.blocks)
        assert struct.unpack(">Bhhh", a.packets(0x04)[0]) == (0x04, C.X, C.Y, C.Z)
        me = a.packets(0x07)[0]
        assert me[1] == 0xFF and me[2:66].rstrip() == b"Yan"           # -1: yourself, the name in Latin letters
        b = Client(server, 2, "Ян")                                     # the same nickname: another name
        b.put(ident())
        await asyncio.sleep(0.2)
        assert b.packets(0x07)[0][2:66].rstrip() == b"Yan2"
        assert any(p[2:66].rstrip() == b"Yan2" for p in a.packets(0x07))   # a sees b come in
        sx, sy, sz = server.world.spawn
        x, y, z = sx + 1, sy, sz
        a.put(struct.pack(">BhhhBB", 0x05, x, y, z, 1, C.PLANKS))       # place a block next to the spawn
        await asyncio.sleep(0.1)
        assert server.world.get(x, y, z) == C.PLANKS
        assert struct.pack(">BhhhB", 0x06, x, y, z, C.PLANKS) in b.packets(0x06)
        far = server.world.get(0, 1, 0)
        a.put(struct.pack(">BhhhBB", 0x05, x, y + 1, z, 1, C.BEDROCK))  # bedrock: not for players
        a.put(struct.pack(">BhhhBB", 0x05, 0, 1, 0, 1, C.STONE))         # far away: out of reach
        await asyncio.sleep(0.1)
        assert server.world.get(x, y + 1, z) != C.BEDROCK and server.world.get(0, 1, 0) == far
        assert struct.pack(">BhhhB", 0x06, x, y + 1, z, server.world.get(x, y + 1, z)) in a.packets(0x06)   # undone on a's screen
        a.put(struct.pack(">BB64s", 0x0D, 0xFF, C.pstr("/who")))
        await asyncio.sleep(0.1)
        assert any(b"Yan, Yan2" in p for p in a.packets(0x0D))
        a.put(struct.pack(">BB64s", 0x0D, 0xFF, C.pstr("привет")))       # not code page 437: still goes through
        await asyncio.sleep(0.1)
        assert any(p[2:].startswith(b"&fYan: &7") for p in b.packets(0x0D))
        await a.close()
        await asyncio.sleep(0.05)
        assert struct.pack(">Bb", 0x0C, 0) in b.packets(0x0C)
        await b.close()
        await server.save()
        again = C.World.load(tmp_path / "world.cw")
        assert again.get(x, y, z) == C.PLANKS and again.spawn == server.world.spawn
    asyncio.run(go())


def test_bad_client_and_names(tmp_path):
    async def go():
        server = C.Cubes(tmp_path)
        c = Client(server, 3, "Bob")
        c.put(b"\x00" + b"\x06" + b"\0" * 129)                          # an old protocol
        await asyncio.wait_for(c.task, 5)
        assert c.packets(0x0E) and not server.players
    asyncio.run(go())
    assert C.latin_name("Юлия Петрова", 1) == "Yuliya_Petrova"
    assert C.latin_name("🙂", 77) == "Player77"
    assert len(C.latin_name("a" * 40, 1)) == 16
