// The public site of YanOS: texts in four languages (the browser's by default, the choice remembered), the
// screenshots of that language (shots/<lang>/, made by tools/site/shoot.py), the gallery and the scroll reveal.
(() => {
  const LANGS = ["en", "pl", "ru", "uk"];

  // app names as YanOS itself calls them (core/yanos_core/strings_src.py, app.*.title)
  const APPS = {"en": ["To-do", "Notes", "Calendar", "Finance", "Nutrition", "Sport", "Mail", "Messages", "Drive", "Music", "Books", "Gallery", "Video", "Links", "Work", "My company", "My site", "Assistant", "AI keys", "Game Center", "Spider Solitaire", "Gems", "Jani in the Magic Forest", "Blockpost", "Shadow Duel", "Realms", "Browser", "Drive+"], "pl": ["Zadania", "Notatki", "Kalendarz", "Finanse", "Odżywianie", "Sport", "Poczta", "Wiadomości", "Dysk", "Muzyka", "Książki", "Galeria", "Wideo", "Linki", "Praca", "Moja firma", "Moja strona", "Asystent", "Klucze AI", "Centrum gier", "Pasjans Pająk", "Klejnoty", "Jani w Magicznym Lesie", "Blockpost", "Pojedynek cieni", "Królestwa", "Przeglądarka", "Dysk+"], "ru": ["Задачи", "Заметки", "Календарь", "Финансы", "Питание", "Спорт", "Почта", "Сообщения", "Диск", "Музыка", "Книги", "Галерея", "Видео", "Ссылки", "Работа", "Моя фирма", "Мой сайт", "Ассистент", "AI ключи", "Игровой центр", "Пасьянс «Паук»", "Самоцветы", "Яни в магическом лесу", "Блокпост", "Бой теней", "Королевства", "Браузер", "Диск+"], "uk": ["Завдання", "Нотатки", "Календар", "Фінанси", "Харчування", "Спорт", "Пошта", "Повідомлення", "Диск", "Музика", "Книги", "Галерея", "Відео", "Посилання", "Робота", "Моя фірма", "Мій сайт", "Асистент", "AI ключі", "Ігровий центр", "Пасьянс «Павук»", "Самоцвіти", "Яні в чарівному лісі", "Блокпост", "Бій тіней", "Королівства", "Браузер", "Диск+"]};

  // the gallery: screenshot, caption key
  const GALLERY = [["home", "s.home"], ["apps", "s.apps"], ["todo", "s.todo"], ["calendar", "s.calendar"], ["notes", "s.notes"],
                   ["finance", "s.finance"], ["calories", "s.calories"], ["games", "s.games"], ["settings", "s.settings"]];

  const T = {
    ru: {
      "nav.ai": "Ассистент", "nav.install": "Установка", "cta.web": "Открыть на сайте", "hero.hint": "Вход через Telegram в один тап — и на телефоне, и на компьютере.", "clip.tag": "Как это работает", "clip.h": "Пара касаний — и всё под рукой", "clip.s1": "Открываете YanOS — на главной весь день", "clip.s2": "Во второй вкладке — все приложения", "clip.s3": "Календарь: события и задачи вместе", "clip.s4": "Задачи по спискам, срокам и важности", "ai.tag": "AI-ассистент", "ai.h": "Просто напишите, что нужно", "ai.p": "Ассистент видит ваши задачи, календарь, заметки и финансы — и сам делает дело. Пишите обычными словами, как человеку.", "ai.l1": "«Создай задачу купить билеты на завтра»", "ai.l2": "«Что у меня сегодня?»", "ai.l3": "«Сколько я потратил на еду в этом месяце?»", "ai.l4": "«На завтрак съел овсянку с бананом» — и калории посчитаны", "ai.note": "Работает с вашим ключом Gemini, ChatGPT или Claude. Ключ хранится зашифрованным, ассистент делает только то, что разрешено.", "ai.name": "Ассистент", "pwa.title": "Установите как приложение", "pwa.sub": "YanOS — это PWA: ставится на телефон и компьютер без магазинов приложений. Своя иконка, полный экран и уведомления.", "pwa.i1": "Откройте os.example.com в Safari", "pwa.i2": "Нажмите «Поделиться»", "pwa.i3": "Выберите «На экран “Домой”»", "pwa.a1": "Откройте os.example.com в Chrome", "pwa.a2": "Меню ⋮ → «Установить приложение»", "pwa.a3": "Иконка YanOS появится на экране", "pwa.desk": "Компьютер", "pwa.d1": "Откройте os.example.com в Chrome или Edge", "pwa.d2": "Нажмите значок установки в адресной строке", "pwa.d3": "YanOS откроется в своём окне", "end.p": "Откройте бота в Telegram или сайт — вход в один тап. Доступ выдаёт владелец системы.", "foot.built": "Сделано на", "foot.terms": "Условия и приватность", "foot.license": "Лицензия", "foot.third": "Сторонние компоненты",
      title: "YanOS — личная система в Telegram и браузере",
      "nav.products": "Другие продукты", "nav.features": "Возможности", "nav.gallery": "Экраны", "nav.dev": "Разработчикам", "nav.private": "Приватность",
      "cta.open": "Открыть", "cta.tg": "Открыть в Telegram", "cta.more": "Смотреть возможности",
      "hero.h1a": "Вся твоя жизнь\u00a0—", "hero.h1b": "в одной системе",
      "hero.lead": "YanOS — личная операционная система в Telegram и браузере. Задачи, заметки, календарь, финансы, музыка, файлы, игры и ассистент — всё связано и под рукой.",
      "stat.apps": "приложений внутри", "stat.langs": "языка интерфейса", "stat.login": "вход через Telegram", "stat.ads": "рекламы и трекеров",
      "f.title": "Одна система вместо десятка приложений",
      "f.sub": "Каждое приложение знает о других: задачи появляются в календаре, ассистент видит ваши планы, главная собирает день в один экран.",
      "f1.tag": "Главная", "f1.h": "Весь день — на одном экране",
      "f1.p": "События, задачи на сегодня, просроченное и ассистент. Виджеты настраиваются, иконки приложений — во второй вкладке.",
      "f2.tag": "Задачи и календарь", "f2.h": "Планы, которые не теряются",
      "f2.p": "Списки, приоритеты, подзадачи, повторы и напоминания в Telegram. Календарь с месяцем и списком, гости и подписка на календарь в телефоне.",
      "f3.tag": "Финансы и питание", "f3.h": "Деньги и здоровье — под контролем",
      "f3.p": "Счета в разных валютах, категории, план месяца и графики расходов. Калории, белки, жиры, углеводы и вода — за пару касаний.",
      "f4.tag": "Игры", "f4.h": "Игровой центр с рекордами",
      "f4.p": "Пасьянс, три в ряд, RPG и онлайн-игры с друзьями. Один игровой профиль, достижения, таблицы лидеров и уровни.",
      "f5.tag": "На компьютере", "f5.h": "Тот же YanOS — на большом экране",
      "f5.p": "Боковая панель, две колонки и окна вместо листов. Открывается в любом браузере — продолжайте с того места, где остановились на телефоне.",
      "g.title": "И это только начало", "gal.title": "Экраны YanOS",
      "s.home": "Главная", "s.apps": "Приложения", "s.todo": "Задачи", "s.calendar": "Календарь", "s.notes": "Заметки",
      "s.finance": "Финансы", "s.calories": "Питание", "s.games": "Игровой центр", "s.settings": "Оформление",
      "d.title": "Платформа, на которой можно строить",
      "d1.h": "Приложения в ZIP", "d1.p": "Статичный сайт + SDK YanOS: имя игрока, сохранения, рекорды, тема. Отправьте ZIP из YanOS — после проверки оно у всех.",
      "d2.h": "Проекты со своим сервером", "d2.p": "Python или Node в своей песочнице, свой поддомен, вход через YanOS и подписанный заголовок пользователя.",
      "d3.h": "Промт для любого AI", "d3.p": "Готовая инструкция: вставьте её в ChatGPT, Claude или Gemini, опишите идею — получите приложение в стиле YanOS.",
      "p.title": "Ваши данные — у вас",
      "p.l1": "Работает на собственном сервере, а не в чужом облаке.", "p.l2": "Без рекламы, без трекеров, без продажи данных.",
      "p.l3": "Ключи AI шифруются, каждый проект — в своей песочнице.", "p.l4": "Ночные бэкапы и восстановление на новом сервере за 20 минут.",
      "end.title": "Попробуйте YanOS",
      foot: "Сделано с любовью на Raspberry Pi",
    },
    en: {
      "nav.ai": "Assistant", "nav.install": "Install", "cta.web": "Open on the web", "hero.hint": "Sign in with Telegram in one tap — on the phone and on the computer.", "clip.tag": "How it works", "clip.h": "A couple of taps — and it's all there", "clip.s1": "Open YanOS — your whole day on Home", "clip.s2": "All apps live in the second tab", "clip.s3": "Calendar: events and tasks together", "clip.s4": "Tasks by list, due date and importance", "ai.tag": "AI assistant", "ai.h": "Just write what you need", "ai.p": "The assistant sees your tasks, calendar, notes and money — and gets things done. Write in plain words, as to a person.", "ai.l1": "“Create a task to buy tickets for tomorrow”", "ai.l2": "“What do I have today?”", "ai.l3": "“How much did I spend on food this month?”", "ai.l4": "“Had oatmeal with a banana for breakfast” — calories counted", "ai.note": "Works with your own Gemini, ChatGPT or Claude key. The key is stored encrypted; the assistant does only what it's allowed to.", "ai.name": "Assistant", "pwa.title": "Install it as an app", "pwa.sub": "YanOS is a PWA: it installs on your phone and computer without any app store. Its own icon, full screen and notifications.", "pwa.i1": "Open os.example.com in Safari", "pwa.i2": "Tap “Share”", "pwa.i3": "Choose “Add to Home Screen”", "pwa.a1": "Open os.example.com in Chrome", "pwa.a2": "Menu ⋮ → “Install app”", "pwa.a3": "The YanOS icon appears on your screen", "pwa.desk": "Computer", "pwa.d1": "Open os.example.com in Chrome or Edge", "pwa.d2": "Click the install icon in the address bar", "pwa.d3": "YanOS opens in its own window", "end.p": "Open the bot in Telegram or the website — sign in with one tap. Access is granted by the system's owner.", "foot.built": "Built with", "foot.terms": "Terms and privacy", "foot.license": "License", "foot.third": "Third-party software",
      title: "YanOS — your personal system in Telegram and the browser",
      "nav.products": "Other products", "nav.features": "Features", "nav.gallery": "Screens", "nav.dev": "Developers", "nav.private": "Privacy",
      "cta.open": "Open", "cta.tg": "Open in Telegram", "cta.more": "See what it does",
      "hero.h1a": "Your whole life\u00a0—", "hero.h1b": "in one system",
      "hero.lead": "YanOS is a personal operating system in Telegram and the browser. Tasks, notes, calendar, money, music, files, games and an assistant — all connected, always at hand.",
      "stat.apps": "apps inside", "stat.langs": "interface languages", "stat.login": "sign-in with Telegram", "stat.ads": "ads and trackers",
      "f.title": "One system instead of a dozen apps",
      "f.sub": "Every app knows about the others: tasks show up in the calendar, the assistant sees your plans, and Home gathers your day on one screen.",
      "f1.tag": "Home", "f1.h": "Your whole day on one screen",
      "f1.p": "Events, today's tasks, what's overdue and the assistant. Widgets you choose, app icons in the second tab.",
      "f2.tag": "Tasks and calendar", "f2.h": "Plans that don't get lost",
      "f2.p": "Lists, priorities, subtasks, repeats and reminders in Telegram. A calendar by month or list, guests, and a feed for your phone's calendar.",
      "f3.tag": "Money and nutrition", "f3.h": "Money and health under control",
      "f3.p": "Accounts in any currency, categories, a monthly plan and spending charts. Calories, protein, fat, carbs and water in a couple of taps.",
      "f4.tag": "Games", "f4.h": "A game center with records",
      "f4.p": "Solitaire, match-three, an RPG and online games with friends. One player profile, achievements, leaderboards and levels.",
      "f5.tag": "On the computer", "f5.h": "The same YanOS on a big screen",
      "f5.p": "A sidebar, two columns and dialogs instead of sheets. Opens in any browser — carry on where you left off on your phone.",
      "g.title": "And that's just the start", "gal.title": "YanOS screens",
      "s.home": "Home", "s.apps": "Apps", "s.todo": "To-do", "s.calendar": "Calendar", "s.notes": "Notes",
      "s.finance": "Finance", "s.calories": "Nutrition", "s.games": "Game Center", "s.settings": "Appearance",
      "d.title": "A platform you can build on",
      "d1.h": "Apps as a ZIP", "d1.p": "A static site plus the YanOS SDK: player name, saves, records, theme. Send the ZIP from YanOS — once reviewed, everyone has it.",
      "d2.h": "Projects with their own server", "d2.p": "Python or Node in a sandbox of its own, a subdomain, sign-in through YanOS and a signed user header.",
      "d3.h": "A prompt for any AI", "d3.p": "A ready brief: paste it into ChatGPT, Claude or Gemini, describe your idea — get an app in the YanOS style.",
      "p.title": "Your data stays yours",
      "p.l1": "Runs on its own server, not in someone else's cloud.", "p.l2": "No ads, no trackers, no selling data.",
      "p.l3": "AI keys are encrypted, every project runs in its own sandbox.", "p.l4": "Nightly backups, and a new server restored in 20 minutes.",
      "end.title": "Try YanOS",
      foot: "Made with love on a Raspberry Pi",
    },
    pl: {
      "nav.ai": "Asystent", "nav.install": "Instalacja", "cta.web": "Otwórz w przeglądarce", "hero.hint": "Logowanie przez Telegram jednym dotknięciem — na telefonie i komputerze.", "clip.tag": "Jak to działa", "clip.h": "Kilka dotknięć — i wszystko pod ręką", "clip.s1": "Otwierasz YanOS — cały dzień na ekranie głównym", "clip.s2": "W drugiej karcie — wszystkie aplikacje", "clip.s3": "Kalendarz: wydarzenia i zadania razem", "clip.s4": "Zadania według list, terminów i ważności", "ai.tag": "Asystent AI", "ai.h": "Po prostu napisz, czego potrzebujesz", "ai.p": "Asystent widzi twoje zadania, kalendarz, notatki i finanse — i sam załatwia sprawy. Pisz zwykłymi słowami, jak do człowieka.", "ai.l1": "„Utwórz zadanie: kupić bilety na jutro”", "ai.l2": "„Co mam dziś?”", "ai.l3": "„Ile wydałem na jedzenie w tym miesiącu?”", "ai.l4": "„Na śniadanie owsianka z bananem” — i kalorie policzone", "ai.note": "Działa z twoim kluczem Gemini, ChatGPT lub Claude. Klucz jest szyfrowany, asystent robi tylko to, na co pozwolisz.", "ai.name": "Asystent", "pwa.title": "Zainstaluj jak aplikację", "pwa.sub": "YanOS to PWA: instaluje się na telefonie i komputerze bez sklepów z aplikacjami. Własna ikona, pełny ekran i powiadomienia.", "pwa.i1": "Otwórz os.example.com w Safari", "pwa.i2": "Dotknij „Udostępnij”", "pwa.i3": "Wybierz „Do ekranu początkowego”", "pwa.a1": "Otwórz os.example.com w Chrome", "pwa.a2": "Menu ⋮ → „Zainstaluj aplikację”", "pwa.a3": "Ikona YanOS pojawi się na ekranie", "pwa.desk": "Komputer", "pwa.d1": "Otwórz os.example.com w Chrome lub Edge", "pwa.d2": "Kliknij ikonę instalacji w pasku adresu", "pwa.d3": "YanOS otworzy się we własnym oknie", "end.p": "Otwórz bota w Telegramie lub stronę — logowanie jednym dotknięciem. Dostęp przyznaje właściciel systemu.", "foot.built": "Zbudowane na", "foot.terms": "Warunki i prywatność", "foot.license": "Licencja", "foot.third": "Komponenty zewnętrzne",
      title: "YanOS — osobisty system w Telegramie i przeglądarce",
      "nav.products": "Inne produkty", "nav.features": "Możliwości", "nav.gallery": "Ekrany", "nav.dev": "Dla twórców", "nav.private": "Prywatność",
      "cta.open": "Otwórz", "cta.tg": "Otwórz w Telegramie", "cta.more": "Zobacz możliwości",
      "hero.h1a": "Całe twoje życie\u00a0—", "hero.h1b": "w jednym systemie",
      "hero.lead": "YanOS to osobisty system operacyjny w Telegramie i przeglądarce. Zadania, notatki, kalendarz, finanse, muzyka, pliki, gry i asystent — wszystko połączone i pod ręką.",
      "stat.apps": "aplikacji w środku", "stat.langs": "języki interfejsu", "stat.login": "logowanie przez Telegram", "stat.ads": "reklam i trackerów",
      "f.title": "Jeden system zamiast tuzina aplikacji",
      "f.sub": "Każda aplikacja wie o pozostałych: zadania trafiają do kalendarza, asystent widzi twoje plany, a ekran główny zbiera cały dzień w jednym miejscu.",
      "f1.tag": "Ekran główny", "f1.h": "Cały dzień na jednym ekranie",
      "f1.p": "Wydarzenia, zadania na dziś, zaległości i asystent. Widżety do wyboru, ikony aplikacji w drugiej karcie.",
      "f2.tag": "Zadania i kalendarz", "f2.h": "Plany, które się nie gubią",
      "f2.p": "Listy, priorytety, podzadania, powtórzenia i przypomnienia w Telegramie. Kalendarz miesiąca i lista, goście i subskrypcja w telefonie.",
      "f3.tag": "Finanse i odżywianie", "f3.h": "Pieniądze i zdrowie pod kontrolą",
      "f3.p": "Konta w różnych walutach, kategorie, plan miesiąca i wykresy wydatków. Kalorie, białko, tłuszcze, węglowodany i woda w kilka dotknięć.",
      "f4.tag": "Gry", "f4.h": "Centrum gier z rekordami",
      "f4.p": "Pasjans, trzy w rzędzie, RPG i gry online ze znajomymi. Jeden profil gracza, osiągnięcia, rankingi i poziomy.",
      "f5.tag": "Na komputerze", "f5.h": "Ten sam YanOS na dużym ekranie",
      "f5.p": "Panel boczny, dwie kolumny i okna zamiast arkuszy. Działa w każdej przeglądarce — kontynuuj tam, gdzie skończyłeś na telefonie.",
      "g.title": "A to dopiero początek", "gal.title": "Ekrany YanOS",
      "s.home": "Ekran główny", "s.apps": "Aplikacje", "s.todo": "Zadania", "s.calendar": "Kalendarz", "s.notes": "Notatki",
      "s.finance": "Finanse", "s.calories": "Odżywianie", "s.games": "Centrum gier", "s.settings": "Wygląd",
      "d.title": "Platforma, na której można budować",
      "d1.h": "Aplikacje w ZIP", "d1.p": "Statyczna strona + SDK YanOS: nick gracza, zapisy, rekordy, motyw. Wyślij ZIP z YanOS — po sprawdzeniu mają go wszyscy.",
      "d2.h": "Projekty z własnym serwerem", "d2.p": "Python lub Node we własnej piaskownicy, własna subdomena, logowanie przez YanOS i podpisany nagłówek użytkownika.",
      "d3.h": "Prompt dla każdego AI", "d3.p": "Gotowa instrukcja: wklej ją do ChatGPT, Claude lub Gemini, opisz pomysł — dostaniesz aplikację w stylu YanOS.",
      "p.title": "Twoje dane zostają u ciebie",
      "p.l1": "Działa na własnym serwerze, nie w cudzej chmurze.", "p.l2": "Bez reklam, bez trackerów, bez sprzedaży danych.",
      "p.l3": "Klucze AI są szyfrowane, każdy projekt we własnej piaskownicy.", "p.l4": "Nocne kopie zapasowe i odtworzenie na nowym serwerze w 20 minut.",
      "end.title": "Wypróbuj YanOS",
      foot: "Zrobione z miłością na Raspberry Pi",
    },
    uk: {
      "nav.ai": "Асистент", "nav.install": "Встановлення", "cta.web": "Відкрити на сайті", "hero.hint": "Вхід через Telegram в один дотик — і на телефоні, і на комп'ютері.", "clip.tag": "Як це працює", "clip.h": "Кілька дотиків — і все під рукою", "clip.s1": "Відкриваєте YanOS — на головній увесь день", "clip.s2": "У другій вкладці — усі застосунки", "clip.s3": "Календар: події й завдання разом", "clip.s4": "Завдання за списками, термінами й важливістю", "ai.tag": "AI-асистент", "ai.h": "Просто напишіть, що потрібно", "ai.p": "Асистент бачить ваші завдання, календар, нотатки й фінанси — і сам робить справу. Пишіть звичайними словами, як людині.", "ai.l1": "«Створи завдання купити квитки на завтра»", "ai.l2": "«Що в мене сьогодні?»", "ai.l3": "«Скільки я витратив на їжу цього місяця?»", "ai.l4": "«На сніданок з'їв вівсянку з бананом» — і калорії пораховано", "ai.note": "Працює з вашим ключем Gemini, ChatGPT чи Claude. Ключ зберігається зашифрованим, асистент робить лише те, що дозволено.", "ai.name": "Асистент", "pwa.title": "Встановіть як застосунок", "pwa.sub": "YanOS — це PWA: встановлюється на телефон і комп'ютер без магазинів застосунків. Своя іконка, повний екран і сповіщення.", "pwa.i1": "Відкрийте os.example.com у Safari", "pwa.i2": "Натисніть «Поділитися»", "pwa.i3": "Оберіть «На екран “Додому”»", "pwa.a1": "Відкрийте os.example.com у Chrome", "pwa.a2": "Меню ⋮ → «Встановити застосунок»", "pwa.a3": "Іконка YanOS з'явиться на екрані", "pwa.desk": "Комп'ютер", "pwa.d1": "Відкрийте os.example.com у Chrome або Edge", "pwa.d2": "Натисніть значок встановлення в адресному рядку", "pwa.d3": "YanOS відкриється у власному вікні", "end.p": "Відкрийте бота в Telegram або сайт — вхід в один дотик. Доступ надає власник системи.", "foot.built": "Зроблено на", "foot.terms": "Умови й приватність", "foot.license": "Ліцензія", "foot.third": "Сторонні компоненти",
      title: "YanOS — особиста система в Telegram і браузері",
      "nav.products": "Інші продукти", "nav.features": "Можливості", "nav.gallery": "Екрани", "nav.dev": "Розробникам", "nav.private": "Приватність",
      "cta.open": "Відкрити", "cta.tg": "Відкрити в Telegram", "cta.more": "Дивитися можливості",
      "hero.h1a": "Усе твоє життя\u00a0—", "hero.h1b": "в одній системі",
      "hero.lead": "YanOS — особиста операційна система в Telegram і браузері. Завдання, нотатки, календар, фінанси, музика, файли, ігри й асистент — усе пов'язане й під рукою.",
      "stat.apps": "застосунків усередині", "stat.langs": "мови інтерфейсу", "stat.login": "вхід через Telegram", "stat.ads": "реклами й трекерів",
      "f.title": "Одна система замість десятка застосунків",
      "f.sub": "Кожен застосунок знає про інші: завдання з'являються в календарі, асистент бачить ваші плани, головна збирає день на одному екрані.",
      "f1.tag": "Головна", "f1.h": "Увесь день — на одному екрані",
      "f1.p": "Події, завдання на сьогодні, прострочене й асистент. Віджети налаштовуються, іконки застосунків — у другій вкладці.",
      "f2.tag": "Завдання й календар", "f2.h": "Плани, які не губляться",
      "f2.p": "Списки, пріоритети, підзавдання, повтори й нагадування в Telegram. Календар місяцем і списком, гості й підписка в телефоні.",
      "f3.tag": "Фінанси й харчування", "f3.h": "Гроші й здоров'я під контролем",
      "f3.p": "Рахунки в різних валютах, категорії, план місяця й графіки витрат. Калорії, білки, жири, вуглеводи й вода за кілька дотиків.",
      "f4.tag": "Ігри", "f4.h": "Ігровий центр із рекордами",
      "f4.p": "Пасьянс, три в ряд, RPG та онлайн-ігри з друзями. Один ігровий профіль, досягнення, таблиці лідерів і рівні.",
      "f5.tag": "На комп'ютері", "f5.h": "Той самий YanOS на великому екрані",
      "f5.p": "Бічна панель, дві колонки й вікна замість аркушів. Відкривається в будь-якому браузері — продовжуйте там, де зупинилися на телефоні.",
      "g.title": "І це лише початок", "gal.title": "Екрани YanOS",
      "s.home": "Головна", "s.apps": "Застосунки", "s.todo": "Завдання", "s.calendar": "Календар", "s.notes": "Нотатки",
      "s.finance": "Фінанси", "s.calories": "Харчування", "s.games": "Ігровий центр", "s.settings": "Оформлення",
      "d.title": "Платформа, на якій можна будувати",
      "d1.h": "Застосунки в ZIP", "d1.p": "Статичний сайт + SDK YanOS: ім'я гравця, збереження, рекорди, тема. Надішліть ZIP із YanOS — після перевірки він у всіх.",
      "d2.h": "Проєкти з власним сервером", "d2.p": "Python або Node у власній пісочниці, свій піддомен, вхід через YanOS і підписаний заголовок користувача.",
      "d3.h": "Промт для будь-якого AI", "d3.p": "Готова інструкція: вставте її в ChatGPT, Claude чи Gemini, опишіть ідею — отримаєте застосунок у стилі YanOS.",
      "p.title": "Ваші дані — у вас",
      "p.l1": "Працює на власному сервері, а не в чужій хмарі.", "p.l2": "Без реклами, без трекерів, без продажу даних.",
      "p.l3": "Ключі AI шифруються, кожен проєкт — у своїй пісочниці.", "p.l4": "Нічні резервні копії й відновлення на новому сервері за 20 хвилин.",
      "end.title": "Спробуйте YanOS",
      foot: "Зроблено з любов'ю на Raspberry Pi",
    },
  };


  // the mini clip: screen, where the tap goes (in % of the screen), the step's text
  const CLIP = [["home-phone", [73, 8.6], "clip.s1"], ["apps-phone", [61, 22.4], "clip.s2"],
                ["calendar-phone", [10, 95.6], "clip.s3"], ["todo-phone", [50, 95.6], "clip.s4"]];
  const CHAT = {"ru": [["Создай задачу купить билеты на завтра", "Готово ✓ Задача «Купить билеты» — на завтра, в списке «Путешествие»."], ["Что у меня сегодня?", "Стендап в 10:00, обед с Марком в 13:30 и 3 задачи. Не забудьте отчёт за октябрь — он просрочен."], ["Сколько я потратил на еду в этом месяце?", "На еду — 428,30 PLN. Это 12% всех расходов месяца."]], "en": [["Create a task to buy tickets for tomorrow", "Done ✓ “Buy tickets” is set for tomorrow, in your Trip list."], ["What do I have today?", "Stand-up at 10:00, lunch with Mark at 13:30 and 3 tasks. The October report is overdue."], ["How much did I spend on food this month?", "Food: 428.30 PLN — 12% of this month's spending."]], "pl": [["Utwórz zadanie: kupić bilety na jutro", "Gotowe ✓ „Kupić bilety” na jutro, na liście Podróż."], ["Co mam dziś?", "Stand-up o 10:00, lunch z Markiem o 13:30 i 3 zadania. Raport za październik jest po terminie."], ["Ile wydałem na jedzenie w tym miesiącu?", "Na jedzenie — 428,30 PLN. To 12% wydatków w tym miesiącu."]], "uk": [["Створи завдання купити квитки на завтра", "Готово ✓ Завдання «Купити квитки» — на завтра, у списку «Подорож»."], ["Що в мене сьогодні?", "Стендап о 10:00, обід з Марком о 13:30 і 3 завдання. Звіт за жовтень прострочено."], ["Скільки я витратив на їжу цього місяця?", "На їжу — 428,30 PLN. Це 12% усіх витрат місяця."]]};
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = new Map();
  const watch = new IntersectionObserver((es) => es.forEach((e) => visible.set(e.target, e.isIntersecting)), { threshold: 0.25 });
  const whenSeen = async (el) => { while (!visible.get(el) || document.hidden) await wait(400); };
  let run = 0;                                         // a new language restarts both loops

  async function clipLoop(my) {
    const box = document.getElementById("clipScreens"), tap = document.getElementById("clipTap");
    const steps = [...document.querySelectorAll("#clipSteps li")];
    const imgs = [...box.querySelectorAll("img")];
    const sec = box.closest("section");
    for (let i = 0; my === run; i = (i + 1) % CLIP.length) {
      imgs.forEach((im, k) => im.classList.toggle("on", k === i));
      steps.forEach((li, k) => li.classList.toggle("on", k === i));
      if (still) return;
      await whenSeen(sec);
      const [x, y] = CLIP[i][1];
      tap.classList.remove("press");
      tap.style.left = `calc(9px + (100% - 18px) * ${x / 100})`;
      tap.style.top = `calc(9px + (100% - 18px) * ${y / 100})`;
      await wait(1300); tap.classList.add("show");
      await wait(700); tap.classList.add("press");
      await wait(450); tap.classList.remove("show");
      await wait(150);
    }
  }

  async function chatLoop(my) {
    const body = document.getElementById("chatBody"), typing = document.getElementById("chatTyping");
    const sec = body.closest("section");
    const add = (cls, text) => { const d = document.createElement("div"); d.className = `msg ${cls}`; d.textContent = text; body.append(d); return d; };
    body.textContent = ""; typing.textContent = "";
    if (still) { for (const [q, a] of CHAT[lang].slice(0, 2)) { add("me", q); add("bot", a); } return; }
    add("me", CHAT[lang][0][0]); add("bot", CHAT[lang][0][1]);        // never an empty window
    for (let i = 1; my === run; i = (i + 1) % CHAT[lang].length) {
      await whenSeen(sec);
      await wait(1500);
      const [q, a] = CHAT[lang][i];
      for (const ch of q) { if (my !== run) return; typing.textContent += ch; await wait(38); }
      await wait(350); typing.textContent = ""; add("me", q);
      await wait(400); const dots = add("bot dots", "•••");
      await wait(1100); dots.remove(); add("bot", a);
      while (body.children.length > 4) body.firstElementChild.remove();
      await wait(2600);
    }
  }

  const store = {
    get() { try { return localStorage.getItem("yanos-site-lang"); } catch { return null; } },
    set(v) { try { localStorage.setItem("yanos-site-lang", v); } catch { /* private mode: not remembered */ } },
  };
  const fromBrowser = () => {
    for (const l of navigator.languages || [navigator.language || "en"]) {
      const code = l.slice(0, 2).toLowerCase();
      if (code === "be") return "ru";
      if (LANGS.includes(code)) return code;
    }
    return "en";
  };
  const fromUrl = new URLSearchParams(location.search).get("lang");
  let lang = LANGS.includes(fromUrl) ? fromUrl : store.get() || fromBrowser();
  if (!LANGS.includes(lang)) lang = "en";

  const shot = (name) => `/shots/${lang}/${name}.webp`;
  function setShot(img) {
    const name = img.dataset.shot;
    img.onerror = () => { img.onerror = null; img.src = `/shots/ru/${name}.webp`; };   // a language not shot yet
    img.src = shot(name);
  }

  function apply() {
    const t = T[lang];
    document.documentElement.lang = lang;
    document.title = t.title;
    document.querySelectorAll("[data-t]").forEach((el) => { const v = t[el.dataset.t]; if (v) el.textContent = v; });
    document.querySelectorAll(".lang button").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
    document.querySelectorAll("img[data-shot]").forEach(setShot);
    document.getElementById("appChips").innerHTML = APPS[lang].map((n) => `<span>${n}</span>`).join("");
    document.getElementById("rail").innerHTML = GALLERY.map(([name, key]) =>
      `<figure><div class="device phone"><img data-shot="${name}-phone" alt="${t[key]}" loading="lazy" width="390" height="844"></div><figcaption>${t[key]}</figcaption></figure>`).join("");
    document.querySelectorAll("#rail img[data-shot]").forEach(setShot);
    document.getElementById("clipSteps").innerHTML = CLIP.map(([, , key]) => `<li>${t[key]}</li>`).join("");
    document.getElementById("clipScreens").innerHTML = CLIP.map(([name]) => `<img data-shot="${name}" alt="" width="390" height="844">`).join("");
    document.querySelectorAll("#clipScreens img").forEach(setShot);
    run += 1;
    clipLoop(run);
    chatLoop(run);
  }

  document.querySelectorAll(".lang button").forEach((b) => b.addEventListener("click", () => {
    lang = b.dataset.lang;
    store.set(lang);
    apply();
  }));

  const rail = document.getElementById("rail");
  document.querySelectorAll("[data-rail]").forEach((b) => b.addEventListener("click", () => {
    rail.scrollBy({ left: Number(b.dataset.rail) * (rail.clientWidth * 0.8), behavior: "smooth" });
  }));

  const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("in"); seen.unobserve(e.target); }
  }), { rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll(".reveal").forEach((el) => seen.observe(el));
  document.querySelectorAll(".clip-sec, .ai").forEach((el) => watch.observe(el));

  apply();
})();
