"""The YanOS wordmark: monoline letters with round caps (the style of the first icon's "Y").

One source for the app icon (logo.svg), the platform icons (PNG: bot avatar, home-screen icons) and the launcher
splash. Run `python -m yanos_core.wordmark` to regenerate the files (PNG needs Pillow).
Letter box: cap height y=4..28, x 3..87 (centre x=45). The Y is narrow and the "a" tucked in, so "YanOS" reads
as one word (no optical gap after the Y).
"""
from __future__ import annotations

import math
import random
from pathlib import Path

# SVG path per stroke, in drawing order (the splash draws them one after another)
STROKES = [
    "M3 4 L9.5 13.5 L16 4", "M9.5 13.5 L9.5 28",                                     # Y
    "M29 22 A6 6 0 1 1 17 22 A6 6 0 1 1 29 22", "M29 16 L29 28",                     # a
    "M35 28 L35 16", "M35 21 A5 5 0 0 1 45 21 L45 28",                               # n
    "M68 16 A9 12 0 1 1 50 16 A9 12 0 1 1 68 16",                                    # O
    "M86 8 C84 5 81.5 4 79.5 4 C75.5 4 73 6.5 73 9.5 C73 13 76 14.5 80 16 "
    "C84 17.5 87 19 87 22.5 C87 26 84 28 80 28 C77 28 74 27 73 24",                  # S
]
CENTER_X, CENTER_Y, WIDTH = 45.0, 16.0, 84.0
DELAYS = [0, .12, .28, .40, .52, .62, .76, .98]
GRADIENT = ("#5ab0f5", "#3a78d8")


def _placement(scale_of_width: float) -> tuple[float, float, float]:
    """(scale, tx, ty) that centres the wordmark in a 64x64 box at the given share of the width."""
    s = 64 * scale_of_width / WIDTH
    return s, 32 - CENTER_X * s, 32 - CENTER_Y * s


def icon_svg() -> str:
    s, tx, ty = _placement(0.72)
    paths = "".join(f'<path d="{d}"/>' for d in STROKES)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" '
            f'x2="1" y2="1"><stop offset="0" stop-color="{GRADIENT[0]}"/><stop offset="1" stop-color="{GRADIENT[1]}"/>'
            f'</linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/>'
            f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.4f})" fill="none" stroke="#fff" stroke-width="4.4" '
            f'stroke-linecap="round" stroke-linejoin="round">{paths}</g></svg>\n')


def splash_paths() -> str:
    out = [f'<path pathLength="1" style="--d:{d}s" d="{p}"/>' for p, d in zip(STROKES, DELAYS)]
    out.append(f'<path class="rule" pathLength="1" style="--d:1.2s" d="M{CENTER_X - 16} 35 L{CENTER_X + 16} 35"/>')
    return "".join(out)


def stars_svg(n: int = 70, seed: int = 7) -> str:
    """Fixed, deterministic star field (the same sky every time) for the dark-theme splash."""
    rnd = random.Random(seed)
    dots = []
    for _ in range(n):
        x, y, r = rnd.uniform(0, 100), rnd.uniform(0, 100), rnd.choice((.12, .15, .18, .22, .3))
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" style="--t:{rnd.uniform(2.2, 5.5):.1f}s;'
                    f'--o:{rnd.uniform(0, 4):.1f}s"/>')
    return f'<svg class="stars" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">{"".join(dots)}</svg>'


# --- PNG rendering (Pillow has no SVG renderer, so the strokes are sampled) ---------------------
def _sample() -> list[list[tuple[float, float]]]:
    def line(a, b, n=40):
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]

    def ellipse(cx, cy, rx, ry, t0=0, t1=360, n=240):
        return [(cx + rx * math.cos(math.radians(t0 + (t1 - t0) * i / n)),
                 cy + ry * math.sin(math.radians(t0 + (t1 - t0) * i / n))) for i in range(n + 1)]

    def bez(p0, p1, p2, p3, n=60):
        return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d
                      for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i / n for i in range(n + 1))]

    s = bez((86, 8), (84, 5), (81.5, 4), (79.5, 4)) + bez((79.5, 4), (75.5, 4), (73, 6.5), (73, 9.5)) + \
        bez((73, 9.5), (73, 13), (76, 14.5), (80, 16)) + bez((80, 16), (84, 17.5), (87, 19), (87, 22.5)) + \
        bez((87, 22.5), (87, 26), (84, 28), (80, 28)) + bez((80, 28), (77, 28), (74, 27), (73, 24))
    return [line((3, 4), (9.5, 13.5)) + line((9.5, 13.5), (16, 4)), line((9.5, 13.5), (9.5, 28)),
            ellipse(23, 22, 6, 6), line((29, 16), (29, 28)),
            line((35, 28), (35, 16)), ellipse(40, 21, 5, 5, 180, 360) + line((45, 21), (45, 28)),
            ellipse(59, 16, 9, 12), s]


def icon_png(path: Path, size: int, share: float, rounded: bool) -> None:
    """share: wordmark width / icon width. Full-bleed (rounded=False) for avatars and OS icons — Telegram crops
    to a circle and iOS/Android/Windows apply their own masks, so the word must sit in the central safe zone."""
    from PIL import Image, ImageDraw
    S = size * 4
    k = S / 64
    c1 = tuple(int(GRADIENT[0][i:i + 2], 16) for i in (1, 3, 5))
    c2 = tuple(int(GRADIENT[1][i:i + 2], 16) for i in (1, 3, 5))
    v = Image.linear_gradient("L").resize((S, S))                    # top -> bottom
    grad = Image.blend(v, v.transpose(Image.Transpose.ROTATE_90), 0.5)  # top-left -> bottom-right
    bg = Image.composite(Image.new("RGB", (S, S), c2), Image.new("RGB", (S, S), c1), grad)
    d = ImageDraw.Draw(bg)
    sc, tx, ty = _placement(share)
    r = 4.4 * sc * k / 2
    for stroke in _sample():
        pts = [((tx + x * sc) * k, (ty + y * sc) * k) for x, y in stroke]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):        # dense round stamps: smooth round caps and joins
            steps = max(1, int(math.hypot(x1 - x0, y1 - y0) / (r / 4)))
            for i in range(steps + 1):
                x, y = x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps
                d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255))
    out = bg.convert("RGBA")
    if rounded:
        mask = Image.new("L", (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(15 * k), fill=255)
        out.putalpha(mask)
    out.resize((size, size), Image.LANCZOS).save(path, optimize=True)


if __name__ == "__main__":
    web = Path(__file__).parent / "web"
    (web / "logo.svg").write_text(icon_svg(), encoding="utf-8", newline="\n")
    try:
        icon_png(web / "logo-512.png", 512, 0.62, rounded=False)     # Telegram bot avatar (shown as a circle)
        icon_png(web / "icon-180.png", 180, 0.66, rounded=False)     # iOS home screen (iOS rounds it)
        icon_png(web / "icon-192.png", 192, 0.62, rounded=False)     # Android / Windows (system masks)
        print("logo.svg + PNG icons written")
    except ImportError:
        print("logo.svg written (install Pillow for the PNG icons)")
