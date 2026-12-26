"""App catalogue of the launcher: built-in modules (run inside the core) + projects with a launcher tile.

Who sees an app is decided by the owner per app (groups and/or people) — see DB.access. The owner sees all.
Titles/descriptions live in strings.json as app.<id>.title / app.<id>.desc.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

from .db import DB
from .projects import Registry


@dataclass(frozen=True)
class App:
    id: str
    icon: str
    color: int          # avatar palette index c0..c6 (tg.css)
    kind: str = "builtin"  # builtin | project
    url: str = ""
    category: str = "tools"
    titles: dict = field(default=None, hash=False, compare=False)   # link apps: title per language
    open_in: str = "frame"
    descs: dict = field(default=None, hash=False, compare=False)    # apps without a server: description per language (yanos.json)
    needs: str = ""     # "desktop" (a mouse and a big screen), "phone" (made for phones), "both" (two layouts), "landscape"
    icon_url: str = ""                                              # apps without a server: their own picture
    credits: dict = field(default=None, hash=False, compare=False)  # YanOS Edition apps: who made the original, licence, source                                          # link apps: "frame" (inside YanOS) or "browser"


BUILTIN: tuple[App, ...] = (
    App("todo", "✅", 3, category="productivity"),
    App("notes", "📓", 1, category="productivity"),
    App("calendar", "📅", 0, category="productivity"),
    App("mail", "✉", 0, category="productivity"),
    App("links", "🔖", 2, category="productivity"),
    App("work", "💼", 3, category="finance"),
    App("chat", "💬", 4, category="social"),
    App("drive", "🗂️", 5, category="files"),
    App("music", "🎵", 6, category="files"),
    App("books", "📚", 1, category="files"),
    App("gallery", "🖼", 1, category="files"),
    App("video", "🎬", 6, category="files"),
    App("studio", "🎨", 5, category="apps", needs="desktop"),
    App("jobs", "🔎", 3, category="finance"),    # job search (hh.ru), saved vacancies, applications; a studio where an AI agent draws with real tools
    App("gamecenter", "🎮", 4, category="games"),   # nickname, leaderboards, who plays what (free)
    App("spider", "🃏", 1, category="games"),
    App("match3", "💎", 2, category="games"),
    App("jani", "🧚", 3, category="games"),
    App("blockpost", "🎯", 4, category="games", needs="both"),      # touch controls since the weapons update
    App("shadow", "🥷", 0, category="games"),
    App("realms", "🏰", 2, category="games"),
    App("assistant", "✨", 2, category="ai"),
    App("ai", "🤖", 4, category="ai"),
    App("finance", "💳", 3, category="finance"),
    App("calories", "🥗", 3, category="health"),
    App("sport", "🏋", 5, category="health"),
    App("site", "🌐", 5, category="web"),
    App("browser", "🧭", 2, category="web"),       # the owner's browser: sites in a tab, downloads into Drive (owner only)
    App("storage", "💾", 0, category="plus"),
    App("business", "🏢", 0, category="business"),  # My company: a space for a team (chats, calendar, people)
    App("biz_time", "⏱", 5, category="business"),   # a module of My company: the team's working hours      # Storage+: files over 20 MB (a subscription in the store)
)
BUILTIN_IDS = {a.id for a in BUILTIN}


_DB: DB | None = None


def bind(db: DB) -> None:
    """Link apps (added in the admin) live in the database; the catalogue reads them from here."""
    global _DB
    _DB = db


def title_for(app: App, lang: str, default: str = "") -> str:
    t = app.titles or {}
    return t.get(lang) or t.get("en") or next((v for v in t.values() if v), "") or default


def catalogue(registry: Registry) -> list[App]:
    apps = list(BUILTIN)
    for p in registry.all():
        if p.extra.get("launcher") and p.serves_http:
            apps.append(App(f"p.{p.name}", p.icon or "🧩", sum(map(ord, p.name)) % 7, kind="project",
                            url=registry.url(p) or "", category=p.extra.get("category", "apps")))
    for c in (_DB.custom_apps() if _DB else []):      # link apps and apps without a server (kind "static")
        apps.append(App(c["id"], c.get("icon") or "🔗", sum(map(ord, c["id"])) % 7, kind="static" if c.get("kind") == "static" else "link", url=c.get("url", ""),
                        category=c.get("category", "apps"), titles=c.get("title") or {}, open_in=c.get("open_in", "frame"), descs=c.get("desc") or {},
                        icon_url=f"/_yanos/app-icon/{c['id']}?v={c.get('icon_v', 0)}" if c.get("icon_file") else "",
                        needs=c.get("needs", "") if c.get("needs") in NEEDS else "", credits=c.get("credits") or None))
    return apps


OWNER_ONLY = {"browser"}            # never anyone else's, whatever the access rules say


def can_use(db: DB, app_id: str, tg_id: int, is_owner: bool) -> bool:
    """Owner: everything. Others: an access rule (free for those people) or something they own (bought, subscribed, gifted)."""
    if app_id in OWNER_ONLY:
        return is_owner
    return is_owner or db.can_use(app_id, tg_id) or db.entitled(tg_id, app_id) or db.org_grants(tg_id, app_id)


def visible(db: DB, registry: Registry, tg_id: int, is_owner: bool) -> list[App]:
    return [a for a in catalogue(registry) if can_use(db, a.id, tg_id, is_owner)]


def price_of(row: dict | None) -> dict | None:
    """None for a free app; otherwise what can be bought: {"buy": stars or 0, "sub": stars per 30 days or 0}."""
    if not row or not (row["buy"] or row["sub"]):
        return None
    return {"buy": 0 if row["sub_only"] else row["buy"], "sub": row["sub"], "sub_only": bool(row["sub_only"])}


def _pick(per_lang: dict | None, lang: str) -> str:
    d = per_lang or {}
    return d.get(lang) or d.get("en") or next((v for v in d.values() if v), "")


NEEDS = ("desktop", "phone", "both", "landscape")   # which devices an app is made for (the developer says, the owner may change)
TABS = ("apps", "games", "business")     # the store's tabs: apps, games, apps for companies — each with its own carousel


def _L(en: str, pl: str, ru: str, uk: str) -> dict:
    return {"en": en, "pl": pl, "ru": ru, "uk": uk}


# Flags on store cards: what the owner chose in the admin, or these until then (games still being tuned).
BADGES = ("", "new", "beta", "dev", "soon")
DEFAULT_BADGES = {"realms": "dev", "shadow": "beta", "blockpost": "beta"}

# The carousels before the owner sets them up in the admin: a few apps and games with a colour and a line each.
# An app the owner has edited in the admin (featured on or off) follows the admin instead.
DEFAULT_PROMOS = {
    "p.myob": ("#1f5fa8", 0, _L("Mind Your Own Business", "Mind Your Own Business", "Mind Your Own Business", "Mind Your Own Business"),
               _L("Build a business empire from one stall: companies, the exchange, factions and friends",
                  "Zbuduj imperium biznesu od jednego straganu: firmy, giełda, frakcje i przyjaciele",
                  "Постройте бизнес-империю с одного ларька: компании, биржа, фракции и друзья",
                  "Збудуйте бізнес-імперію з одного кіоску: компанії, біржа, фракції й друзі")),
    "chat": ("#2f6fed", 1, _L("Chats that stay yours", "Czaty, które są twoje", "Чаты, которые только ваши", "Чати, які лише ваші"),
             _L("Friends, groups, photos and voice — nobody else reads them", "Znajomi, grupy, zdjęcia i głos — nikt inny ich nie czyta", "Друзья, группы, фото и голосовые — их не читает никто другой", "Друзі, групи, фото й голосові — їх не читає ніхто інший")),
    "gallery": ("#d6409f", 2, _L("Every photo in one place", "Wszystkie zdjęcia w jednym miejscu", "Все фото в одном месте", "Усі фото в одному місці"),
                _L("Albums, shared albums with friends and AI captions", "Albumy, wspólne albumy i podpisy AI", "Альбомы, общие альбомы с друзьями и подписи от AI", "Альбоми, спільні альбоми з друзями й підписи від AI")),
    "drive": ("#e8a33d", 3, _L("Your drive without limits", "Twój dysk bez limitów", "Ваш диск без ограничений", "Ваш диск без обмежень"),
              _L("Files, folders and previews on every device", "Pliki, foldery i podgląd na każdym urządzeniu", "Файлы, папки и просмотр на любом устройстве", "Файли, теки й перегляд на будь-якому пристрої")),
    "finance": ("#1f9d55", 4, _L("Money under control", "Pieniądze pod kontrolą", "Финансы под контролем", "Фінанси під контролем"),
                _L("Budget, accounts and charts — free", "Budżet, konta i wykresy — za darmo", "Бюджет, счета и графики — бесплатно", "Бюджет, рахунки й графіки — безкоштовно")),
    "music": ("#7c4dff", 5, _L("Your music, everywhere", "Twoja muzyka wszędzie", "Ваша музыка везде", "Ваша музика всюди"),
              _L("Playlists that keep playing while you use other apps", "Playlisty grają, gdy używasz innych aplikacji", "Плейлисты играют, пока вы в других приложениях", "Плейлисти грають, поки ви в інших застосунках")),
    "blockpost": ("#c0392b", 1, _L("Blockpost: survive the night", "Blockpost: przetrwaj noc", "Блокпост: переживите ночь", "Блокпост: переживіть ніч"),
                  _L("Thirty waves of zombies, bosses and friends at your side", "Trzydzieści fal zombie, bossowie i przyjaciele obok", "Тридцать волн зомби, боссы и друзья рядом", "Тридцять хвиль зомбі, боси й друзі поруч")),
    "realms": ("#b7791f", 2, _L("Build a realm, take a castle", "Zbuduj królestwo, zdobądź zamek", "Постройте королевство, возьмите замок", "Збудуйте королівство, візьміть замок"),
               _L("Turn-based strategy with friends, a turn whenever you have time", "Strategia turowa z przyjaciółmi, ruch kiedy masz czas", "Пошаговая стратегия с друзьями — ход, когда есть время", "Покрокова стратегія з друзями — хід, коли є час")),
    "shadow": ("#2d2a4a", 3, _L("Shadow Duel", "Pojedynek cieni", "Бой теней", "Бій тіней"),
               _L("A fast one-on-one fight: online or against the computer", "Szybka walka jeden na jeden: online lub z komputerem", "Быстрый бой один на один: онлайн или с компьютером", "Швидкий бій один на один: онлайн або з комп'ютером")),
    "jani": ("#2e9e6a", 4, _L("Jani in the magic forest", "Jani w magicznym lesie", "Яни в магическом лесу", "Яні в чарівному лісі"),
             _L("A calm adventure in a block world", "Spokojna przygoda w świecie z klocków", "Спокойное приключение в мире из блоков", "Спокійна пригода у світі з блоків")),
    "match3": ("#e0569b", 5, _L("Three in a row", "Trzy w rzędzie", "Три в ряд", "Три в ряд"),
               _L("Hundreds of levels, sparkles and records", "Setki poziomów, iskry i rekordy", "Сотни уровней, искры и рекорды", "Сотні рівнів, іскри й рекорди")),
    "spider": ("#1d7a5a", 6, _L("Spider Solitaire", "Pasjans Pająk", "Пасьянс «Паук»", "Пасьянс «Павук»"),
               _L("The classic, with hints and undo", "Klasyka z podpowiedziami i cofaniem", "Классика с подсказками и отменой хода", "Класика з підказками й скасуванням ходу")),
}


def store(db: DB, registry: Registry, tg_id: int, is_owner: bool, lang: str = "en") -> list[dict]:
    """Every app of the catalogue with what this user can do with it: open / buy / locked, plus its store page
    (promo, descriptions in the user's language, screenshots) set by the owner in the admin."""
    prices, owned, installed, metas = db.app_prices(), db.entitlements(tg_id), set(db.installed(tg_id)), db.store_meta()
    seen, gets, my_groups = {}, {}, set(db.user_groups(tg_id))
    for r in db.visibility_rules():
        seen.setdefault(r["app"], []).append(r)
    for r in db.acquire_rules():
        gets.setdefault(r["app"], []).append(r)
    default_tab = {"games": "games", "business": "business"}
    groups, mine, rules = {g["id"]: g["name"] for g in db.groups()}, set(db.user_groups(tg_id)), {}
    for r in db.access_rules():
        rules.setdefault(r["app"], []).append(r)
    out = []
    for a in catalogue(registry):
        if a.id in OWNER_ONLY and not is_owner:
            continue                                                  # not even shown
        row = prices.get(a.id)
        if row and not row["listed"] and not is_owner and not can_use(db, a.id, tg_id, False):
            continue  # hidden from the store by the owner
        usable = can_use(db, a.id, tg_id, is_owner)
        if not usable and not is_owner and not db.sees(a.id, tg_id, seen.get(a.id, []), my_groups):
            continue  # the owner shows this app only to some people
        price = price_of(row)
        ent = owned.get(a.id)
        # three steps: sees it (a lock) → may get it (buy, or take a free one onto the account) → has it (open)
        state = "open" if usable else ("buy" if price else "get") if db.may_get(a.id, tg_id, bool(price), gets.get(a.id, []), my_groups) else "locked"
        p = registry.get(a.id[2:]) if a.kind == "project" else None
        m = metas.get(a.id, {})
        if "featured" not in m and a.id in DEFAULT_PROMOS:              # not set up in the admin yet: the default card
            col, order, title, text = DEFAULT_PROMOS[a.id]
            m = {**m, "featured": True, "order": order, "color": m.get("color") or col, "promo": m.get("promo") or {"title": title, "text": text}}
        title = title_for(a, lang) if a.kind in ("link", "static") else (p.title or p.name) if p else None
        rs = rules.get(a.id, [])
        via = (["all"] if any(r["kind"] == "all" for r in rs) else []) + \
            [f"group:{groups[r['target']]}" for r in rs if r["kind"] == "group" and r["target"] in mine and r["target"] in groups] + \
            (["personal"] if any(r["kind"] == "user" and r["target"] == tg_id for r in rs) else [])
        out.append({"id": a.id, "icon": a.icon, "icon_url": a.icon_url, "color": a.color, "kind": a.kind, "category": a.category,
                    "state": state, "via": via if usable else [], "installed": a.id in installed and usable, "price": price,
                    "owned": {"kind": ent["kind"], "until": ent["until"], "canceled": bool(ent["canceled"]),
                              "gift": bool(ent["granted_by"]), "since": ent["created_at"]} if ent else None,
                    "title": title, "description": _pick(m.get("desc"), lang) or _pick(a.descs, lang) or (p.description if p else None),
                    "about": _pick(m.get("about"), lang), "promo": {"title": _pick((m.get("promo") or {}).get("title"), lang),
                                                                   "text": _pick((m.get("promo") or {}).get("text"), lang)},
                    "featured": bool(m.get("featured")), "order": int(m.get("order") or 0), "tint": m.get("color") or "",
                    "badge": m["badge"] if "badge" in m and m["badge"] in BADGES else DEFAULT_BADGES.get(a.id, ""),
                    "tab": m.get("tab") if m.get("tab") in TABS else default_tab.get(a.category, "apps"),
                    "shots": [f"/api/store/shot/{s}" for s in (m.get("shots") or [])][:10],
                    "url": a.url if a.kind in ("link", "static") else "", "open_in": a.open_in,
                    "needs": m["needs"] if m.get("needs") in NEEDS else a.needs, "credits": a.credits})
    return out
