"""Yan2Mp stage 1 (yan2mp.py): two players see each other, moves are checked, doors move you, chat, saves, monsters."""
import asyncio
import math
import time
import json

from yanos_core import yan2mp as Y
from yanos_core.gamehost import SmallDB

#  a 12×8 map: walls around, a wall block at (6..7, 3..4), a door at (2,2) -> (9,5)
W, H = 12, 8


def world():
    blocked = []
    for y in range(H):
        for x in range(W):
            blocked.append("1" if x in (0, W - 1) or y in (0, H - 1) or (x in (6, 7) and y in (3, 4)) else "0")
    return Y.World({"w": W, "h": H, "blocked": "".join(blocked), "doors": [{"x": 2, "y": 2, "tx": 9, "ty": 5, "to": "d"}],
                    "spawns": [{"x": 3, "y": 5, "w": 2, "h": 1}], "roam": [{"k": "rat", "x": 8, "y": 1, "w": 2, "h": 2, "n": 2}],
                    "statics": [{"k": "guard", "x": 10, "y": 6, "npc": True}]})


class Client:
    def __init__(self, game, uid, nick):
        self.inbox, self.got = asyncio.Queue(), []
        self.task = asyncio.get_running_loop().create_task(game.session(self.inbox.get, self._send, uid, nick))

    async def _send(self, text):
        self.got.append(json.loads(text))

    def put(self, msg):
        self.inbox.put_nowait(json.dumps(msg))

    def of(self, kind):
        return [m for m in self.got if m["t"] == kind]

    async def close(self):
        self.inbox.put_nowait(None)
        await asyncio.wait_for(self.task, 5)


def test_world_players_moves_doors_chat_saves(tmp_path):
    async def go():
        db = SmallDB(tmp_path / "y2.db")
        g = Y.Yan2Mp(world(), db, seed=1, crowd=1)
        assert sum(1 for e in g.entities.values() if e.kind == "rat") == 2 and any(e.npc for e in g.entities.values())
        a = Client(g, 1, "Ян")
        await asyncio.sleep(0.05)
        hello = a.of("hello")[0]["me"]
        assert hello["name"] == "Ян" and hello["ar"] == "clotharmor" and 3 * 16 <= hello["x"] < 5 * 16
        b = Client(g, 2, "Оля")
        await asyncio.sleep(0.05)
        await g.flush()
        assert any(e["k"] == "player" and e["name"] == "Оля" for m in a.of("u") for e in m.get("n", []))
        assert any(e["k"] == "guard" for m in b.of("u") for e in m.get("n", []))
        pa = next(p for p in g.players.values() if p.uid == 1)
        x0, y0 = pa.ent.x, pa.ent.y
        pa.last_move -= 0.1
        a.put({"t": "m", "x": x0 + 8, "y": y0, "d": "right", "a": "walk"})        # a normal step
        await asyncio.sleep(0.05)
        assert pa.ent.x == x0 + 8 and pa.ent.a == "walk"
        await g.flush()
        pb_view = [u for m in b.of("u") for u in m.get("u", [])]
        assert any(u[0] == pa.ent.id and u[1] == round(x0 + 8) for u in pb_view)   # b sees a move
        a.put({"t": "m", "x": x0 + 300, "y": y0, "d": "right", "a": "walk"})      # too far for the time: corrected
        await asyncio.sleep(0.05)
        assert a.of("pos")[-1]["x"] == round(x0 + 8) and pa.ent.x == x0 + 8
        pa.last_move -= 1
        a.put({"t": "m", "x": 6 * 16 + 8, "y": 3 * 16 + 8, "d": "right", "a": "walk"})   # into a wall: corrected
        await asyncio.sleep(0.05)
        assert pa.ent.x == x0 + 8
        pa.ent.x, pa.ent.y = 2 * 16 + 8, 3 * 16 + 8                             # next to the door
        pa.last_move -= 1
        a.put({"t": "m", "x": 2 * 16 + 8, "y": 2 * 16 + 8, "d": "up", "a": "walk"})
        await asyncio.sleep(0.05)
        door = a.of("pos")[-1]
        assert door.get("door") and (door["x"], door["y"]) == (9 * 16 + 8, 5 * 16 + 8) and pa.ent.d == "down"
        a.put({"t": "chat", "text": "привет\x07 всем"})
        await asyncio.sleep(0.05)
        assert b.of("chat")[-1]["text"] == "привет всем" and b.of("chat")[-1]["name"] == "Ян"
        a.put({"t": "chat", "text": "flood"})                                   # too soon after the last one
        await asyncio.sleep(0.05)
        assert len(b.of("chat")) == 1
        a2 = Client(g, 1, "Ян")                                                  # the same person again: the old window goes
        await asyncio.sleep(0.05)
        assert a.of("bye") and sum(1 for p in g.players.values() if p.uid == 1) == 1
        assert (a2.of("hello")[0]["me"]["x"], a2.of("hello")[0]["me"]["y"]) == (9 * 16 + 8, 5 * 16 + 8)   # saved where it left
        await b.close()
        await asyncio.sleep(0.02)
        assert any(m["k"] == "left" for m in a2.of("sys"))
        await a2.close()
        await a.close()
        assert not g.players
    asyncio.run(go())


def test_monsters_wander_inside_home_and_sleep_alone(tmp_path):
    g = Y.Yan2Mp(world(), SmallDB(tmp_path / "y2.db"), seed=3, crowd=1)
    rats = [e for e in g.entities.values() if e.kind == "rat"]
    before = [(r.x, r.y) for r in rats]
    for _ in range(100):
        g.step(0.1)
    assert [(r.x, r.y) for r in rats] == before                     # nobody online: they sleep
    p = Y.Entity("p0", "player", 2 * 16 + 8, 6 * 16 + 8)                 # far enough: they do not come for it
    g.players["p0"] = Y.Player(g, 9, p, None)
    for _ in range(300):
        g.step(0.1)
        for r in rats:
            assert 8 * 16 <= r.x < 10 * 16 and 16 <= r.y < 3 * 16 and not g.world.wall_at(r.x, r.y)
    assert [(r.x, r.y) for r in rats] != before


def test_fights(tmp_path):
    async def go():
        g = Y.Yan2Mp(world(), SmallDB(tmp_path / "y2.db"), seed=5, crowd=1)
        a = Client(g, 1, "Ян")
        await asyncio.sleep(0.05)
        p = next(iter(g.players.values()))
        rat = next(e for e in g.entities.values() if e.kind == "rat")
        others = [e for e in g.entities.values() if e.kind == "rat" and e is not rat]
        for o in others:
            o.x, o.y = 9 * 16 + 8, 1 * 16 + 8
        p.ent.x, p.ent.y = 4 * 16 + 8, 2 * 16 + 8
        rat.x, rat.y = p.ent.x + 14, p.ent.y                               # right next to the player, to the right
        rat.hp = rat.mx = 500                                               # a tough one: the combo must not kill it
        now = 1000.0
        assert g.strike(p, "swing", -1, 0, now) == []                       # swung the other way: nothing
        hits = g.strike(p, "swing", 1, 0, now + 0.1)
        assert hits == []                                                    # too soon after the last swing
        hits = g.strike(p, "swing", 1, 0, now + 0.3)
        assert hits and hits[0]["id"] == rat.id and rat.hp < rat.mx and rat.target == p.ent.id
        assert rat.x > p.ent.x + 14                                          # knocked back
        assert p.combo == 2
        g.strike(p, "swing", 1, 0, now + 0.6)
        assert p.combo == 3
        rat.hp, rat.x, rat.y = 1, p.ent.x + 14, p.ent.y                     # knocked away: back next to the player
        hits = g.strike(p, "power", 1, 0, now + 0.7)
        assert hits[0].get("kill") and rat.a == "dead"
        assert g.strike(p, "power", 1, 0, now + 0.8) == []                  # the skill is cooling down
        rat.back_at = 0
        p.ent.x, p.ent.y = 4 * 16 + 8, 2 * 16 + 8
        g.step(0.1, now + 1)
        assert rat.a != "dead" and rat.hp == rat.mx                          # it comes back
        # a monster sees the player, comes, winds up (everyone sees it), strikes
        rat.x, rat.y, rat.target, rat.cool = p.ent.x + 30, p.ent.y, None, 0
        g._notice(p)
        assert rat.target == p.ent.id
        t = now + 2
        for _ in range(40):
            t += 0.1
            g.step(0.1, t)
            if rat.a == "atk":
                break
        assert rat.a == "atk"
        hp = p.ent.hp
        g.step(0.1, rat.until + 0.01)
        assert p.ent.hp == hp - max(1, Y.MOBS["rat"][1] - Y.ARMOR_DEF["clotharmor"])
        # dashing through a strike: no damage
        rat.cool = 0
        g.step(0.1, rat.until + 0.2)
        assert rat.a == "atk"
        p.dash_until = rat.until + 1
        hp = p.ent.hp
        g.step(0.1, rat.until + 0.01)
        assert p.ent.hp == hp
        # death and coming back at a spawn point with full health
        p.dash_until = 0
        g._hurt(p, 999, rat, t)
        assert p.ent.a == "dead" and rat.target is None
        g.step(0.1, p.dead_until + 0.01)
        assert p.ent.a == "idle" and p.ent.hp == p.ent.mx
        await asyncio.sleep(0.05)
        assert any(m["t"] == "dead" for m in a.got) and any(m["t"] == "pos" and m.get("revive") for m in a.got)
        await g.flush()
        kinds = [ev["k"] for m in a.of("u") for ev in m.get("fx", [])]
        assert "swing" in kinds and "power" in kinds and "wind" in kinds and "hurt" in kinds
        await a.close()
    asyncio.run(go())


def big_world():
    """30×20 open field with a 'village' (the hub) in the left third."""
    w, h = 30, 20
    blocked = "".join("1" if x in (0, w - 1) or y in (0, h - 1) else "0" for y in range(h) for x in range(w))
    return Y.World({"w": w, "h": h, "blocked": blocked, "doors": [], "spawns": [{"x": 3, "y": 8, "w": 2, "h": 2}],
                    "roam": [{"k": "rat", "x": 2, "y": 2, "w": 5, "h": 5, "n": 3}, {"k": "rat", "x": 20, "y": 3, "w": 5, "h": 5, "n": 2}],
                    "statics": [], "music": [{"x": 0, "y": 0, "w": 10, "h": 20, "id": "village"}]})


def test_hub_and_rifts(tmp_path, monkeypatch):
    monkeypatch.setitem(Y.RIFTS, "forest", {"region": (12, 2, 16, 16), "mobs": ("rat",), "boss": "ogre", "lvl": 1})

    async def go():
        g = Y.Yan2Mp(big_world(), SmallDB(tmp_path / "y2.db"), seed=7, crowd=1)
        assert all(not g.world.in_safe(e.x, e.y) for e in g.entities.values() if e.kind == "rat")   # none in the hub
        assert g.world.in_safe(*g.portal)
        a, b, c = Client(g, 1, "Ян"), Client(g, 2, "Оля"), Client(g, 3, "Гость")
        await asyncio.sleep(0.05)
        pa, pb, pc = (next(p for p in g.players.values() if p.uid == u) for u in (1, 2, 3))
        assert a.of("hello")[0]["portal"] == [round(g.portal[0]), round(g.portal[1])]
        a.put({"t": "rift", "act": "open", "kind": "forest"})                  # not at the portal: nothing
        await asyncio.sleep(0.02)
        assert not g.rifts
        pa.ent.x, pa.ent.y = g.portal
        a.put({"t": "rift", "act": "open", "kind": "forest"})
        await asyncio.sleep(0.02)
        r = next(iter(g.rifts.values()))
        assert pa.ent.room == r.id and a.of("room")[-1]["room"] == r.id and r.host == "Ян"
        pb.ent.x, pb.ent.y = g.portal
        b.put({"t": "rift", "act": "list"})
        await asyncio.sleep(0.02)
        assert b.of("rifts")[-1]["open"][0]["id"] == r.id
        b.put({"t": "rift", "act": "join", "id": r.id})
        await asyncio.sleep(0.02)
        assert pb.ent.room == r.id and r.players == {pa.ent.id, pb.ent.id}
        t0 = r.started
        g.step(0.1, t0 + 3.1)                                                    # wave 1 comes
        assert r.state == "wave" and r.wave == 1 and len(r.mobs) == 5 + 3 + 2
        await g.flush()
        seen_c = {e["id"] for m in c.of("u") for e in m.get("n", [])}
        assert not seen_c & r.mobs                                              # the world does not see the rift
        assert any(e["id"] in r.mobs for m in a.of("u") for e in m.get("n", []))
        for wave in (1, 2, 3):
            for mid in list(r.mobs):
                g.entities[mid].hp, g.entities[mid].a = 0, "dead"
            g.step(0.1, t0 + 10 * wave)
            if wave < 3:
                assert r.state == "pause"
                g.step(0.1, t0 + 10 * wave + 3)
                assert r.wave == wave + 1 and r.state == "wave"
        assert r.state == "boss"
        boss = g.entities[r.boss]
        assert boss.elite and boss.mx == Y.MOBS["ogre"][0] * (3 + 1 + 2 * 2) and boss.full()["el"] == 1
        boss.hp, boss.a = 0, "dead"
        g.step(0.1, t0 + 50)
        assert r.state == "done"
        await asyncio.sleep(0.02)
        done = [m for m in a.got if m["t"] == "rift" and m["ev"] == "done"][-1]
        assert done["back"] == 12
        g.step(0.1, t0 + 63)
        assert pa.ent.room == Y.WORLD and pb.ent.room == Y.WORLD and math.hypot(pa.ent.x - g.portal[0], pa.ent.y - g.portal[1]) < 30
        g.step(0.1, t0 + 63.2)
        assert r.id not in g.rifts                                               # empty: gone with its monsters
        # leaving on one's own; saved position from a rift is the hub
        pa.ent.x, pa.ent.y = g.portal
        a.put({"t": "rift", "act": "open", "kind": "forest"})
        await asyncio.sleep(0.02)
        r2 = next(iter(g.rifts.values()))
        g._save(pa)
        row = g.db._q("SELECT x, y FROM y2_players WHERE uid=1")[0]
        assert (row["x"], row["y"]) == (round(g.portal[0], 1), round(g.portal[1] + 24, 1))
        a.put({"t": "rift", "act": "leave"})
        await asyncio.sleep(0.02)
        assert pa.ent.room == Y.WORLD
        g.step(0.1, time.monotonic())
        assert r2.id not in g.rifts
        for cl in (a, b, c):
            await cl.close()
    asyncio.run(go())


def test_growing_loot_bag_potions_daily(tmp_path):
    async def go():
        db = SmallDB(tmp_path / "y2.db")
        g = Y.Yan2Mp(big_world(), db, seed=11, crowd=1)
        a = Client(g, 1, "Ян")
        await asyncio.sleep(0.05)
        p = next(iter(g.players.values()))
        st = a.of("stats")[0]
        assert st["lv"] == 1 and len(st["bag"]) == 2 and p.equipped("weapon")["b"] == "sword1" and p.ent.weapon == "sword1"
        assert len(st["daily"]["tasks"]) == 3
        # a kill: experience, gold
        rat = next(e for e in g.entities.values() if e.kind == "rat" and not g.world.in_safe(e.x, e.y))
        p.ent.x, p.ent.y = rat.x - 12, rat.y
        rat.hp = 1
        gold = p.gold
        g.strike(p, "swing", 1, 0, 2000.0)
        assert rat.a == "dead" and p.xp == Y.MOB_XP["rat"] and p.gold > gold and p.kills == 1
        # level up: full health, more of it
        p.ent.hp = 10
        g._grant_xp(p, Y.need_xp(1) + Y.need_xp(2))
        assert p.level == 3 and p.ent.mx == Y.PLAYER_HP + 20 and p.ent.hp == p.ent.mx
        # loot only for its owner, picked up by walking over it
        g._drop(p, p.ent.x + 30, p.ent.y, 2000.0, tier=3, rich=True)
        await asyncio.sleep(0.02)
        lid, l = next(iter(p.loot.items()))
        assert a.of("loot")[-1]["add"][0]["id"] == lid
        n = len(p.bag)
        g._pickup(p, 2000.1)
        assert len(p.bag) == n                                               # too far
        p.ent.x = l["x"]
        g._pickup(p, 2000.2)
        assert len(p.bag) == n + 1 and not p.loot
        await asyncio.sleep(0.02)
        assert a.of("got")[-1]["item"]["id"] == p.bag[-1]["id"]
        # wearing a better weapon: more damage, others see it
        best = g._new_item("goldensword", "legendary")
        p.bag.append(best)
        before = p.dmg_base()
        a.put({"t": "equip", "id": best["id"]})
        await asyncio.sleep(0.02)
        assert p.ent.weapon == "goldensword" and p.dmg_base() > before * 3
        old = next(i for i in p.bag if i["b"] == "sword1")
        a.put({"t": "sell", "id": best["id"]})                               # worn: can not be sold
        a.put({"t": "sell", "id": old["id"]})
        await asyncio.sleep(0.02)
        assert p.item(best["id"]) and not p.item(old["id"]) and p.gold > 0
        # a potion
        p.ent.hp, p.potions, p.next_potion = 10, 1, 0
        a.put({"t": "drink"})
        await asyncio.sleep(0.02)
        assert p.potions == 0 and p.ent.hp > 10
        # a daily task done: its reward
        task = p.daily["tasks"][0]
        gold = p.gold
        g._daily(p, task["k"], task["need"])
        assert task["done"] and p.gold == gold + task["gold"]
        await asyncio.sleep(0.02)
        assert a.of("task")
        # everything comes back after a restart
        await a.close()
        g2 = Y.Yan2Mp(big_world(), db, seed=12, crowd=1)
        b = Client(g2, 1, "Ян")
        await asyncio.sleep(0.05)
        q = next(iter(g2.players.values()))
        assert (q.level, q.ent.weapon, len(q.bag), q.daily["day"]) == (p.level, "goldensword", len(p.bag), p.daily["day"])
        assert q.daily["tasks"][0]["done"]
        await b.close()
    asyncio.run(go())


def test_story(tmp_path):
    async def go():
        db = SmallDB(tmp_path / "y2.db")
        g = Y.Yan2Mp(big_world(), db, seed=13, crowd=1)
        for k, x in (("priest", 4), ("guard", 6)):
            e = Y.Entity(g._id("n"), k, x * 16 + 8, 12 * 16 + 8)
            e.npc = True
            g.entities[e.id] = e
        a = Client(g, 1, "Ян")
        await asyncio.sleep(0.05)
        p = next(iter(g.players.values()))
        priest = next(e for e in g.entities.values() if e.kind == "priest")
        guard = next(e for e in g.entities.values() if e.kind == "guard")
        assert a.of("stats")[-1]["story"] == {"step": 0, "have": 0, "talk": "priest"}
        a.put({"t": "talk", "id": guard.id})                                    # far away: nothing
        await asyncio.sleep(0.02)
        assert not a.of("talk")
        p.ent.x, p.ent.y = guard.x + 10, guard.y
        a.put({"t": "talk", "id": guard.id})                                    # not the one the story wants yet
        await asyncio.sleep(0.02)
        assert a.of("talk")[-1] == {"t": "talk", "id": guard.id, "k": "guard", "step": 0, "done": False}
        p.ent.x, p.ent.y = priest.x + 10, priest.y
        a.put({"t": "talk", "id": priest.id})
        await asyncio.sleep(0.02)
        assert a.of("talk")[-1]["done"] and p.story == {"step": 1, "have": 0}
        p.ent.x, p.ent.y = guard.x + 10, guard.y
        a.put({"t": "talk", "id": guard.id})
        await asyncio.sleep(0.02)
        assert p.story["step"] == 2
        gold = p.gold
        for _ in range(8):
            g._story(p, "kill", "goblin")
        g._story(p, "kill", "rat")                                              # not a goblin: not counted
        assert p.story == {"step": 3, "have": 0} and p.gold == gold + 60
        await asyncio.sleep(0.02)
        assert a.of("story")[-1]["done"] == 2
        p.story = {"step": 10, "have": 0}                                        # the king gives a legendary blade
        g._story(p, "talk", "king")
        assert any(i["b"] == "redsword" and i["r"] == "legendary" for i in p.bag)
        await a.close()
        g2 = Y.Yan2Mp(big_world(), db, seed=14, crowd=1)
        b = Client(g2, 1, "Ян")
        await asyncio.sleep(0.05)
        assert next(iter(g2.players.values())).story == {"step": 11, "have": 0}
        await b.close()
    asyncio.run(go())
