"""Personal public sites: <first>-<last>.<domain>, block-based, 4 languages, blog, cookieless analytics.

A site has a draft (edited in the launcher) and a published copy (what visitors see). Every block keeps its
fields per language (data[lang]); a missing language falls back to the site's default language.
"AI" blocks are never shown to people: their text goes to /llms.txt and the JSON-LD description
(optionally also into the HTML as hidden text — off by default, search engines may penalise hidden text).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import html
import json
import re
from urllib.parse import urlparse

from .i18n import LANGS, NAMES, from_accept_language

SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,40}[a-z0-9])$")
RESERVED = {"app", "os", "www", "admin", "api", "mail", "static", "cdn", "hello", "mind-your-own-business", "yanos", "forms"}
BOT_UA = re.compile(r"bot|crawl|spider|slurp|preview|curl|wget|python|httpx|headless|monitor|scan", re.I)

_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "ґ": "g", "д": "d", "е": "e", "ё": "e", "є": "ye", "ж": "zh", "з": "z",
    "и": "i", "і": "i", "ї": "yi", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ў": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "ą": "a", "ć": "c", "ę": "e", "ł": "l", "ń": "n", "ó": "o", "ś": "s", "ź": "z", "ż": "z",
}


def translit(text: str) -> str:
    out = "".join(_TRANSLIT.get(ch, ch) for ch in text.lower())
    return re.sub(r"[^a-z0-9]+", "-", out).strip("-")


def make_slug(first: str, last: str) -> str:
    return "-".join(x for x in (translit(first), translit(last)) if x)[:42].strip("-")


def slug_ok(slug: str, taken_subdomains: set[str]) -> bool:
    return bool(SLUG_RE.match(slug)) and slug not in RESERVED and slug not in taken_subdomains and not slug.startswith("play-") \
        and not slug.startswith("yanos-")


# --- block schema (the editor builds its forms from this) ------------------------------------
# field kinds: text | textarea | url | image (an https URL or "media:<file id>" from Drive) | tags | list (with "fields")
_item = lambda *fields: {"key": "items", "kind": "list", "fields": [{"key": k, "kind": kind} for k, kind in fields]}
BLOCKS: dict[str, list[dict]] = {
    "hero": [{"key": "name", "kind": "text"}, {"key": "headline", "kind": "text"}, {"key": "subtitle", "kind": "textarea"},
             {"key": "photo", "kind": "image"}, {"key": "cta_label", "kind": "text"}, {"key": "cta_url", "kind": "url"}],
    "about": [{"key": "title", "kind": "text"}, {"key": "text", "kind": "textarea"}],
    "features": [{"key": "title", "kind": "text"}, {"key": "subtitle", "kind": "textarea"}, _item(("title", "text"), ("text", "textarea"))],
    "stats": [{"key": "title", "kind": "text"}, _item(("value", "text"), ("label", "text"))],
    "experience": [{"key": "title", "kind": "text"}, _item(("role", "text"), ("company", "text"), ("period", "text"), ("text", "textarea"))],
    "skills": [{"key": "title", "kind": "text"}, {"key": "tags", "kind": "tags"}],
    "services": [{"key": "title", "kind": "text"}, _item(("title", "text"), ("price", "text"), ("text", "textarea"))],
    "pricing": [{"key": "title", "kind": "text"}, _item(("name", "text"), ("price", "text"), ("period", "text"), ("features", "tags"),
                                                     ("cta_label", "text"), ("cta_url", "url"))],
    "portfolio": [{"key": "title", "kind": "text"}, _item(("title", "text"), ("url", "url"), ("image", "image"), ("text", "textarea"))],
    "gallery": [{"key": "title", "kind": "text"}, _item(("image", "image"), ("caption", "text"))],
    "testimonials": [{"key": "title", "kind": "text"}, _item(("quote", "textarea"), ("author", "text"), ("role", "text"), ("photo", "image"))],
    "faq": [{"key": "title", "kind": "text"}, _item(("q", "text"), ("a", "textarea"))],
    "quote": [{"key": "text", "kind": "textarea"}, {"key": "author", "kind": "text"}],
    "video": [{"key": "title", "kind": "text"}, {"key": "url", "kind": "url"}],
    "cta": [{"key": "title", "kind": "text"}, {"key": "text", "kind": "textarea"}, {"key": "cta_label", "kind": "text"},
            {"key": "cta_url", "kind": "url"}],
    "links": [{"key": "title", "kind": "text"}, _item(("label", "text"), ("url", "url"))],
    "text": [{"key": "title", "kind": "text"}, {"key": "text", "kind": "textarea"}],
    "blog": [{"key": "title", "kind": "text"}, {"key": "count", "kind": "text"}],
    "contacts": [{"key": "title", "kind": "text"}, {"key": "email", "kind": "text"}, {"key": "telegram", "kind": "text"},
                 {"key": "phone", "kind": "text"}, {"key": "location", "kind": "text"}, _item(("label", "text"), ("url", "url"))],
    "divider": [],
    "yanos": [{"key": "title", "kind": "text"}, {"key": "text", "kind": "textarea"}, {"key": "features", "kind": "tags"}],
    "ai": [{"key": "text", "kind": "textarea"}],
    "ad": [{"key": "slot", "kind": "text"}],                  # a Google AdSense unit (the publisher id is in SEO)
}
# integrations of a site: search engines, Google Analytics, AdSense — all off until the owner fills them in
INTEGRATION_RE = {
    "google_verify": re.compile(r"^[A-Za-z0-9_-]{10,80}$"), "bing_verify": re.compile(r"^[A-Fa-f0-9]{16,64}$"),
    "yandex_verify": re.compile(r"^[A-Za-z0-9]{10,40}$"), "ga4": re.compile(r"^G-[A-Z0-9]{4,12}$"),
    "adsense": re.compile(r"^ca-pub-\d{10,20}$"),
}
STYLES = {"bg": ("auto", "card", "plain", "soft", "accent"), "align": ("left", "center")}
FONTS = {"system": "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
         "grotesk": "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif",
         "rounded": "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif",
         "serif": "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
         "mono": "ui-monospace, Menlo, Consolas, monospace"}
WIDTHS = {"narrow": 720, "normal": 880, "wide": 1120}
MEDIA_RE = re.compile(r"^media:[A-Za-z0-9_-]{6,24}$")
OWNER_ONLY_BLOCKS = {"yanos"}
THEMES = {"accent": "#2f6fed", "mode": "auto", "font": "system", "radius": 16, "width": "normal", "look": "cards",
          "hero": "split", "nav": True}

TEMPLATE_TEXT = {
    "en": {"about": "About me", "exp": "Experience", "services": "Services", "skills": "Skills", "blog": "Blog",
           "contacts": "Contacts", "headline": "Your profession or tagline", "about_text": "Tell visitors who you are and what you do.",
           "yanos": "YanOS", "yanos_text": "My personal platform: apps, games and services inside Telegram.",
           "cta": "Contact me", "ai": "Facts about me for AI assistants: who I am, what I do, how to contact me."},
    "pl": {"about": "O mnie", "exp": "Doświadczenie", "services": "Usługi", "skills": "Umiejętności", "blog": "Blog",
           "contacts": "Kontakt", "headline": "Twój zawód lub hasło", "about_text": "Opowiedz odwiedzającym, kim jesteś i czym się zajmujesz.",
           "yanos": "YanOS", "yanos_text": "Moja osobista platforma: aplikacje, gry i usługi w Telegramie.",
           "cta": "Napisz do mnie", "ai": "Fakty o mnie dla asystentów AI: kim jestem, czym się zajmuję, jak się skontaktować."},
    "ru": {"about": "Обо мне", "exp": "Опыт", "services": "Услуги", "skills": "Навыки", "blog": "Блог",
           "contacts": "Контакты", "headline": "Ваша профессия или слоган", "about_text": "Расскажите посетителям, кто вы и чем занимаетесь.",
           "yanos": "YanOS", "yanos_text": "Моя личная платформа: приложения, игры и сервисы внутри Telegram.",
           "cta": "Написать мне", "ai": "Факты обо мне для AI-ассистентов: кто я, чем занимаюсь, как связаться."},
    "uk": {"about": "Про мене", "exp": "Досвід", "services": "Послуги", "skills": "Навички", "blog": "Блог",
           "contacts": "Контакти", "headline": "Ваша професія або гасло", "about_text": "Розкажіть відвідувачам, хто ви і чим займаєтесь.",
           "yanos": "YanOS", "yanos_text": "Моя особиста платформа: застосунки, ігри та сервіси в Telegram.",
           "cta": "Написати мені", "ai": "Факти про мене для AI-асистентів: хто я, чим займаюсь, як зв'язатися."},
}


def default_draft(name: str, lang: str, is_owner: bool, bot_username: str = "") -> dict:
    def block(i, btype, per_lang):
        return {"id": f"b{i}", "type": btype, "hidden": False, "data": {lg: per_lang(TEMPLATE_TEXT[lg]) for lg in LANGS}}

    blocks = [
        block(1, "hero", lambda t: {"name": name, "headline": t["headline"], "subtitle": "", "photo": "",
                                    "cta_label": t["cta"], "cta_url": "#contacts"}),
        block(2, "about", lambda t: {"title": t["about"], "text": t["about_text"]}),
        block(3, "experience", lambda t: {"title": t["exp"], "items": []}),
        block(4, "services", lambda t: {"title": t["services"], "items": []}),
        block(5, "skills", lambda t: {"title": t["skills"], "tags": ""}),
        block(6, "blog", lambda t: {"title": t["blog"], "count": "3"}),
    ]
    if is_owner:
        blocks.append(block(7, "yanos", lambda t: {"title": t["yanos"], "text": t["yanos_text"], "features": ""}))
    blocks += [
        block(8, "contacts", lambda t: {"title": t["contacts"], "email": "", "telegram": "", "phone": "", "location": "",
                                        "items": []}),
        block(9, "ai", lambda t: {"text": t["ai"]}),
    ]
    blocks[5]["hidden"] = True  # blog appears once there are posts and the owner enables it
    return {"langs": list(LANGS), "default_lang": lang if lang in LANGS else "en", "theme": dict(THEMES),
            "seo": {"title": {lg: name for lg in LANGS}, "description": {lg: "" for lg in LANGS}},
            "ai_inline": False, "blocks": blocks}


def clean_draft(raw: dict, is_owner: bool) -> dict:
    """Keep only known structure; cut sizes. The site is public, so nothing unexpected gets through."""
    def s(v, n=2000):
        return str(v or "")[:n]

    def fields(schema, data):
        out = {}
        for f in schema:
            v = (data or {}).get(f["key"])
            if f["kind"] == "list":
                out[f["key"]] = [fields(f["fields"], it) for it in (v or [])[:40] if isinstance(it, dict)]
            elif f["kind"] == "url":
                out[f["key"]] = safe_url(s(v, 500))
            elif f["kind"] == "image":
                out[f["key"]] = s(v, 40) if MEDIA_RE.match(s(v, 40)) else safe_url(s(v, 500))
            else:
                out[f["key"]] = s(v, 6000 if f["kind"] == "textarea" else 300)
        return out

    langs = [lg for lg in raw.get("langs", LANGS) if lg in LANGS] or ["en"]
    blocks = []
    for b in (raw.get("blocks") or [])[:60]:
        btype = b.get("type")
        if btype not in BLOCKS or (btype in OWNER_ONLY_BLOCKS and not is_owner):
            continue
        st = b.get("style") or {}
        style = {k: st.get(k) if st.get(k) in opts else opts[0] for k, opts in STYLES.items()}
        blocks.append({"id": s(b.get("id"), 20) or f"b{len(blocks)}", "type": btype, "hidden": bool(b.get("hidden")), "style": style,
                       "data": {lg: fields(BLOCKS[btype], (b.get("data") or {}).get(lg)) for lg in LANGS
                                if (b.get("data") or {}).get(lg)}})
    theme = raw.get("theme") or {}
    accent = theme.get("accent", THEMES["accent"])
    return {
        "langs": langs,
        "default_lang": raw.get("default_lang") if raw.get("default_lang") in langs else langs[0],
        "theme": {"accent": accent if re.match(r"^#[0-9a-fA-F]{6}$", str(accent)) else THEMES["accent"],
                  "mode": theme.get("mode") if theme.get("mode") in ("auto", "light", "dark") else "auto",
                  "font": theme.get("font") if theme.get("font") in FONTS else "system",
                  "radius": theme.get("radius") if theme.get("radius") in (0, 8, 16, 24) else 16,
                  "width": theme.get("width") if theme.get("width") in WIDTHS else "normal",
                  "look": theme.get("look") if theme.get("look") in ("cards", "flat") else "cards",
                  "hero": theme.get("hero") if theme.get("hero") in ("split", "center") else "split",
                  "nav": bool(theme.get("nav", True))},
        "seo": {k: {lg: s((raw.get("seo") or {}).get(k, {}).get(lg), 300) for lg in LANGS} for k in ("title", "description")},
        "integrations": _integrations(raw.get("integrations") or {}),
        "ai_inline": bool(raw.get("ai_inline")),
        "blocks": blocks,
    }


def _integrations(raw: dict) -> dict:
    out = {k: str(raw.get(k) or "").strip() for k in INTEGRATION_RE}
    out = {k: v if INTEGRATION_RE[k].match(v) else "" for k, v in out.items()}
    img = str(raw.get("og_image") or "")[:500]
    out["og_image"] = img if MEDIA_RE.match(img) else safe_url(img)
    out["noindex"] = bool(raw.get("noindex"))
    out["keywords"] = {lg: str((raw.get("keywords") or {}).get(lg) or "")[:200] for lg in LANGS}
    return out


def needs_scripts(draft: dict) -> bool:
    i = draft.get("integrations") or {}
    return bool(i.get("ga4") or i.get("adsense"))


def site_csp(draft: dict, nonce: str) -> str:
    """No scripts at all unless the owner turned on Analytics or AdSense; then only Google's, and inline code by nonce."""
    if not needs_scripts(draft):
        return ("default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; "
                "frame-ancestors 'none'")
    g = "https://www.googletagmanager.com https://*.google-analytics.com https://pagead2.googlesyndication.com https://*.googlesyndication.com " \
        "https://*.doubleclick.net https://*.google.com https://*.gstatic.com https://*.adtrafficquality.google"
    return (f"default-src 'none'; script-src 'nonce-{nonce}' {g}; img-src https: data:; style-src 'unsafe-inline'; connect-src https:; "
            f"frame-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def _head_extra(draft: dict, lang: str, base: str, nonce: str, media) -> str:
    i = draft.get("integrations") or {}
    out = []
    for key, name in (("google_verify", "google-site-verification"), ("bing_verify", "msvalidate.01"), ("yandex_verify", "yandex-verification")):
        if i.get(key):
            out.append(f'<meta name="{name}" content="{e(i[key])}">')
    if i.get("noindex"):
        out.append('<meta name="robots" content="noindex, nofollow">')
    if (i.get("keywords") or {}).get(lang):
        out.append(f'<meta name="keywords" content="{e(i["keywords"][lang])}">')
    img = media_url(i.get("og_image"), lambda m: f"{base}/media/{m}") if i.get("og_image") else ""
    if img:
        out.append(f'<meta property="og:image" content="{e(img)}"><meta name="twitter:card" content="summary_large_image">')
    out.append(f'<meta property="og:locale" content="{lang}"><meta property="og:url" content="{base}/{lang}/">')
    if needs_scripts(draft) and nonce:
        # Google Consent Mode: nothing is stored until the visitor agrees in the banner
        out.append(f"""<script nonce="{nonce}">window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}
gtag('consent','default',{{ad_storage:'denied',analytics_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'}});
try{{if(localStorage.getItem('yanos-consent')==='yes')gtag('consent','update',{{ad_storage:'granted',analytics_storage:'granted',ad_user_data:'granted',ad_personalization:'granted'}});}}catch(e){{}}</script>""")
        if i.get("ga4"):
            out.append(f'<script async nonce="{nonce}" src="https://www.googletagmanager.com/gtag/js?id={i["ga4"]}"></script>'
                       f'<script nonce="{nonce}">gtag(\'js\',new Date());gtag(\'config\',\'{i["ga4"]}\');</script>')
        if i.get("adsense"):
            out.append(f'<script async nonce="{nonce}" src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={i["adsense"]}" crossorigin="anonymous"></script>')
    return "".join(out)


def _consent(draft: dict, lang: str, nonce: str) -> str:
    if not (needs_scripts(draft) and nonce):
        return ""
    u = CONSENT.get(lang, CONSENT["en"])
    return (f'<div id="cc" class="cc" hidden><span>{u[0]}</span><button data-cc="no">{u[1]}</button><button data-cc="yes" class="on">{u[2]}</button></div>'
            f"""<script nonce="{nonce}">(function(){{var b=document.getElementById('cc'),v=null;try{{v=localStorage.getItem('yanos-consent');}}catch(e){{}}
if(!v)b.hidden=false;b.addEventListener('click',function(e){{var k=e.target.getAttribute('data-cc');if(!k)return;try{{localStorage.setItem('yanos-consent',k);}}catch(x){{}}
if(k==='yes')gtag('consent','update',{{ad_storage:'granted',analytics_storage:'granted',ad_user_data:'granted',ad_personalization:'granted'}});b.hidden=true;}});
document.querySelectorAll('ins.adsbygoogle').forEach(function(){{(window.adsbygoogle=window.adsbygoogle||[]).push({{}});}});}})();</script>""")


CONSENT = {
    "en": ("This site uses cookies for statistics and ads.", "Only needed", "Accept"),
    "pl": ("Ta strona używa plików cookie do statystyk i reklam.", "Tylko niezbędne", "Akceptuję"),
    "ru": ("Сайт использует cookie для статистики и рекламы.", "Только нужные", "Принять"),
    "uk": ("Сайт використовує cookie для статистики й реклами.", "Лише потрібні", "Прийняти"),
}


def ads_txt(draft: dict) -> str | None:
    pub = (draft.get("integrations") or {}).get("adsense", "")
    return f"google.com, {pub.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n" if pub else None


def seo_report(draft: dict, lang: str) -> list[tuple[str, str]]:
    """Tips for the SEO tab: (level, code) — ok / warn / bad."""
    out = []
    title = (draft["seo"]["title"].get(lang) or "").strip()
    desc = (draft["seo"]["description"].get(lang) or "").strip()
    out.append(("ok" if 15 <= len(title) <= 60 else "warn", "title_len"))
    out.append(("ok" if 70 <= len(desc) <= 160 else "warn" if desc else "bad", "desc_len"))
    out.append(("ok" if (draft.get("integrations") or {}).get("og_image") else "warn", "og_image"))
    out.append(("ok" if (draft.get("integrations") or {}).get("google_verify") else "warn", "search_console"))
    blocks = [b for b in draft["blocks"] if not b["hidden"]]
    out.append(("ok" if len(blocks) >= 4 else "warn", "content"))
    if (draft.get("integrations") or {}).get("noindex"):
        out.append(("bad", "noindex"))
    return out


def safe_url(url: str) -> str:
    url = url.strip()
    if not url or url.startswith("#") or url.startswith("/"):
        return url
    if re.match(r"^(https?:|mailto:|tel:)", url, re.I):
        return url
    if re.match(r"^[\w.-]+\.[a-z]{2,}(/|$)", url, re.I):
        return "https://" + url
    return ""


# --- rendering -----------------------------------------------------------------------
def e(v) -> str:
    return html.escape(str(v or ""), quote=True)


def rich(text: str) -> str:
    """Tiny safe markup: blank line = paragraph, '- ' = list, **bold**, [label](url)."""
    out = []
    for para in re.split(r"\n\s*\n", str(text or "").strip()):
        if not para.strip():
            continue
        lines = para.split("\n")
        if all(l.strip().startswith("- ") for l in lines if l.strip()):
            out.append("<ul>" + "".join(f"<li>{_inline(l.strip()[2:])}</li>" for l in lines if l.strip()) + "</ul>")
        elif para.strip():
            out.append("<p>" + "<br>".join(_inline(l) for l in lines) + "</p>")
    return "".join(out)


def _inline(text: str) -> str:
    t = e(text)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)

    def link(m):
        url = safe_url(html.unescape(m.group(2)))
        return f'<a href="{e(url)}" rel="noopener">{m.group(1)}</a>' if url else m.group(1)
    return re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, t)


UI = {
    "en": {"blog": "Blog", "back": "Back", "read": "Read", "made": "Made with", "posts_none": "No posts yet."},
    "pl": {"blog": "Blog", "back": "Wstecz", "read": "Czytaj", "made": "Zrobione w", "posts_none": "Brak wpisów."},
    "ru": {"blog": "Блог", "back": "Назад", "read": "Читать", "made": "Сделано в", "posts_none": "Пока нет записей."},
    "uk": {"blog": "Блог", "back": "Назад", "read": "Читати", "made": "Зроблено в", "posts_none": "Поки немає записів."},
}


def pick_lang(draft: dict, path_lang: str | None, accept: str | None) -> str:
    if path_lang in draft["langs"]:
        return path_lang
    guess = from_accept_language(accept)
    return guess if guess in draft["langs"] else draft["default_lang"]


def block_data(b: dict, lang: str, default: str) -> dict:
    return b["data"].get(lang) or b["data"].get(default) or next(iter(b["data"].values()), {})


def ai_text(draft: dict, lang: str) -> str:
    return "\n\n".join(block_data(b, lang, draft["default_lang"]).get("text", "")
                       for b in draft["blocks"] if b["type"] == "ai").strip()


def _css(theme: dict) -> str:
    theme = {**THEMES, **theme}
    font, width, radius = FONTS.get(theme["font"], FONTS["system"]), WIDTHS.get(theme["width"], 880), int(theme["radius"])
    dark = "--bg:#0f1012;--card:#18191c;--soft:#202126;--text:#f1f1f3;--muted:#a3a3ad;--line:#2a2b30;"
    light = "--bg:#f6f6f8;--card:#ffffff;--soft:#efeff3;--text:#121216;--muted:#5f5f6b;--line:#e6e6ea;"
    if theme["mode"] == "dark":
        scheme = f":root{{{dark}}}"
    elif theme["mode"] == "light":
        scheme = f":root{{{light}}}"
    else:
        scheme = f":root{{{light}}}@media (prefers-color-scheme: dark){{:root{{{dark}}}}}"
    flat = theme["look"] == "flat"
    return scheme + f""":root{{--accent:{theme['accent']};--font:{font};--r:{radius}px;--w:{width}px}}
*{{box-sizing:border-box}}html{{scroll-behavior:smooth}}body{{margin:0;background:var(--bg);color:var(--text);font:17px/1.65 var(--font);-webkit-font-smoothing:antialiased}}
a{{color:var(--accent)}}img{{max-width:100%}}.wrap{{max-width:var(--w);margin:0 auto;padding:0 20px}}
header.top{{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 90%,transparent);border-bottom:1px solid var(--line)}}
header.top .wrap{{display:flex;align-items:center;gap:18px;height:58px}}.brand{{font-weight:700;color:var(--text);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
nav.menu{{flex:1;display:flex;gap:18px;overflow-x:auto;scrollbar-width:none}}nav.menu a{{color:var(--muted);text-decoration:none;font-size:15px;white-space:nowrap}}nav.menu a:hover{{color:var(--text)}}
nav.langs a{{color:var(--muted);text-decoration:none;font-size:13px;margin-left:10px;text-transform:uppercase;font-weight:600}}nav.langs a.on{{color:var(--accent)}}
section{{padding:{'48px 0' if flat else '32px'};margin:{'0' if flat else '20px 0'};{'' if flat else 'background:var(--card);border:1px solid var(--line);border-radius:var(--r);'}}}
{'section+section{border-top:1px solid var(--line)}' if flat else ''}
section.bg-card{{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:32px;margin:20px 0}}
section.bg-plain{{background:none;border:0;padding:36px 0;margin:0}}section.bg-soft{{background:var(--soft);border:0;border-radius:var(--r);padding:32px;margin:20px 0}}
section.bg-accent{{background:var(--accent);color:#fff;border:0;border-radius:var(--r);padding:36px;margin:20px 0}}section.bg-accent a{{color:#fff}}
section.bg-accent .muted,section.bg-accent .meta{{color:rgba(255,255,255,.8)}}section.bg-accent .btn{{background:#fff;color:var(--accent)}}
section.al-center{{text-align:center}}section.al-center .tags,section.al-center .grid{{justify-content:center}}
section h2{{margin:0 0 16px;font-size:26px;line-height:1.2;letter-spacing:-.3px}}.lead{{color:var(--muted);margin:-6px 0 18px}}
.hero{{display:flex;gap:32px;align-items:center;padding:48px 32px}}.hero.center{{flex-direction:column;text-align:center}}
.hero img{{width:150px;height:150px;border-radius:50%;object-fit:cover;flex:none}}
.hero h1{{margin:0;font-size:42px;line-height:1.1;letter-spacing:-.8px}}.hero .headline{{color:var(--accent);font-weight:600;font-size:19px;margin:10px 0}}
section.bg-accent .hero .headline,section.bg-accent.hero .headline{{color:#fff}}
.btn{{display:inline-block;background:var(--accent);color:#fff;padding:12px 22px;border-radius:calc(var(--r) * .7);text-decoration:none;font-weight:600;margin-top:12px}}
.muted{{color:var(--muted)}}.items{{display:grid;gap:16px}}.item{{border-top:1px solid var(--line);padding-top:16px}}.item:first-child{{border:0;padding-top:0}}
.item h3{{margin:0;font-size:18px}}.item .meta{{color:var(--muted);font-size:14px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}}
.card{{border:1px solid var(--line);border-radius:var(--r);padding:20px;text-decoration:none;color:var(--text);display:block;background:var(--card)}}
.card h3{{margin:0 0 6px;font-size:18px}}.card img{{width:100%;border-radius:calc(var(--r) * .6);aspect-ratio:16/9;object-fit:cover;margin-bottom:10px}}
.price{{color:var(--accent);font-weight:700;font-size:24px}}.price small{{font-size:14px;color:var(--muted);font-weight:500}}
.plan ul{{padding-left:18px;margin:12px 0}}.plan{{display:flex;flex-direction:column}}.plan .btn{{margin-top:auto;text-align:center}}
.tags{{display:flex;flex-wrap:wrap;gap:8px}}.tag{{background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent);padding:5px 12px;border-radius:20px;font-size:14px;font-weight:600}}
.stats{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px}}.stat b{{display:block;font-size:38px;line-height:1.1;letter-spacing:-1px;color:var(--accent)}}.stat span{{color:var(--muted)}}
section.bg-accent .stat b{{color:#fff}}
.gallery{{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}}.gallery figure{{margin:0}}.gallery img{{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:calc(var(--r) * .6);display:block}}
.gallery figcaption{{color:var(--muted);font-size:14px;margin-top:6px}}
.quotes{{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}}.quote-card{{border:1px solid var(--line);border-radius:var(--r);padding:20px;background:var(--card)}}
.quote-card p{{margin:0 0 14px}}.who{{display:flex;align-items:center;gap:10px}}.who img{{width:40px;height:40px;border-radius:50%;object-fit:cover}}.who b{{display:block}}
blockquote{{margin:0;font-size:24px;line-height:1.4;font-weight:600;letter-spacing:-.2px}}blockquote+.muted{{margin-top:12px}}
details{{border-top:1px solid var(--line);padding:14px 0}}details:first-of-type{{border:0}}summary{{cursor:pointer;font-weight:600;list-style:none}}summary::after{{content:"+";float:right;color:var(--muted)}}details[open] summary::after{{content:"–"}}
.video{{position:relative;aspect-ratio:16/9;border-radius:var(--r);overflow:hidden;background:#000}}.video iframe{{position:absolute;inset:0;width:100%;height:100%;border:0}}
hr.div{{border:0;border-top:1px solid var(--line);margin:24px 0}}
.contacts a,.contacts div{{display:flex;align-items:center;gap:10px;margin:6px 0}}.contacts svg{{width:18px;height:18px;fill:currentColor;flex:none;opacity:.8}}
footer{{text-align:center;color:var(--muted);font-size:14px;padding:30px 0 40px}}
.post h1{{font-size:34px;margin:0 0 8px;letter-spacing:-.5px}}.post img.cover{{width:100%;border-radius:var(--r);margin:12px 0}}
.ai-only{{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}
@media (max-width:640px){{.hero{{flex-direction:column;text-align:center;padding:32px 20px}}.hero h1{{font-size:32px}}section,section.bg-card,section.bg-soft,section.bg-accent{{padding:22px}}nav.menu{{display:none}}}}"""


def media_url(v: str | None, media) -> str:
    """'media:<id>' -> a URL from `media(id)`; other values are already safe URLs."""
    v = str(v or "")
    return media(v[6:]) if v.startswith("media:") else v


def _img(url: str | None, cls: str = "") -> str:
    return f'<img class="{cls}" src="{e(url)}" alt="" loading="lazy">' if url else ""


ICONS = {"mail": "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z",
         "tg": "M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z",
         "phone": "M6.62 10.79a15.15 15.15 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
         "pin": "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z",
         "link": "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"}


def _ico(name: str) -> str:
    return f'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="{ICONS[name]}"/></svg>'


def video_embed(url: str) -> str:
    """YouTube / Vimeo links -> a privacy-friendly embed URL; anything else is not embedded."""
    m = re.search(r"(?:youtube\.com/(?:watch\?v=|shorts/|embed/)|youtu\.be/)([\w-]{6,20})", url or "")
    if m:
        return f"https://www.youtube-nocookie.com/embed/{m.group(1)}"
    m = re.search(r"vimeo\.com/(\d{5,12})", url or "")
    return f"https://player.vimeo.com/video/{m.group(1)}?dnt=1" if m else ""


def _service(i: dict) -> str:
    price = f'<div class="price">{e(i["price"])}</div>' if i.get("price") else ""
    return f'<div class="card"><h3>{e(i.get("title"))}</h3>{price}{rich(i.get("text"))}</div>'


def _portfolio(i: dict, media) -> str:
    return (f'<a class="card" href="{e(i.get("url") or "#")}" rel="noopener">{_img(media_url(i.get("image"), media))}'
            f'<h3>{e(i.get("title"))}</h3>{rich(i.get("text"))}</a>')


def _block_html(b: dict, d: dict, lang: str, ctx: dict) -> str:
    t, title = b["type"], d.get("title")
    media = ctx["media"]
    st = b.get("style") or {}
    cls = " ".join(x for x in (f"bg-{st['bg']}" if st.get("bg") not in (None, "auto") else "",
                                "al-center" if st.get("align") == "center" else "") if x)
    h2 = f"<h2>{e(title)}</h2>" if title else ""

    def sec(inner: str, extra: str = "", anchor: str | None = None) -> str:
        return f'<section id="{e(anchor or b["id"])}" class="{" ".join(x for x in (extra, cls) if x)}">{inner}</section>'

    items = [i for i in d.get("items", []) if any(str(v).strip() for v in i.values())]
    if t == "hero":
        photo = _img(media_url(d.get("photo"), media))
        cta = f'<a class="btn" href="{e(d["cta_url"])}">{e(d["cta_label"])}</a>' if d.get("cta_label") and d.get("cta_url") else ""
        layout = "hero center" if ctx["theme"].get("hero") == "center" else "hero"
        return sec(f'{photo}<div><h1>{e(d.get("name"))}</h1><div class="headline">{e(d.get("headline"))}</div>{rich(d.get("subtitle"))}{cta}</div>', layout)
    if t in ("about", "text"):
        return sec(f"{h2}{rich(d.get('text'))}") if title or d.get("text") else ""
    if t == "features":
        cards = "".join(f'<div class="card"><h3>{e(i.get("title"))}</h3>{rich(i.get("text"))}</div>' for i in items)
        lead = f'<p class="lead">{e(d.get("subtitle"))}</p>' if d.get("subtitle") else ""
        return sec(f'{h2}{lead}<div class="grid">{cards}</div>') if items else ""
    if t == "stats":
        cells = "".join(f'<div class="stat"><b>{e(i.get("value"))}</b><span>{e(i.get("label"))}</span></div>' for i in items)
        return sec(f'{h2}<div class="stats">{cells}</div>') if items else ""
    if t == "experience":
        rows = "".join(f'<div class="item"><h3>{e(i.get("role"))}</h3><div class="meta">{e(i.get("company"))}'
                       f'{" · " if i.get("company") and i.get("period") else ""}{e(i.get("period"))}</div>{rich(i.get("text"))}</div>' for i in items)
        return sec(f'{h2}<div class="items">{rows}</div>') if items else ""
    if t == "services":
        return sec(f'{h2}<div class="grid">{"".join(_service(i) for i in items)}</div>') if items else ""
    if t == "pricing":
        def plan(i: dict) -> str:
            period = f' <small>/ {e(i["period"])}</small>' if i.get("period") else ""
            feats = "".join(f"<li>{e(x.strip())}</li>" for x in str(i.get("features", "")).split(",") if x.strip())
            btn = f'<a class="btn" href="{e(i["cta_url"])}">{e(i["cta_label"])}</a>' if i.get("cta_label") and i.get("cta_url") else ""
            return f'<div class="card plan"><h3>{e(i.get("name"))}</h3><div class="price">{e(i.get("price"))}{period}</div><ul>{feats}</ul>{btn}</div>'
        return sec(f'{h2}<div class="grid">{"".join(plan(i) for i in items)}</div>') if items else ""
    if t == "portfolio":
        return sec(f'{h2}<div class="grid">{"".join(_portfolio(i, media) for i in items)}</div>') if items else ""
    if t == "gallery":
        cap = lambda i: f'<figcaption>{e(i["caption"])}</figcaption>' if i.get("caption") else ""
        figs = "".join(f'<figure>{_img(media_url(i.get("image"), media))}{cap(i)}</figure>' for i in items if i.get("image"))
        return sec(f'{h2}<div class="gallery">{figs}</div>') if figs else ""
    if t == "testimonials":
        cards = "".join(f'<div class="quote-card">{rich(i.get("quote"))}<div class="who">{_img(media_url(i.get("photo"), media))}'
                        f'<div><b>{e(i.get("author"))}</b><span class="muted">{e(i.get("role"))}</span></div></div></div>' for i in items)
        return sec(f'{h2}<div class="quotes">{cards}</div>') if items else ""
    if t == "faq":
        qa = "".join(f'<details><summary>{e(i.get("q"))}</summary>{rich(i.get("a"))}</details>' for i in items if i.get("q"))
        return sec(f'{h2}{qa}') if qa else ""
    if t == "quote":
        who = f'<div class="muted">— {e(d["author"])}</div>' if d.get("author") else ""
        return sec(f'<blockquote>{e(d.get("text"))}</blockquote>{who}') if d.get("text") else ""
    if t == "video":
        src = video_embed(d.get("url", ""))
        return sec(f'{h2}<div class="video"><iframe src="{e(src)}" title="video" allow="encrypted-media; picture-in-picture; fullscreen" loading="lazy"></iframe></div>') if src else ""
    if t == "cta":
        btn = f'<a class="btn" href="{e(d["cta_url"])}">{e(d["cta_label"])}</a>' if d.get("cta_label") and d.get("cta_url") else ""
        return sec(f'{h2}{rich(d.get("text"))}{btn}') if title or btn else ""
    if t == "divider":
        return '<hr class="div">'
    if t == "skills":
        tags = "".join(f'<span class="tag">{e(x.strip())}</span>' for x in str(d.get("tags", "")).split(",") if x.strip())
        return sec(f'{h2}<div class="tags">{tags}</div>') if tags else ""
    if t == "links":
        rows = "".join(f'<a href="{e(i.get("url"))}" rel="noopener">{_ico("link")}{e(i.get("label") or i.get("url"))}</a>' for i in items if i.get("url"))
        return sec(f'{h2}{rows}', "contacts") if rows else ""
    if t == "blog":
        posts = ctx["posts"][: max(1, min(int(d.get("count") or 3), 20))]
        if not posts:
            return ""
        rows = "".join(f'<div class="item"><h3><a href="/{lang}/blog/{e(p["slug"])}">{e(p["title"])}</a></h3>'
                       f'<div class="meta">{e(p["date"])}</div></div>' for p in posts)
        return sec(f'{h2}<div class="items">{rows}</div>')
    if t == "contacts":
        rows = []
        if d.get("email"):
            rows.append(f'<a href="mailto:{e(d["email"])}">{_ico("mail")}{e(d["email"])}</a>')
        if d.get("telegram"):
            tg = d["telegram"].lstrip("@")
            rows.append(f'<a href="https://t.me/{e(tg)}" rel="noopener">{_ico("tg")}@{e(tg)}</a>')
        if d.get("phone"):
            rows.append(f'<a href="tel:{e(re.sub(r"[^0-9+]", "", d["phone"]))}">{_ico("phone")}{e(d["phone"])}</a>')
        if d.get("location"):
            rows.append(f'<div class="muted">{_ico("pin")}{e(d["location"])}</div>')
        rows += [f'<a href="{e(i["url"])}" rel="noopener">{_ico("link")}{e(i.get("label") or i["url"])}</a>' for i in items if i.get("url")]
        return sec(f'{h2}{"".join(rows)}', "contacts", "contacts") if rows else ""
    if t == "yanos":
        feats = "".join(f'<span class="tag">{e(x.strip())}</span>' for x in str(d.get("features", "")).split(",") if x.strip())
        bot = f'<a class="btn" href="https://t.me/{e(ctx["bot"])}" rel="noopener">@{e(ctx["bot"])}</a>' if ctx.get("bot") else ""
        return sec(f'{h2}{rich(d.get("text"))}<div class="tags">{feats}</div>{bot}')
    if t == "ad":                                          # an AdSense unit: shown only when the publisher id is set
        slot = re.sub(r"\D", "", d.get("slot") or "")[:20]
        if not (ctx.get("adsense") and slot):
            return ""
        return (f'<div class="ad"><ins class="adsbygoogle" style="display:block" data-ad-client="{e(ctx["adsense"])}" data-ad-slot="{slot}" '
                f'data-ad-format="auto" data-full-width-responsive="true"></ins></div>')
    if t == "ai":
        return f'<div class="ai-only">{e(d.get("text"))}</div>' if ctx.get("ai_inline") else ""
    return ""


def _page(draft: dict, lang: str, base: str, path_tail: str, title: str, description: str, body: str,
          jsonld: dict | None, menu: str = "", nonce: str = "", media=None) -> str:
    alts = "".join(f'<link rel="alternate" hreflang="{lg}" href="{base}/{lg}/{path_tail}">' for lg in draft["langs"])
    langs = "".join(f'<a href="/{lg}/{path_tail}" class="{"on" if lg == lang else ""}" title="{NAMES[lg]}">{lg}</a>'
                    for lg in draft["langs"]) if len(draft["langs"]) > 1 else ""
    ld_json = json.dumps(jsonld, ensure_ascii=False).replace("<", "\\u003c")  # nothing can close the <script>
    ld = f'<script type="application/ld+json">{ld_json}</script>' if jsonld else ""
    brand = draft["seo"]["title"].get(lang) or draft["seo"]["title"].get(draft["default_lang"]) or ""
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{e(title)}</title>
<meta name="description" content="{e(description)}"><link rel="canonical" href="{base}/{lang}/{path_tail}">{alts}
<meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(description)}">
<meta property="og:type" content="website">{_head_extra(draft, lang, base, nonce, media)}<style>{_css(draft["theme"])}{CC_CSS}</style>{ld}</head>
<body><header class="top"><div class="wrap"><a class="brand" href="/{lang}/">{e(brand)}</a><nav class="menu">{menu}</nav><nav class="langs">{langs}</nav></div></header>
<main class="wrap">{body}</main><footer>{UI[lang]["made"]} <a href="/{lang}/">YanOS</a></footer>{_consent(draft, lang, nonce)}</body></html>"""


CC_CSS = (".cc{position:fixed;left:12px;right:12px;bottom:12px;z-index:9;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 14px;"
          "border-radius:14px;background:#1d1d22;color:#fff;font-size:14px;box-shadow:0 8px 30px rgba(0,0,0,.25)}.cc span{flex:1;min-width:200px}"
          ".cc button{border:0;border-radius:10px;padding:8px 12px;background:#33343b;color:#fff;font:inherit;cursor:pointer}.cc button.on{background:#2f6fed}"
          ".cc[hidden]{display:none}.ad{margin:18px 0;min-height:90px;text-align:center}")


def public_media(mid: str) -> str:
    return f"/media/{mid}"


def render_home(draft: dict, lang: str, base: str, posts: list[dict], bot: str, media=public_media, nonce: str = "") -> str:
    theme = {**THEMES, **draft.get("theme", {})}
    ctx = {"posts": posts, "bot": bot, "ai_inline": draft.get("ai_inline"), "media": media, "theme": theme,
           "adsense": (draft.get("integrations") or {}).get("adsense", "")}
    body = "".join(_block_html(b, block_data(b, lang, draft["default_lang"]), lang, ctx)
                   for b in draft["blocks"] if not b["hidden"])
    hero = next((block_data(b, lang, draft["default_lang"]) for b in draft["blocks"] if b["type"] == "hero"), {})
    title = draft["seo"]["title"].get(lang) or hero.get("name") or ""
    desc = draft["seo"]["description"].get(lang) or hero.get("headline") or ""
    same_as = [i["url"] for b in draft["blocks"] if b["type"] in ("contacts", "links")
               for i in block_data(b, lang, draft["default_lang"]).get("items", []) if i.get("url", "").startswith("http")]
    photo = media_url(hero.get("photo"), lambda m: f"{base}/media/{m}") or None
    jsonld = {"@context": "https://schema.org", "@type": "Person", "name": hero.get("name") or title, "url": f"{base}/{lang}/",
              "jobTitle": hero.get("headline") or None, "description": ai_text(draft, lang) or desc or None,
              "image": photo, "sameAs": same_as or None}
    menu = ""
    if theme.get("nav"):
        links = [(b["id"] if b["type"] != "contacts" else "contacts", block_data(b, lang, draft["default_lang"]).get("title"))
                 for b in draft["blocks"] if not b["hidden"] and b["type"] not in ("hero", "ai", "divider", "quote")]
        menu = "".join(f'<a href="#{e(i)}">{e(t)}</a>' for i, t in links if t)[:4000]
    return _page(draft, lang, base, "", title, desc, body, {k: v for k, v in jsonld.items() if v}, menu, nonce, media)


def render_post(draft: dict, lang: str, base: str, post: dict, media=public_media, nonce: str = "") -> str:
    body = (f'<section class="post"><a href="/{lang}/">← {UI[lang]["back"]}</a><h1>{e(post["title"])}</h1>'
            f'<div class="muted">{e(post["date"])}</div>'
            f'{_img(media_url(post.get("cover"), media), "cover")}'
            f'{rich(post["body"])}</section>')
    jsonld = {"@context": "https://schema.org", "@type": "BlogPosting", "headline": post["title"],
              "datePublished": post["date"], "url": f"{base}/{lang}/blog/{post['slug']}"}
    return _page(draft, lang, base, f"blog/{post['slug']}", post["title"], post["body"][:160], body, jsonld, "", nonce, media)


def post_view(row: dict, lang: str, default: str) -> dict:
    data = json.loads(row["data"])
    pick = lambda k: (data.get(k) or {}).get(lang) or (data.get(k) or {}).get(default) or ""
    ts = row.get("published_at") or row["created_at"]
    return {"id": row["id"], "slug": row["slug"], "title": pick("title"), "body": pick("body"), "cover": data.get("cover", ""),
            "date": dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%d")}


def llms_txt(draft: dict, base: str, posts_by_lang: dict[str, list[dict]]) -> str:
    out = []
    for lg in draft["langs"]:
        hero = next((block_data(b, lg, draft["default_lang"]) for b in draft["blocks"] if b["type"] == "hero"), {})
        out.append(f"# {hero.get('name') or draft['seo']['title'].get(lg, '')} ({NAMES[lg]})")
        if hero.get("headline"):
            out.append(f"> {hero['headline']}")
        text = ai_text(draft, lg)
        if text:
            out.append(text)
        out.append(f"\n- Site: {base}/{lg}/")
        for p in posts_by_lang.get(lg, [])[:20]:
            out.append(f"- [{p['title']}]({base}/{lg}/blog/{p['slug']})")
        out.append("")
    return "\n".join(out)


def sitemap(draft: dict, base: str, posts: list[dict]) -> str:
    urls = [f"{base}/{lg}/" for lg in draft["langs"]] + [f"{base}/{lg}/blog/{p['slug']}" for lg in draft["langs"] for p in posts]
    return ('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            + "".join(f"<url><loc>{e(u)}</loc></url>" for u in urls) + "</urlset>")


def visitor_hash(master: bytes, day: str, ip: str, ua: str) -> str:
    salt = hmac.new(master, f"analytics:{day}".encode(), hashlib.sha256).digest()
    return hashlib.sha256(salt + ip.encode() + ua.encode()).hexdigest()[:16]


def ref_host(referer: str | None, own_host: str) -> str:
    host = (urlparse(referer or "").hostname or "").lower()
    return "" if not host or host == own_host else host[:100]
