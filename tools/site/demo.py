"""YanOS with made-up data, for the screenshots of the public site (site/). Nothing of a real person is in it.

    .venv/bin/python tools/site/demo.py            # http://os.yanos.localhost:7790/  (a fresh demo every start)
    .venv/bin/python tools/site/demo.py --lang en  # the same people and data, in another language

The launcher is the real one; the data is put in through its own API, so the screens are what a person sees.
Open the printed address once: it sets the demo owner's session cookie and goes to the launcher.
"""
import argparse
import datetime as dt
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "core"))

import uvicorn  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402

from yanos_core.app import YanOS  # noqa: E402
from yanos_core.auth import COOKIE  # noqa: E402
from yanos_core.config import Config  # noqa: E402
from yanos_core.security import hash_token, new_token  # noqa: E402

OWNER = 1000001
DOMAIN = "yanos.localhost"
HOST = f"os.{DOMAIN}"
PORT = 7790

TEXT = {
    "ru": {
        "name": ("Анна", "Ковальская"),
        "lists": ["Работа", "Дом", "Путешествие"],
        "tasks": [("Подготовить презентацию для клиента", 0, 1, 0), ("Созвон с командой дизайна", 0, 0, 0),
                  ("Оплатить интернет", 1, 0, 1), ("Купить продукты на неделю", 1, 0, 0),
                  ("Забронировать отель в Кракове", 2, 1, 3), ("Записаться к стоматологу", 1, 0, 2),
                  ("Обновить портфолио", 0, 0, 5), ("Отправить отчёт за октябрь", 0, 1, -1)],
        "books": ["Идеи", "Учёба", "Рецепты"],
        "pages": [("План на ноябрь", "Запустить блог.\nПробежать 10 км.\nПрочитать две книги."),
                  ("Идеи для приложения", "Трекер привычек с напоминаниями в Telegram."),
                  ("Конспект: дизайн-системы", "Токены, компоненты, один акцент цвета.")],
        "events": [("Стендап команды", 0, "10:00"), ("Обед с Марком", 0, "13:30"), ("Йога", 1, "19:00"),
                   ("День рождения мамы", 3, ""), ("Поездка в Краков", 6, "08:15")],
        "accounts": ["Карта", "Наличные", "Накопления"],
        "notes": {"food": "Продукты", "transport": "Такси", "fun": "Кино", "home": "Аренда", "health": "Аптека",
                  "salary": "Зарплата", "shopping": "Кроссовки", "bills": "Телефон"},
    },
    "en": {
        "name": ("Anna", "Kowalska"),
        "lists": ["Work", "Home", "Trip"],
        "tasks": [("Prepare the client presentation", 0, 1, 0), ("Call with the design team", 0, 0, 0),
                  ("Pay the internet bill", 1, 0, 1), ("Groceries for the week", 1, 0, 0),
                  ("Book a hotel in Kraków", 2, 1, 3), ("Dentist appointment", 1, 0, 2),
                  ("Update the portfolio", 0, 0, 5), ("Send the October report", 0, 1, -1)],
        "books": ["Ideas", "Study", "Recipes"],
        "pages": [("November plan", "Launch the blog.\nRun 10 km.\nRead two books."),
                  ("App ideas", "A habit tracker with Telegram reminders."),
                  ("Notes: design systems", "Tokens, components, one accent colour.")],
        "events": [("Team stand-up", 0, "10:00"), ("Lunch with Mark", 0, "13:30"), ("Yoga", 1, "19:00"),
                   ("Mum's birthday", 3, ""), ("Trip to Kraków", 6, "08:15")],
        "accounts": ["Card", "Cash", "Savings"],
        "notes": {"food": "Groceries", "transport": "Taxi", "fun": "Cinema", "home": "Rent", "health": "Pharmacy",
                  "salary": "Salary", "shopping": "Sneakers", "bills": "Phone"},
    },
}
TEXT["pl"] = {
    "name": ("Anna", "Kowalska"),
    "lists": ["Praca", "Dom", "Podróż"],
    "tasks": [("Przygotować prezentację dla klienta", 0, 1, 0), ("Rozmowa z zespołem projektowym", 0, 0, 0),
              ("Zapłacić za internet", 1, 0, 1), ("Zakupy na tydzień", 1, 0, 0),
              ("Zarezerwować hotel w Krakowie", 2, 1, 3), ("Wizyta u dentysty", 1, 0, 2),
              ("Zaktualizować portfolio", 0, 0, 5), ("Wysłać raport za październik", 0, 1, -1)],
    "books": ["Pomysły", "Nauka", "Przepisy"],
    "pages": [("Plan na listopad", "Uruchomić bloga.\nPrzebiec 10 km.\nPrzeczytać dwie książki."),
              ("Pomysły na aplikację", "Tracker nawyków z przypomnieniami w Telegramie."),
              ("Notatki: systemy projektowe", "Tokeny, komponenty, jeden kolor akcentu.")],
    "events": [("Stand-up zespołu", 0, "10:00"), ("Lunch z Markiem", 0, "13:30"), ("Joga", 1, "19:00"),
               ("Urodziny mamy", 3, ""), ("Wyjazd do Krakowa", 6, "08:15")],
    "accounts": ["Karta", "Gotówka", "Oszczędności"],
    "notes": {"food": "Zakupy", "transport": "Taksówka", "fun": "Kino", "home": "Czynsz", "health": "Apteka",
              "salary": "Pensja", "shopping": "Buty", "bills": "Telefon"},
}
TEXT["uk"] = {
    "name": ("Анна", "Ковальська"),
    "lists": ["Робота", "Дім", "Подорож"],
    "tasks": [("Підготувати презентацію для клієнта", 0, 1, 0), ("Дзвінок із командою дизайну", 0, 0, 0),
              ("Оплатити інтернет", 1, 0, 1), ("Купити продукти на тиждень", 1, 0, 0),
              ("Забронювати готель у Кракові", 2, 1, 3), ("Записатися до стоматолога", 1, 0, 2),
              ("Оновити портфоліо", 0, 0, 5), ("Надіслати звіт за жовтень", 0, 1, -1)],
    "books": ["Ідеї", "Навчання", "Рецепти"],
    "pages": [("План на листопад", "Запустити блог.\nПробігти 10 км.\nПрочитати дві книжки."),
              ("Ідеї для застосунку", "Трекер звичок із нагадуваннями в Telegram."),
              ("Конспект: дизайн-системи", "Токени, компоненти, один колір акценту.")],
    "events": [("Стендап команди", 0, "10:00"), ("Обід з Марком", 0, "13:30"), ("Йога", 1, "19:00"),
               ("День народження мами", 3, ""), ("Поїздка до Кракова", 6, "08:15")],
    "accounts": ["Картка", "Готівка", "Заощадження"],
    "notes": {"food": "Продукти", "transport": "Таксі", "fun": "Кіно", "home": "Оренда", "health": "Аптека",
              "salary": "Зарплата", "shopping": "Кросівки", "bills": "Телефон"},
}


def seed(app: YanOS, lang: str) -> str:
    t = TEXT[lang]
    first, last = t["name"]
    app.db.touch_user({"id": OWNER, "first_name": first, "last_name": last, "username": "anna", "language_code": lang},
                      status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), OWNER, HOST, 30 * 86400)
    c = TestClient(app, base_url=f"https://{HOST}", cookies={COOKIE: token})
    h = {"x-yanos": "1"}

    def post(path, body):
        r = c.post(path, json=body, headers=h)
        r.raise_for_status()
        return r.json()

    c.put("/api/me", json={"lang_pref": lang, "nickname": first}, headers=h)
    c.get("/api/apps")                                   # the first visit installs the default apps
    today = dt.date.today()
    day = lambda n: (today + dt.timedelta(days=n)).isoformat()  # noqa: E731

    lists = [post("/api/docs/todo/lists", {"name": n, "color": i})["id"] for i, n in enumerate(t["lists"])]
    for title, li, prio, due in t["tasks"]:
        post("/api/docs/todo/tasks", {"title": title, "due": day(due), "priority": prio, "list": lists[li],
                                      "done": False, "subtasks": []})
    post("/api/docs/todo/tasks", {"title": t["tasks"][1][0] + " ✓", "due": day(-1), "priority": 0, "list": lists[0],
                                  "done": True, "done_at": int(dt.datetime.now().timestamp()) - 7200, "subtasks": []})

    books = [post("/api/docs/notes/notebooks", {"name": n, "color": i})["id"] for i, n in enumerate(t["books"])]
    for i, (title, body) in enumerate(t["pages"]):
        post("/api/docs/notes/pages", {"notebook": books[min(i, 1)], "title": title, "body": body, "pinned": i == 0})

    for title, d, time in t["events"]:
        post("/api/docs/calendar/events", {"title": title, "date": day(d), "time": time, "end": "", "notes": "",
                                           "location": "", "repeat": "", "color": ""})

    accs = [post("/api/docs/finance/accounts", {"name": n, "start": s, "color": i, "currency": "PLN"})["id"]
            for i, (n, s) in enumerate(zip(t["accounts"], (2400, 300, 12000)))]
    spend = [("food", 186.4, 0), ("transport", 32, 1), ("fun", 54, 2), ("home", 2600, 4), ("health", 41.9, 5),
             ("shopping", 389, 7), ("bills", 60, 9), ("food", 143.2, 10), ("food", 98.7, 15), ("transport", 27, 18)]
    for cat, amount, ago in spend:
        post("/api/docs/finance/tx", {"type": "expense", "amount": amount, "category": cat, "account": accs[0],
                                      "to": "", "date": day(-ago), "note": t["notes"][cat]})
    post("/api/docs/finance/tx", {"type": "income", "amount": 9800, "category": "salary", "account": accs[0], "to": "",
                                  "date": day(-3), "note": t["notes"]["salary"]})
    c.put("/api/games/me", json={"nick": first}, headers=h)
    for game, board, score, level in (("match3", "main", 18450, 12), ("spider", "1", 742, 0), ("spider", "2", 615, 0)):
        c.post(f"/api/games/{game}/score", json={"board": board, "score": score, "level": level}, headers=h)
    return token


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", default="ru", choices=sorted(TEXT))
    args = ap.parse_args()
    tmp = Path(tempfile.mkdtemp(prefix="yanos-demo-"))
    (tmp / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain=DOMAIN, admin_host=f"yanos-demo.{DOMAIN}", owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp / "data", projects_file=tmp / "projects.json", projects_root=tmp / "projects",
                 ctl_socket=tmp / "none.sock", releases_file=tmp / "releases.json", background=False,
                 bot_token="123456:DEMO", master_key=b"d" * 32)
    app = YanOS(cfg)
    token = seed(app, args.lang)
    (tmp / "token").write_text(token)
    print(f"demo data in {tmp}\nopen http://{HOST}:{PORT}/ and set the cookie {COOKIE}={token}", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=PORT, ws="wsproto", log_level="warning", proxy_headers=False)


if __name__ == "__main__":
    main()
