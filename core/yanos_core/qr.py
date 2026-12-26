"""A small QR code maker (byte mode, error correction M, versions 1–10) with no dependencies.

Used by the login page: the phone's camera reads the code and opens the bot, so a computer (or a browser inside an
app) never needs Telegram to log in. `svg(text)` gives a ready picture; `matrix(text)` the modules for tests.
"""
from __future__ import annotations

# version -> (ec codewords per block, [(blocks, data codewords per block), ...]) for level M
_BLOCKS = {
    1: (10, [(1, 16)]), 2: (16, [(1, 28)]), 3: (26, [(1, 44)]), 4: (18, [(2, 32)]), 5: (24, [(2, 43)]),
    6: (16, [(4, 27)]), 7: (18, [(4, 31)]), 8: (22, [(2, 38), (2, 39)]), 9: (22, [(3, 36), (2, 37)]),
    10: (26, [(4, 43), (1, 44)]),
}
_ALIGN = {1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42],
          9: [6, 26, 46], 10: [6, 28, 50]}
_REMAINDER = {1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0}

# GF(256) with the QR polynomial 0x11D
_EXP, _LOG = [0] * 512, [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _EXP[_i] = _EXP[_i - 255]


def _mul(a: int, b: int) -> int:
    return 0 if a == 0 or b == 0 else _EXP[_LOG[a] + _LOG[b]]


def _rs(data: list[int], n: int) -> list[int]:
    gen = [1]
    for i in range(n):                                  # (x - a^0)(x - a^1)...(x - a^(n-1))
        nxt = [0] * (len(gen) + 1)
        for j, g in enumerate(gen):
            nxt[j] ^= g
            nxt[j + 1] ^= _mul(g, _EXP[i])
        gen = nxt
    rem = [0] * n
    for d in data:
        f = d ^ rem[0]
        rem = rem[1:] + [0]
        for j in range(n):
            rem[j] ^= _mul(gen[j + 1], f)
    return rem


def _codewords(raw: bytes) -> tuple[int, list[int]]:
    ver = next((v for v in _BLOCKS if len(raw) <= sum(b * d for b, d in _BLOCKS[v][1]) - (2 if v < 10 else 3)), None)
    if ver is None:
        raise ValueError("text too long for a QR code here")
    ec, groups = _BLOCKS[ver]
    capacity = sum(b * d for b, d in groups)
    bits = [0, 1, 0, 0] + [int(c) for c in format(len(raw), "08b" if ver < 10 else "016b")]
    for byte in raw:
        bits += [int(c) for c in format(byte, "08b")]
    bits += [0] * min(4, capacity * 8 - len(bits))
    bits += [0] * (-len(bits) % 8)
    data = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = 0
    while len(data) < capacity:
        data.append((0xEC, 0x11)[pad % 2])
        pad += 1
    blocks, pos = [], 0
    for count, size in groups:
        for _ in range(count):
            blocks.append(data[pos:pos + size])
            pos += size
    ecs = [_rs(b, ec) for b in blocks]
    out = [b[i] for i in range(max(len(b) for b in blocks)) for b in blocks if i < len(b)]
    out += [e[i] for i in range(ec) for e in ecs]
    return ver, out


_MASKS = [
    lambda x, y: (x + y) % 2 == 0, lambda x, y: y % 2 == 0, lambda x, y: x % 3 == 0, lambda x, y: (x + y) % 3 == 0,
    lambda x, y: (x // 3 + y // 2) % 2 == 0, lambda x, y: x * y % 2 + x * y % 3 == 0,
    lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0, lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
]


def _build(ver: int, words: list[int], mask: int) -> list[list[bool]]:
    n = ver * 4 + 17
    m = [[False] * n for _ in range(n)]
    fn = [[False] * n for _ in range(n)]

    def put(x: int, y: int, dark: bool) -> None:          # x = column, y = row
        m[y][x], fn[y][x] = dark, True

    for i in range(n):                                    # timing patterns
        put(6, i, i % 2 == 0)
        put(i, 6, i % 2 == 0)
    for cx, cy in ((3, 3), (n - 4, 3), (3, n - 4)):       # finders with their white separators
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                x, y = cx + dx, cy + dy
                if 0 <= x < n and 0 <= y < n:
                    d = max(abs(dx), abs(dy))
                    put(x, y, d not in (2, 4))
    al = _ALIGN[ver]
    for i, ax in enumerate(al):
        for j, ay in enumerate(al):
            if (i == 0 and j == 0) or (i == 0 and j == len(al) - 1) or (i == len(al) - 1 and j == 0):
                continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    put(ax + dx, ay + dy, max(abs(dx), abs(dy)) != 1)
    _format(put, n, mask)                                 # reserves the format areas (real bits drawn again below)
    if ver >= 7:
        rem = ver
        for _ in range(12):
            rem = (rem << 1) ^ ((rem >> 11) * 0x1F25)
        vbits = ver << 12 | rem
        for i in range(18):
            bit = bool(vbits >> i & 1)
            a, b = n - 11 + i % 3, i // 3
            put(a, b, bit)
            put(b, a, bit)
    total = len(words) * 8 + _REMAINDER[ver]
    i = 0
    right = n - 1
    while right >= 1:
        if right == 6:
            right = 5
        for vert in range(n):
            for j in range(2):
                x = right - j
                y = n - 1 - vert if ((right + 1) & 2) == 0 else vert
                if not fn[y][x] and i < total:
                    m[y][x] = i < len(words) * 8 and bool(words[i >> 3] >> (7 - (i & 7)) & 1)
                    i += 1
        right -= 2
    f = _MASKS[mask]
    for y in range(n):
        for x in range(n):
            if not fn[y][x] and f(x, y):
                m[y][x] = not m[y][x]
    _format(put, n, mask)
    return m


def _format(put, n: int, mask: int) -> None:
    data = 0 << 3 | mask                                  # level M = 00
    rem = data
    for _ in range(10):
        rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    bits = (data << 10 | rem) ^ 0x5412
    b = lambda i: bool(bits >> i & 1)                     # noqa: E731
    for i in range(6):
        put(8, i, b(i))
    put(8, 7, b(6))
    put(8, 8, b(7))
    put(7, 8, b(8))
    for i in range(9, 15):
        put(14 - i, 8, b(i))
    for i in range(8):
        put(n - 1 - i, 8, b(i))
    for i in range(8, 15):
        put(8, n - 15 + i, b(i))
    put(8, n - 8, True)                                   # the dark module


def _penalty(m: list[list[bool]]) -> int:
    n, score = len(m), 0
    for grid in (m, [list(r) for r in zip(*m)]):
        for row in grid:
            run, prev = 0, None
            for v in row:
                if v == prev:
                    run += 1
                else:
                    if run >= 5:
                        score += run - 2
                    run, prev = 1, v
            if run >= 5:
                score += run - 2
            s = "".join("1" if v else "0" for v in row)
            score += 40 * (s.count("10111010000") + s.count("00001011101"))
    for y in range(n - 1):
        for x in range(n - 1):
            if m[y][x] == m[y][x + 1] == m[y + 1][x] == m[y + 1][x + 1]:
                score += 3
    dark = sum(map(sum, m))
    score += abs(dark * 20 - n * n * 10) // (n * n) * 10
    return score


def matrix(text: str, mask: int | None = None) -> list[list[bool]]:
    ver, words = _codewords(text.encode("utf-8"))
    if mask is not None:
        return _build(ver, words, mask)
    return min((_build(ver, words, k) for k in range(8)), key=_penalty)


def svg(text: str, scale: int = 6, border: int = 4) -> str:
    m = matrix(text)
    n = len(m) + border * 2
    path = "".join(f"M{x + border},{y + border}h1v1h-1z" for y, row in enumerate(m) for x, v in enumerate(row) if v)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" width="{n * scale}" height="{n * scale}" '
            f'shape-rendering="crispEdges"><rect width="{n}" height="{n}" fill="#fff"/><path d="{path}" fill="#000"/></svg>')
