"""Blockpost survival: the content — weapons, rarities, modifications, enemies, bosses, classes, perks, buildings,
events and cosmetic skins. Numbers live here so the rules (blockpost_pve.py) and the page read one table.

Weapons have a slot (1 / 5 two main weapons, 2 a pistol, 3 melee, 4 grenades), a fire type (ray, pellets, proj — a
flying shot that explodes, cone — a flame, chain — lightning jumping between enemies, melee), ammunition (res -1 means
an endless reserve: the starting pistol never runs dry) and a price for the weapon and for a pack of ammunition.
"""
from __future__ import annotations

# ---- weapons ---------------------------------------------------------------------------------------------------
W = {
    # pistols (slot 2)
    "p9":       dict(cat="pistol", slot=2, price=0, ammo=0, dmg=24, rate=0.14, mag=15, res=-1, reload=1.2, range=60, spread=0.011, kick=0.016, type="ray", lvl=0),
    "revolver": dict(cat="pistol", slot=2, price=450, ammo=40, dmg=62, rate=0.34, mag=6, res=60, reload=1.9, range=70, spread=0.008, kick=0.045, type="ray", lvl=0),
    "deagle":   dict(cat="pistol", slot=2, price=750, ammo=50, dmg=80, rate=0.38, mag=7, res=56, reload=1.9, range=70, spread=0.012, kick=0.05, type="ray", lvl=4),
    # submachine guns
    "uzi":      dict(cat="smg", slot=1, price=650, ammo=60, dmg=16, rate=0.06, mag=32, res=320, reload=1.7, range=40, spread=0.03, kick=0.007, type="ray", auto=1, lvl=0),
    "vector":   dict(cat="smg", slot=1, price=1250, ammo=70, dmg=20, rate=0.052, mag=30, res=300, reload=1.6, range=45, spread=0.024, kick=0.006, type="ray", auto=1, lvl=6),
    # rifles
    "ak":       dict(cat="rifle", slot=1, price=1400, ammo=90, dmg=31, rate=0.1, mag=30, res=300, reload=2.3, range=80, spread=0.011, kick=0.012, type="ray", auto=1, lvl=0),
    "scar":     dict(cat="rifle", slot=1, price=2100, ammo=100, dmg=40, rate=0.115, mag=25, res=250, reload=2.2, range=85, spread=0.009, kick=0.014, type="ray", auto=1, lvl=5),
    # shotguns
    "pump":     dict(cat="shotgun", slot=1, price=1000, ammo=70, dmg=15, pellets=9, cone=0.07, rate=0.72, mag=8, res=80, reload=2.6, range=24, spread=0, kick=0.06, type="pellets", lvl=0),
    "saiga":    dict(cat="shotgun", slot=1, price=2300, ammo=110, dmg=13, pellets=8, cone=0.08, rate=0.22, mag=12, res=120, reload=2.4, range=22, spread=0, kick=0.04, type="pellets", auto=1, lvl=7),
    # snipers (a shot goes through several enemies)
    "bolt":     dict(cat="sniper", slot=1, price=1900, ammo=90, dmg=230, rate=1.15, mag=5, res=50, reload=2.8, range=140, spread=0.0015, kick=0.06, type="ray", pierce=3, scope=1, lvl=0),
    "dmr":      dict(cat="sniper", slot=1, price=2600, ammo=110, dmg=88, rate=0.28, mag=15, res=150, reload=2.4, range=120, spread=0.004, kick=0.025, type="ray", pierce=2, scope=1, lvl=8),
    # melee (slot 3): no ammunition, hits everything in the arc in front
    "knife":    dict(cat="melee", slot=3, price=0, ammo=0, dmg=50, rate=0.4, mag=0, res=0, reload=0, range=2.6, arc=1.0, heavy=1.9, type="melee", lvl=0),
    "katana":   dict(cat="melee", slot=3, price=900, ammo=0, dmg=95, rate=0.42, mag=0, res=0, reload=0, range=2.9, arc=1.35, heavy=2.0, dash=1, type="melee", lvl=0),
    "hammer":   dict(cat="melee", slot=3, price=1300, ammo=0, dmg=170, rate=0.85, mag=0, res=0, reload=0, range=2.8, arc=1.5, knock=7, heavy=1.8, type="melee", lvl=3),
    # machine guns: a big magazine, a long reload
    "m249":     dict(cat="lmg", slot=1, price=2800, ammo=150, dmg=28, rate=0.075, mag=100, res=400, reload=4.0, range=75, spread=0.022, kick=0.009, type="ray", auto=1, rar="uncommon", lvl=6),
    # heavy: the minigun spins up before it fires at full speed; a grenade launcher; a flamethrower that sets on fire
    "minigun":  dict(cat="heavy", slot=1, price=5200, ammo=260, dmg=17, rate=0.045, mag=200, res=600, reload=5.0, range=60, spread=0.03, kick=0.004, type="ray", auto=1, spin=0.7, rar="rare", lvl=10),
    "gl":       dict(cat="heavy", slot=1, price=3400, ammo=180, dmg=190, rate=0.75, mag=6, res=36, reload=3.0, range=80, spread=0, kick=0.05, type="proj", proj="gren", speed=24, grav=9, radius=4.2, rar="rare", lvl=7),
    "flamer":   dict(cat="heavy", slot=1, price=3200, ammo=160, dmg=6, rate=0.07, mag=120, res=360, reload=3.2, range=7.5, spread=0, kick=0.002, type="cone", cone=0.38, burn=(16, 3.0), auto=1, rar="rare", lvl=8),
    # energy: lightning that jumps from enemy to enemy; a plasma ball that bursts
    "tesla":    dict(cat="energy", slot=1, price=3800, ammo=190, dmg=40, rate=0.24, mag=30, res=150, reload=2.6, range=30, spread=0, kick=0.01, type="chain", chains=4, jump=5.5, auto=1, rar="epic", lvl=9),
    "plasma":   dict(cat="energy", slot=1, price=4600, ammo=230, dmg=240, rate=0.85, mag=8, res=48, reload=2.8, range=90, spread=0, kick=0.04, type="proj", proj="plasma", speed=38, grav=0, radius=2.8, rar="epic", lvl=11),
    # unique
    "guitar":   dict(cat="special", slot=1, price=7500, ammo=320, dmg=60, rate=0.5, mag=16, res=64, reload=2.2, range=22, spread=0, kick=0.02, type="chain", chains=7, jump=7.0, rar="legendary", lvl=12),
    "reaper":   dict(cat="special", slot=1, price=11000, ammo=420, dmg=21, rate=0.036, mag=300, res=900, reload=5.0, range=70, spread=0.026, kick=0.004, type="ray", auto=1, spin=0.45, pierce=2, burn=(10, 2.0), rar="legendary", lvl=14),
    "cleaver":  dict(cat="melee", slot=3, price=0, ammo=0, dmg=130, rate=0.5, mag=0, res=0, reload=0, range=2.9, arc=1.3, knock=4, leech=6, heavy=1.9, type="melee", rar="epic", unique=1, lvl=0),
    # grenades (slot 4): bought one by one, up to 4
    "he":       dict(cat="grenade", slot=4, price=200, ammo=0, dmg=230, rate=0.8, mag=1, res=0, reload=0, range=0, radius=6.5, type="nade", lvl=0),
}
RARITIES = ("common", "uncommon", "rare", "epic", "legendary")
RARITY_DMG = {"common": 1.0, "uncommon": 1.08, "rare": 1.16, "epic": 1.25, "legendary": 1.4}
UPGRADE_PRICE = (0.45, 0.65, 0.9, 1.3)                                       # one rarity step: a share of the weapon's price
UPGRADE_MIN = 350
# damage falls off with distance: (from, to, share left at "to") by kind; snipers, energy and specials keep it all
FALLOFF = {"pistol": (16, 50, 0.6), "smg": (12, 38, 0.5), "rifle": (38, 85, 0.75), "shotgun": (6, 20, 0.25), "lmg": (32, 75, 0.7), "heavy": (24, 60, 0.65)}
CATS = ("pistol", "smg", "rifle", "shotgun", "sniper", "lmg", "heavy", "energy", "melee", "special")
SPEED = {"pistol": 5.3, "smg": 5.2, "rifle": 4.9, "shotgun": 5.0, "sniper": 4.5, "lmg": 4.3, "heavy": 3.9, "energy": 4.8, "melee": 5.6, "special": 5.0, "grenade": 5.3}

# ---- the shop: gear and consumables ------------------------------------------------------------------------------
GEAR = {
    "armor": dict(price=400, cat="gear"),            # +50 armour (up to 100)
    "helmet": dict(price=650, cat="gear"),           # 100 armour and a helmet (head shots of enemies do not hurt more)
    "medkit": dict(price=250, cat="supply"),         # +50 health now
    "ammo_all": dict(price=0, cat="supply"),         # a full reserve for every weapon you carry (price counted per weapon)
}
MAX_MONEY = 60000
START_MONEY = 1000

# ---- money -------------------------------------------------------------------------------------------------------
WAVE_BONUS = lambda w: 450 + 70 * w                                         # noqa: E731  everyone gets it at the end of a wave
TEAM_BONUS = 150                                                            # nobody fell during the wave (2+ players)
FLAWLESS_BONUS = 250                                                        # you took no damage during the wave
HEADSHOT_STREAK = (10, 200)                                                 # 10 head kills in a row: +200
ASSIST_SHARE = 0.35                                                         # who hurt an enemy in the last 6 s gets this share
AMMO_CRATE_EVERY = 3                                                        # a free ammunition crate in the base every N waves

# ---- enemies -----------------------------------------------------------------------------------------------------
# hp, speed, damage, hit rate (s), size, money, from wave; abilities are flags read by the rules
Z = {
    "walker":   dict(hp=110, speed=2.0, dmg=12, rate=1.0, size=1.0, money=35, wave=1),
    "runner":   dict(hp=70, speed=4.0, dmg=8, rate=0.7, size=0.9, money=45, wave=3, dodge=4.5),
    "crawler":  dict(hp=65, speed=3.0, dmg=10, rate=0.8, size=0.8, money=40, wave=4, low=1),
    "armored":  dict(hp=280, speed=1.7, dmg=18, rate=1.1, size=1.1, money=90, wave=6, front=0.65),
    "exploder": dict(hp=90, speed=2.7, dmg=45, rate=1.0, size=1.05, money=50, wave=5, boom=3.6),
    "spitter":  dict(hp=120, speed=2.0, dmg=10, rate=3.0, size=1.0, money=65, wave=7, spit=1),
    "screamer": dict(hp=160, speed=1.9, dmg=10, rate=1.0, size=1.1, money=100, wave=9, summon=3),
    "brute":    dict(hp=520, speed=1.6, dmg=30, rate=1.3, size=1.35, money=160, wave=8, charge=6.0),
    "stalker":  dict(hp=150, speed=3.4, dmg=14, rate=0.8, size=0.95, money=80, wave=12, dodge=3.5, leap=4.0),
}
ELITE = dict(from_wave=6, chance=0.05, per_wave=0.004, max=0.15, hp=2.5, dmg=1.4, speed=1.1, money=4)
ACID_POOL = dict(radius=1.6, time=4.0, dps=10)

# ---- bosses ------------------------------------------------------------------------------------------------------
# every fifth wave; phases start below these shares of health; a weak zone takes more damage and ignores armour
BOSSES = ("butcher", "queen", "colossus")
Z.update({
    "butcher":  dict(hp=2400, speed=2.2, dmg=40, rate=1.1, size=1.8, money=900, wave=5, boss=1, phases=(0.6, 0.25), weak="back", weak_x=1.6,
                     cleaver=dict(cd=4.0, dmg=25), charge=7.0, slam=dict(cd=6.0, r=4.5, dmg=35)),
    "queen":    dict(hp=3600, speed=1.8, dmg=30, rate=1.2, size=1.9, money=1400, wave=10, boss=1, phases=(0.66, 0.33), weak="sac", weak_x=2.5,
                     volley=dict(cd=3.0, n=3), summon=dict(cd=12.0, n=4), rain=dict(cd=8.0, n=6)),
    "colossus": dict(hp=6500, speed=1.5, dmg=55, rate=1.5, size=2.4, money=2200, wave=15, boss=1, phases=(0.6, 0.3), weak="core", weak_x=3.0, front=0.7,
                     slam=dict(cd=5.0, r=5.5, dmg=40), rock=dict(cd=4.0, dmg=40, r=2.5), charge=6.0),
})
BOSS_EVERY = 5
BOSS_BONUS = lambda w: 1500 + 100 * w                                       # noqa: E731  everyone, when a boss falls
# what a fallen boss leaves for every player: its weapon, a heavy armour plate (full armour and a helmet), weapon upgrades
BOSS_REWARD = {"butcher": ("w:cleaver", "plate", "upgrade"), "queen": ("plate", "upgrade", "upgrade"), "colossus": ("w:reaper", "plate", "upgrade")}
STARTERS = {2: "p9", 3: "knife"}                                            # never lost: they come back when the slot is empty
WEAPON_DROP_TIME = 120.0                                                    # a weapon on the ground lies this long
PICK_RANGE = 2.0

# ---- classes ------------------------------------------------------------------------------------------------------
# chosen between waves in the shop; an ability on F with a cool-down
CLASSES = {
    "assault":  dict(hp=100, armor=0, speed=1.0, dmg=1.1, ability="adrenaline", cd=30, time=8),    # +10% damage; faster shooting and running
    "tank":     dict(hp=150, armor=50, speed=0.92, dmg=1.0, ability="fortify", cd=30, time=6),     # takes 60% less, zombies come to him
    "medic":    dict(hp=100, armor=0, speed=1.0, dmg=1.0, ability="heal", cd=25, time=0),          # heals and lifts everyone near, revives twice as fast
    "engineer": dict(hp=100, armor=0, speed=1.0, dmg=1.0, ability="overdrive", cd=35, time=10),    # cheaper builds, one more turret, repairs faster
}
DEFAULT_CLASS = "assault"
FORTIFY_TAKE, TAUNT_RANGE = 0.4, 12.0
ADRENALINE = dict(rate=0.7, speed=1.25)
HEAL = dict(range=8.0, hp=45, lift=0.3)

# ---- falling and lifting -----------------------------------------------------------------------------------------
DOWN_TIME = 20.0                    # a fallen player waits this long for help (with two or more players)
REVIVE_TIME, REVIVE_HP, REVIVE_RANGE = 3.0, 0.4, 1.8

# ---- buildings ----------------------------------------------------------------------------------------------------
BUILDS = {
    "generator": dict(price=0, hp=1500, limit=0, block=1),          # an event: defend it until the wave ends
    "door":      dict(price=0, hp=700, limit=0, block=1),           # map doors: people pass, zombies break them
    "barricade": dict(price=150, hp=450, limit=5, block=1),
    "turret":    dict(price=600, hp=260, limit=2, block=1, dmg=14, rate=0.15, range=14.0, ammo=400),
    "trap":      dict(price=250, hp=300, limit=3, block=0, dps=35, slow=0.5, wear=5),
}
ENGINEER_COST, ENGINEER_TURRETS, ENGINEER_REPAIR = 0.75, 1, 2.0
REPAIR = dict(hp=70, ammo=120, range=1.8)                 # per second while E is held

# ---- progression within a run: perks ------------------------------------------------------------------------------
# after every third wave each player picks one of three; each perk has up to three levels
PERK_EVERY, PERK_MAX = 3, 3
PERKS = {
    "dmg":    0.12,     # +12% damage per level
    "speed":  0.07,     # +7% running speed
    "crit":   0.08,     # +8% chance of a double-damage hit
    "leech":  3,        # +3 health per kill
    "reload": 0.15,     # 15% faster reloading
    "shock":  0.08,     # 8% chance that a hit sends lightning to two enemies near
    "turret": 0.25,     # turrets: +25% damage and fire rate
    "maxhp":  20,       # +20 maximum health
}
SHOCK_PROC = dict(n=2, jump=4.0, share=0.4)

# ---- weapon modifications (bought in the Upgrades tab, opened by the player level) ------------------------------
MODS = {
    "mag":   dict(price=400, lvl=1),    # a magazine half as big again
    "fast":  dict(price=450, lvl=3),    # reloading 35% faster
    "ap":    dict(price=600, lvl=5),    # armour-piercing: armour stops less, one more enemy shot through
    "crit":  dict(price=650, lvl=7),    # +10% chance of a double-damage hit
    "fire":  dict(price=700, lvl=9),    # hits set on fire
    "shock": dict(price=800, lvl=11),   # 20% of hits send lightning on
}
MELEE_MODS = ("crit", "fire")
MOD_FIRE = (10, 2.0)

# ---- the player level (kept between runs) ------------------------------------------------------------------------
XP = dict(kill=1, elite=5, boss=60, wave=8)                                 # wave: per wave number when it is cleared
MAX_LEVEL = 30
LEVEL_NEED = lambda n: 250 + 150 * (n - 1)                                  # noqa: E731  xp from level n to n + 1
CLASS_LVL = {"assault": 0, "medic": 2, "tank": 4, "engineer": 6}


def level_of(xp: int) -> tuple[int, int, int]:
    """(level, xp into it, xp it needs) for a total."""
    lv = 1
    while lv < MAX_LEVEL and xp >= LEVEL_NEED(lv):
        xp -= LEVEL_NEED(lv)
        lv += 1
    return lv, xp, LEVEL_NEED(lv)


def unlocks_at(lv: int) -> list[str]:
    """What opens at this level: weapons, classes and modifications."""
    return ([f"w:{k}" for k, w in W.items() if w.get("lvl") == lv and w["price"] > 0] + [f"c:{k}" for k, v in CLASS_LVL.items() if v == lv]
            + [f"m:{k}" for k, v in MODS.items() if v["lvl"] == lv])

# ---- events --------------------------------------------------------------------------------------------------------
HELI = dict(every=(600, 900), time=25.0, rate=0.09, dmg=30, range=26.0, height=13.0)   # minigun support every 10-15 minutes
SUPPLY = dict(every=(150, 210), fall=3.5, height=22.0)                       # a supply crate falls about every 3 minutes
SUPPLY_LOOT = dict(money=(400, 40), armor=50)                               # money: base + per wave
EVENT_FROM, EVENT_CHANCE = 6, 0.4
EVENTS = ("horde", "generator", "blackout", "hunt")
HORDE = dict(count=1.5, spawn=0.6, money=1.5)
GENERATOR = dict(hp=1500, bonus=(600, 50), share=0.5)                        # share: of zombies that go for it
BLACKOUT_SPEED = 1.15
HUNT = dict(kind="brute", hp=2.0, bonus=(800, 40))
FINAL_WAVE = 30
FINAL_BONUS = 5000

# ---- map objects -------------------------------------------------------------------------------------------------
BARREL = dict(radius=4.0, dmg=260, player_dmg=35)
STASH = dict(money=(300, 30), nades=2, upgrade=0.35)
HAZARD = {"x": dict(player=7), "e": dict(player=12, zombie=25)}           # damage per second on toxic sludge and live rails

# ---- weapon skins (kept between runs) -------------------------------------------------------------------------------
# col: the body of a weapon, acc: its accents; fx: the effect when shooting; how: what opens it
WSKINS = {
    "carbon": dict(rar="rare", col=(0.1, 0.1, 0.11), acc=(0.34, 0.35, 0.37), fx="", how="lvl5"),
    "blood":  dict(rar="epic", col=(0.3, 0.03, 0.03), acc=(0.85, 0.1, 0.08), fx="drip", how="boss_butcher"),
    "toxic":  dict(rar="epic", col=(0.08, 0.12, 0.06), acc=(0.5, 1.0, 0.15), fx="glow", how="boss_queen"),
    "glitch": dict(rar="epic", col=(0.16, 0.16, 0.2), acc=(0.2, 1.0, 1.0), fx="glitch", how="kills1000"),
    "gold":   dict(rar="legendary", col=(0.07, 0.06, 0.05), acc=(1.0, 0.78, 0.2), fx="shine", how="boss_colossus"),
    "void":   dict(rar="legendary", col=(0.04, 0.02, 0.07), acc=(0.6, 0.3, 1.0), fx="void", how="final"),
}
