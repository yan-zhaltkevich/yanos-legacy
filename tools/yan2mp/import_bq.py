"""Take the world and the pixel art of BrowserQuest into Yan2Mp: python tools/yan2mp/import_bq.py <BrowserQuest checkout>

BrowserQuest (Little Workshop, Mozilla, 2012): code MPL-2.0, content CC-BY-SA 3.0. Only the content is used here —
the map, the tile sheet, the sprites and the sound effects (scale 1, 16 px tiles; the game zooms them by whole numbers). Yan2Mp's code is
its own. Easter eggs that show other people's brands or characters are left out (EXCLUDE).

Writes projects/yan2mp/static/assets/: map.json (what the client draws and the server checks), sprites.json, tiles.png,
sprites/<name>.png, sounds/<name>.mp3 and CREDITS.txt (attribution and the licence, as CC-BY-SA asks).
"""
import json
import shutil
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "projects" / "yan2mp" / "static" / "assets"
BQ_COMMIT = "af32d247cac3495ca430d0effbb88dd5f3250b2c"
EXCLUDE = {"nyan", "octocat", "rick", "agent", "firefox"}     # other people's brands and characters
NPCS = {"guard", "king", "villager", "villagegirl", "priest", "sorcerer", "beachnpc", "desertnpc", "lavanpc", "forestnpc",
        "scientist", "coder"}
MOBS = {"rat", "crab", "bat", "goblin", "skeleton", "skeleton2", "snake", "ogre", "spectre", "eye", "deathknight", "boss",
        "wizard"}
SOUNDS = ("hit1", "hit2", "hurt", "kill1", "kill2", "death", "revive", "teleport", "chat", "loot", "heal", "achievement", "npc", "npctalk", "npc-end")
CREDITS = f"""Yan2Mp — world map, tiles and sprites from BrowserQuest
BrowserQuest by Little Workshop (Franck Lecollinet, Guillaume Lecollinet) for Mozilla, 2012
https://github.com/mozilla/BrowserQuest (commit {BQ_COMMIT})
Content (map, tiles, sprites, sound effects) licensed under Creative Commons Attribution-ShareAlike 3.0: https://creativecommons.org/licenses/by-sa/3.0/
Changes: converted to the Yan2Mp formats (map.json, sprites.json); brand easter eggs removed.
These files stay under CC-BY-SA 3.0. Yan2Mp's code is separate (part of YanOS).
"""


def png_size(p: Path) -> tuple[int, int]:
    return struct.unpack(">II", p.read_bytes()[16:24])


def main(bq: Path) -> None:
    client, server = bq / "client", bq / "server"
    cm = json.loads((client / "maps" / "world_client.json").read_text())
    sm = json.loads((server / "maps" / "world_server.json").read_text())
    w, h = cm["width"], cm["height"]
    blocked = bytearray(w * h)
    for i in cm["collisions"]:
        blocked[i] = 1
    statics = []
    for idx, kind in sorted(sm["staticEntities"].items(), key=lambda kv: int(kv[0])):
        if kind in EXCLUDE or (kind not in NPCS and kind not in MOBS):
            continue                                         # items and chests come later (loot)
        i = int(idx)
        statics.append({"k": kind, "x": i % w, "y": i // w, "npc": kind in NPCS})
    world = {
        "w": w, "h": h, "tile": cm["tilesize"],
        "data": cm["data"],                                 # per cell: a tile id (1-based, 0 = nothing) or a list of them
        "blocked": "".join("1" if b else "0" for b in blocked),
        "high": cm["high"], "animated": cm["animated"],
        "doors": [{"x": d["x"], "y": d["y"], "tx": d["tx"], "ty": d["ty"], "to": d.get("to", "d")} for d in cm["doors"]],
        "spawns": [{"x": c["x"], "y": c["y"], "w": c["w"], "h": c["h"]} for c in sm["checkpoints"] if c.get("s")],
        "checkpoints": [{"x": c["x"], "y": c["y"], "w": c["w"], "h": c["h"]} for c in sm["checkpoints"]],
        "roam": [{"k": a["type"], "x": a["x"], "y": a["y"], "w": a["width"], "h": a["height"], "n": a["nb"]}
                 for a in sm["roamingAreas"] if a["type"] not in EXCLUDE],
        "statics": statics,
        "music": cm.get("musicAreas", []),
    }
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "sprites").mkdir(parents=True)
    (OUT / "map.json").write_text(json.dumps(world, separators=(",", ":")))
    shutil.copy(client / "img" / "1" / "tilesheet.png", OUT / "tiles.png")
    tw, th = png_size(OUT / "tiles.png")
    sprites = {"_tiles": {"cols": tw // cm["tilesize"], "rows": th // cm["tilesize"]}}
    wanted = NPCS | MOBS | {"clotharmor", "leatherarmor", "mailarmor", "platearmor", "redarmor", "goldenarmor",
                            "sword1", "sword2", "axe", "morningstar", "bluesword", "redsword", "goldensword",
                            "shadow16", "death", "sparks", "impact", "talk", "target"}
    wanted |= {f"item-{n}" for n in ("sword1", "sword2", "axe", "morningstar", "bluesword", "redsword", "goldensword",
                                     "clotharmor", "leatherarmor", "mailarmor", "platearmor", "redarmor", "goldenarmor",
                                     "flask", "burger", "cake")}             # loot on the ground
    for name in sorted(wanted - EXCLUDE):
        js, png = client / "sprites" / f"{name}.json", client / "img" / "1" / f"{name}.png"
        if not js.exists() or not png.exists():
            continue
        d = json.loads(js.read_text())
        iw, ih = png_size(png)
        sprites[name] = {"w": d["width"], "h": d["height"], "ox": d.get("offset_x", -16), "oy": d.get("offset_y", -16),
                         "img": [iw, ih], "anim": {k: [v["length"], v["row"]] for k, v in d.get("animations", {}).items()}}
        shutil.copy(png, OUT / "sprites" / f"{name}.png")
    (OUT / "sprites.json").write_text(json.dumps(sprites, separators=(",", ":")))
    (OUT / "sounds").mkdir()
    for name in SOUNDS:                                       # mp3: every browser plays it
        shutil.copy(client / "audio" / "sounds" / f"{name}.mp3", OUT / "sounds" / f"{name}.mp3")
    (OUT / "CREDITS.txt").write_text(CREDITS, encoding="utf-8")
    print(f"map {w}x{h}, {len(statics)} placed, {len(world['roam'])} roaming areas, {len(sprites) - 1} sprites -> {OUT}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
