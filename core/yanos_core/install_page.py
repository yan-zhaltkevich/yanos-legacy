"""Public page https://<launcher>/install: how to use YanOS in Telegram, in a browser, and as an app on Android / iPhone.
No sign-in needed. Language from ?lang= or the browser."""
from __future__ import annotations

import html

from . import i18n

T = {
    "title": ("Install YanOS", "Instalacja YanOS", "Установка YanOS", "Встановлення YanOS"),
    "lead": ("YanOS works in Telegram and in any browser — one account, the same data everywhere. Choose how you want to use it.",
             "YanOS działa w Telegramie i w każdej przeglądarce — jedno konto, te same dane wszędzie. Wybierz, jak chcesz z niego korzystać.",
             "YanOS работает в Telegram и в любом браузере — один аккаунт, одни данные везде. Выберите, как удобнее.",
             "YanOS працює в Telegram і в будь-якому браузері — один акаунт, ті самі дані всюди. Оберіть, як зручніше."),
    "first": ("First time? Get access", "Pierwszy raz? Uzyskaj dostęp", "Впервые? Получите доступ", "Вперше? Отримайте доступ"),
    "first_1": ("Open the bot {bot} in Telegram and press Start.", "Otwórz bota {bot} w Telegramie i naciśnij Start.", "Откройте бота {bot} в Telegram и нажмите «Старт».", "Відкрийте бота {bot} у Telegram і натисніть «Старт»."),
    "first_2": ("YanOS is private: the administrator approves new people. The bot writes to you when you are in.", "YanOS jest prywatny: administrator zatwierdza nowe osoby. Bot napisze, gdy dostaniesz dostęp.", "YanOS закрытый: новых людей одобряет администратор. Бот напишет, когда доступ откроется.", "YanOS закритий: нових людей схвалює адміністратор. Бот напише, коли доступ відкриється."),
    "tg": ("In Telegram", "W Telegramie", "В Telegram", "У Telegram"),
    "tg_1": ("Open the chat with {bot} and press the YanOS button next to the message field.", "Otwórz czat z {bot} i naciśnij przycisk YanOS obok pola wiadomości.", "Откройте чат с {bot} и нажмите кнопку YanOS рядом с полем ввода.", "Відкрийте чат із {bot} і натисніть кнопку YanOS поруч із полем введення."),
    "tg_2": ("To start it like an app: in YanOS open Settings → Add to home screen (Telegram on a phone).", "Aby uruchamiać jak aplikację: w YanOS otwórz Ustawienia → Dodaj do ekranu głównego (Telegram na telefonie).", "Чтобы запускать как приложение: в YanOS откройте Настройки → «На главный экран» (Telegram на телефоне).", "Щоб запускати як застосунок: у YanOS відкрийте Налаштування → «На головний екран» (Telegram на телефоні)."),
    "web": ("On a computer", "Na komputerze", "На компьютере", "На комп'ютері"),
    "web_1": ("Open {url} in Chrome, Edge, Safari or Firefox.", "Otwórz {url} w Chrome, Edge, Safari lub Firefox.", "Откройте {url} в Chrome, Edge, Safari или Firefox.", "Відкрийте {url} у Chrome, Edge, Safari чи Firefox."),
    "web_2": ("Press Sign in with Telegram and confirm in the bot — the code on the screen and in the bot must match.", "Naciśnij Zaloguj przez Telegram i potwierdź w bocie — kod na ekranie i w bocie musi się zgadzać.", "Нажмите «Войти через Telegram» и подтвердите вход в боте — код на экране и в боте должен совпасть.", "Натисніть «Увійти через Telegram» і підтвердьте вхід у боті — код на екрані й у боті має збігатися."),
    "web_3": ("Chrome and Edge can install it as an app: the install icon at the right of the address bar → Install.", "Chrome i Edge mogą zainstalować go jako aplikację: ikona instalacji po prawej stronie paska adresu → Zainstaluj.", "Chrome и Edge умеют ставить его как приложение: значок установки справа в адресной строке → «Установить».", "Chrome і Edge вміють ставити його як застосунок: значок встановлення праворуч в адресному рядку → «Встановити»."),
    "android": ("Android", "Android", "Android", "Android"),
    "android_1": ("Open {url} in Chrome and sign in with Telegram.", "Otwórz {url} w Chrome i zaloguj się przez Telegram.", "Откройте {url} в Chrome и войдите через Telegram.", "Відкрийте {url} у Chrome і увійдіть через Telegram."),
    "android_2": ("Menu ⋮ → Install app (or Add to home screen).", "Menu ⋮ → Zainstaluj aplikację (lub Dodaj do ekranu głównego).", "Меню ⋮ → «Установить приложение» (или «Добавить на главный экран»).", "Меню ⋮ → «Встановити застосунок» (або «Додати на головний екран»)."),
    "android_3": ("YanOS gets its own icon and opens full screen, without the browser bar.", "YanOS dostaje własną ikonę i otwiera się na pełnym ekranie, bez paska przeglądarki.", "У YanOS появится своя иконка, он откроется на весь экран, без панели браузера.", "У YanOS з'явиться своя іконка, він відкриється на весь екран, без панелі браузера."),
    "ios": ("iPhone and iPad", "iPhone i iPad", "iPhone и iPad", "iPhone та iPad"),
    "ios_1": ("Open {url} in Safari (not inside Telegram) and sign in with Telegram.", "Otwórz {url} w Safari (nie w Telegramie) i zaloguj się przez Telegram.", "Откройте {url} в Safari (не внутри Telegram) и войдите через Telegram.", "Відкрийте {url} у Safari (не всередині Telegram) і увійдіть через Telegram."),
    "ios_2": ("Tap Share (the square with an arrow) → Add to Home Screen → Add.", "Stuknij Udostępnij (kwadrat ze strzałką) → Do ekranu początkowego → Dodaj.", "Нажмите «Поделиться» (квадрат со стрелкой) → «На экран „Домой“» → «Добавить».", "Натисніть «Поділитися» (квадрат зі стрілкою) → «На початковий екран» → «Додати»."),
    "ios_3": ("Start YanOS from the new icon: it opens full screen like an app. The first time sign in once more — the app keeps its own login.", "Uruchamiaj YanOS z nowej ikony: otwiera się na pełnym ekranie jak aplikacja. Za pierwszym razem zaloguj się jeszcze raz — aplikacja ma własne logowanie.", "Запускайте YanOS с новой иконки: он откроется на весь экран, как приложение. В первый раз войдите ещё раз — у приложения свой вход.", "Запускайте YanOS з нової іконки: він відкриється на весь екран, як застосунок. Уперше увійдіть ще раз — у застосунку свій вхід."),
    "open": ("Open YanOS", "Otwórz YanOS", "Открыть YanOS", "Відкрити YanOS"),
    "bot": ("Open the bot", "Otwórz bota", "Открыть бота", "Відкрити бота"),
}
LANGS = ("en", "pl", "ru", "uk")


def page(lang: str, launcher: str, bot: str) -> str:
    li = LANGS.index(lang) if lang in LANGS else 0

    def t(k, **kw):
        s = html.escape(T[k][li])
        for a, b in kw.items():
            s = s.replace("{" + a + "}", b)
        return s
    url, botname = f"https://{launcher}/", f"@{bot}"
    link_url = f'<a href="{url}">{html.escape(launcher)}</a>'
    link_bot = f'<a href="https://t.me/{html.escape(bot)}">{html.escape(botname)}</a>'

    def block(key, n, ico):
        steps = "".join(f"<li>{t(f'{key}_{i}', url=link_url, bot=link_bot)}</li>" for i in range(1, n + 1))
        return f'<section><h2><span class="ico">{ico}</span>{t(key)}</h2><ol>{steps}</ol></section>'
    langs = " · ".join(f'<a href="?lang={c}" class="{"on" if c == LANGS[li] else ""}">{c.upper()}</a>' for c in LANGS)
    return f"""<!doctype html><html lang="{LANGS[li]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{t('title')}</title><link rel="icon" href="/_yanos/logo.svg"><link rel="stylesheet" href="/_yanos/tg.css">
<style>body{{background:var(--bg)}} main{{max-width:720px;margin:0 auto;padding:28px 16px 48px}} header{{display:flex;align-items:center;gap:14px;margin-bottom:8px}}
header img{{width:56px;height:56px;border-radius:14px}} h1{{font-size:28px;margin:0;letter-spacing:-.5px}} .lead{{color:var(--text-2);font-size:16px;margin:8px 0 22px}}
section{{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:16px 18px;margin-bottom:12px}}
h2{{display:flex;align-items:center;gap:10px;font-size:18px;margin:0 0 8px}} .ico{{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--accent-soft);font-size:16px}}
ol{{margin:0;padding-left:22px;display:grid;gap:8px;font-size:15px;line-height:1.5}} a{{color:var(--accent)}} .langs{{float:right;font-size:13px}} .langs a{{text-decoration:none;color:var(--text-3)}} .langs a.on{{color:var(--text);font-weight:700}}
.cta{{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0 0}} .cta a{{text-decoration:none}}</style></head>
<body><main><div class="langs">{langs}</div><header><img src="/_yanos/icon-192.png" alt=""><h1>{t('title')}</h1></header>
<p class="lead">{t('lead')}</p>
{block('first', 2, '1')}{block('tg', 2, '2')}{block('web', 3, '3')}{block('android', 3, '4')}{block('ios', 3, '5')}
<div class="cta"><a class="btn" href="{url}">{t('open')}</a><a class="btn flat" href="https://t.me/{html.escape(bot)}">{t('bot')}</a></div>
</main></body></html>"""


def pick_lang(request) -> str:
    q = request.query_params.get("lang")
    if q in LANGS:
        return q
    return i18n.pick((request.headers.get("accept-language") or "en")[:2])
