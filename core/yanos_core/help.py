"""Help articles (the Help page of the launcher): how YanOS works and how to use each app, in en / pl / ru / uk.

Markup is the small one of Notes: "## heading", "- list item", "**bold**". An article with "app" is shown only to people
who can use that app. Keep the texts about what the apps really do; no screenshots on purpose (the UI changes).
"""
from __future__ import annotations

LANGS = ("en", "pl", "ru", "uk")

# id: (group, app or None, icon, {lang: (title, body)})
ARTICLES: dict[str, tuple[str, str | None, str, dict[str, tuple[str, str]]]] = {}


def _a(aid: str, group: str, app: str | None, icon: str, **texts: tuple[str, str]) -> None:
    ARTICLES[aid] = (group, app, icon, texts)


_a("start", "basics", None, "t_home",
   en=("Getting started", """YanOS is your personal space: tasks, notes, calendar, mail, files, music, books, money and health in one place. It works inside Telegram and in any browser — with the same account and the same data.
## Where to open it
- In Telegram: the **YanOS** button next to the message field of the bot.
- On a computer: Menu → **Open in browser**, or the address from Settings. You sign in with Telegram once.
## Finding your way
- **Bottom bar** (phones): four apps of your choice and Home in the middle. Change them in Settings.
- **Menu** (top right): all apps, Store, Settings, Help, Support, About.
- **Sidebar** (computers): Home, every app you have, Store and Settings.
- While music plays, a small equalizer appears in the top bar — tap it to open the player.
## New apps
Open the **Store**, pick an app and tap **Add to YanOS**. It appears on Home and in the sidebar."""),
   pl=("Pierwsze kroki", """YanOS to Twoja osobista przestrzeń: zadania, notatki, kalendarz, poczta, pliki, muzyka, książki, finanse i zdrowie w jednym miejscu. Działa w Telegramie i w każdej przeglądarce — z tym samym kontem i tymi samymi danymi.
## Gdzie go otworzyć
- W Telegramie: przycisk **YanOS** obok pola wiadomości w czacie z botem.
- Na komputerze: Menu → **Otwórz w przeglądarce** lub adres z Ustawień. Logujesz się raz przez Telegram.
## Orientacja
- **Dolny pasek** (telefony): cztery wybrane aplikacje i Start pośrodku. Zmienisz je w Ustawieniach.
- **Menu** (prawy górny róg): wszystkie aplikacje, Sklep, Ustawienia, Pomoc, Wsparcie, O systemie.
- **Pasek boczny** (komputery): Start, wszystkie Twoje aplikacje, Sklep i Ustawienia.
- Gdy gra muzyka, na górnym pasku pojawia się mały korektor — dotknij go, aby otworzyć odtwarzacz.
## Nowe aplikacje
Otwórz **Sklep**, wybierz aplikację i dotknij **Dodaj do YanOS**. Pojawi się na ekranie Start i w pasku bocznym."""),
   ru=("Начало работы", """YanOS — ваше личное пространство: задачи, заметки, календарь, почта, файлы, музыка, книги, деньги и здоровье в одном месте. Работает внутри Telegram и в любом браузере — с одним аккаунтом и одними данными.
## Где открыть
- В Telegram: кнопка **YanOS** рядом с полем ввода в чате с ботом.
- На компьютере: Меню → **Открыть в браузере** или адрес из Настроек. Вход через Telegram — один раз.
## Как ориентироваться
- **Нижняя панель** (телефон): четыре приложения на ваш выбор и «Главная» посередине. Меняются в Настройках.
- **Меню** (справа сверху): все приложения, Магазин, Настройки, Справка, Поддержка, О системе.
- **Боковая панель** (компьютер): Главная, все ваши приложения, Магазин и Настройки.
- Когда играет музыка, в верхней панели появляется маленький эквалайзер — нажмите, чтобы открыть плеер.
## Новые приложения
Откройте **Магазин**, выберите приложение и нажмите **Добавить в YanOS**. Оно появится на главной и в боковой панели."""),
   uk=("Початок роботи", """YanOS — ваш особистий простір: завдання, нотатки, календар, пошта, файли, музика, книги, гроші та здоров'я в одному місці. Працює всередині Telegram і в будь-якому браузері — з одним акаунтом і тими самими даними.
## Де відкрити
- У Telegram: кнопка **YanOS** поруч із полем введення в чаті з ботом.
- На комп'ютері: Меню → **Відкрити в браузері** або адреса з Налаштувань. Вхід через Telegram — один раз.
## Як орієнтуватися
- **Нижня панель** (телефон): чотири застосунки на ваш вибір і «Головна» посередині. Змінюються в Налаштуваннях.
- **Меню** (праворуч угорі): усі застосунки, Магазин, Налаштування, Довідка, Підтримка, Про систему.
- **Бічна панель** (комп'ютер): Головна, усі ваші застосунки, Магазин і Налаштування.
- Коли грає музика, у верхній панелі з'являється маленький еквалайзер — натисніть, щоб відкрити плеєр.
## Нові застосунки
Відкрийте **Магазин**, виберіть застосунок і натисніть **Додати в YanOS**. Він з'явиться на головній і в бічній панелі."""))

_a("home", "basics", None, "t_home",
   en=("Home and widgets", """Home has two tabs: **Today** with widgets and **Apps** with your icons. Switch with the tabs on top or swipe sideways. On a computer both are shown side by side.
## Today
- Today's events and tasks that are due, then widgets: tasks, calendar, mail, continue reading, money, nutrition, sport.
- The **+** buttons add a task, an event, an expense, food or a workout right from Home.
- Tick the circle of a task to complete it.
- **Customize** at the bottom: switch widgets on or off, move them up and down, choose the list and the number of tasks.
## Apps
- Tap **Edit**: drag icons to change the order, **×** removes an app from Home (its data stays, the app stays in All apps and the Store).
- **+ Add** shows all your apps with ticks — choose what lives on Home.
- Tap **Done** to finish."""),
   pl=("Start i widżety", """Ekran Start ma dwie karty: **Dziś** z widżetami i **Aplikacje** z ikonami. Przełączaj kartami u góry lub przesuń w bok. Na komputerze obie są widoczne obok siebie.
## Dziś
- Dzisiejsze wydarzenia i zadania na dziś, potem widżety: zadania, kalendarz, poczta, czytanie, finanse, żywienie, sport.
- Przyciski **+** dodają zadanie, wydarzenie, wydatek, posiłek lub trening prosto ze Startu.
- Zaznacz kółko zadania, aby je ukończyć.
- **Dostosuj** na dole: włącz lub wyłącz widżety, przesuń je w górę i w dół, wybierz listę i liczbę zadań.
## Aplikacje
- Dotknij **Edytuj**: przeciągaj ikony, aby zmienić kolejność, **×** usuwa aplikację ze Startu (dane zostają, aplikacja jest nadal we Wszystkich aplikacjach i w Sklepie).
- **+ Dodaj** pokazuje wszystkie aplikacje z polami wyboru — wybierz, co ma być na Starcie.
- Dotknij **Gotowe**, aby zakończyć."""),
   ru=("Главная и виджеты", """На главной две вкладки: **Сегодня** с виджетами и **Приложения** с иконками. Переключайтесь вкладками сверху или листайте вбок. На компьютере обе видны рядом.
## Сегодня
- События на сегодня и задачи со сроком, дальше виджеты: задачи, календарь, почта, «продолжить чтение», деньги, питание, спорт.
- Кнопки **+** добавляют задачу, событие, расход, еду или тренировку прямо с главной.
- Нажмите кружок у задачи, чтобы выполнить её.
- **Настроить** внизу: включите или выключите виджеты, переставьте их стрелками, выберите список и количество задач.
## Приложения
- Нажмите **Изменить**: перетаскивайте иконки, чтобы поменять порядок, **×** убирает приложение с главной (данные остаются, приложение остаётся во «Всех приложениях» и в Магазине).
- **+ Добавить** показывает все ваши приложения с галочками — выберите, что будет на главной.
- Нажмите **Готово**, чтобы закончить."""),
   uk=("Головна та віджети", """На головній дві вкладки: **Сьогодні** з віджетами і **Застосунки** з іконками. Перемикайтеся вкладками вгорі або гортайте вбік. На комп'ютері обидві видно поруч.
## Сьогодні
- Події на сьогодні та завдання з терміном, далі віджети: завдання, календар, пошта, «продовжити читання», гроші, харчування, спорт.
- Кнопки **+** додають завдання, подію, витрату, їжу чи тренування просто з головної.
- Натисніть кружечок біля завдання, щоб виконати його.
- **Налаштувати** внизу: увімкніть або вимкніть віджети, переставте їх стрілками, виберіть список і кількість завдань.
## Застосунки
- Натисніть **Змінити**: перетягуйте іконки, щоб змінити порядок, **×** прибирає застосунок із головної (дані лишаються, застосунок лишається у «Всіх застосунках» і в Магазині).
- **+ Додати** показує всі ваші застосунки з галочками — виберіть, що буде на головній.
- Натисніть **Готово**, щоб завершити."""))

_a("store", "basics", None, "t_store",
   en=("Store and purchases", """The Store shows every app of YanOS. Featured apps are in the carousel on top, the rest by category.
## Adding and removing
- **Add to YanOS** puts the app on Home. **Open** starts it.
- **Remove** asks what to do: only take it off Home (data stays) or delete the app together with its data — you see what exactly will be deleted before you confirm.
## Paid apps
- Some apps cost Telegram Stars: once (buy) or every 30 days (subscription). Payment happens in Telegram.
- A subscription can be cancelled any time; the app keeps working until the paid period ends. You can resume it before that.
- The administrator may also give an app as a gift — forever or until a date.
## My apps
The **My** tab lists everything open on your account and why (free for everyone, your group, personal access, bought, subscription, gift), your subscriptions and the history of Stars payments."""),
   pl=("Sklep i zakupy", """Sklep pokazuje wszystkie aplikacje YanOS. Polecane są w karuzeli u góry, pozostałe według kategorii.
## Dodawanie i usuwanie
- **Dodaj do YanOS** umieszcza aplikację na Starcie. **Otwórz** uruchamia ją.
- **Usuń** pyta, co zrobić: tylko zdjąć ze Startu (dane zostają) lub usunąć aplikację razem z danymi — przed potwierdzeniem widzisz, co dokładnie zostanie usunięte.
## Płatne aplikacje
- Niektóre aplikacje kosztują Telegram Stars: jednorazowo (zakup) lub co 30 dni (subskrypcja). Płatność odbywa się w Telegramie.
- Subskrypcję można anulować w każdej chwili; aplikacja działa do końca opłaconego okresu. Wcześniej można ją wznowić.
- Administrator może też podarować aplikację — na zawsze lub do określonej daty.
## Moje aplikacje
Karta **Moje** pokazuje wszystko, co jest dostępne na Twoim koncie i dlaczego (bezpłatne dla wszystkich, Twoja grupa, dostęp osobisty, zakup, subskrypcja, prezent), Twoje subskrypcje i historię płatności w Stars."""),
   ru=("Магазин и покупки", """В Магазине все приложения YanOS. Рекомендуемые — в карусели сверху, остальные по категориям.
## Добавление и удаление
- **Добавить в YanOS** ставит приложение на главную. **Открыть** запускает его.
- **Удалить** спрашивает, что сделать: только убрать с главной (данные останутся) или удалить приложение вместе с данными — перед подтверждением видно, что именно удалится.
## Платные приложения
- Некоторые приложения стоят Telegram Stars: разово (покупка) или каждые 30 дней (подписка). Оплата проходит в Telegram.
- Подписку можно отменить в любой момент; приложение работает до конца оплаченного периода. До этого её можно возобновить.
- Администратор может подарить приложение — навсегда или до даты.
## Мои приложения
Вкладка **Мои** показывает всё, что открыто на вашем аккаунте и почему (бесплатно для всех, ваша группа, личный доступ, куплено, подписка, подарок), ваши подписки и историю платежей в Stars."""),
   uk=("Магазин і покупки", """У Магазині всі застосунки YanOS. Рекомендовані — у каруселі вгорі, решта за категоріями.
## Додавання та видалення
- **Додати в YanOS** ставить застосунок на головну. **Відкрити** запускає його.
- **Видалити** питає, що зробити: лише прибрати з головної (дані лишаться) чи видалити застосунок разом із даними — перед підтвердженням видно, що саме видалиться.
## Платні застосунки
- Деякі застосунки коштують Telegram Stars: разово (покупка) або кожні 30 днів (підписка). Оплата відбувається в Telegram.
- Підписку можна скасувати будь-коли; застосунок працює до кінця оплаченого періоду. До того її можна поновити.
- Адміністратор може подарувати застосунок — назавжди або до дати.
## Мої застосунки
Вкладка **Мої** показує все, що відкрито на вашому акаунті й чому (безкоштовно для всіх, ваша група, особистий доступ, куплено, підписка, подарунок), ваші підписки та історію платежів у Stars."""))

_a("settings", "basics", None, "t_settings",
   en=("Settings and profile", """## Appearance
Theme (automatic, light, dark) and the accent colour.
## Bottom bar
Choose the four apps of the bottom bar on phones; Home always stays in the middle. Widgets of Home are set up here too.
## Telegram and browser
Open YanOS in the browser from Telegram (or the other way round), copy the address, and in Telegram add YanOS to the home screen of the phone.
## Profile
Nickname, real name (optional), a few words about you and the language: English, Polski, Русский, Українська. Your **YanOS ID** is what friends need to add you to a group.
## Support
Menu → Support sends a message to the administrator; the answer comes from the bot.
## Notifications
Telegram, Telegram + this device, or the device only. On iPhone device notifications work for YanOS added to the Home Screen."""),
   pl=("Ustawienia i profil", """## Wygląd
Motyw (automatyczny, jasny, ciemny) i kolor akcentu.
## Dolny pasek
Wybierz cztery aplikacje dolnego paska na telefonie; Start zawsze zostaje pośrodku. Tu ustawisz też widżety Startu.
## Telegram i przeglądarka
Otwórz YanOS w przeglądarce z Telegrama (lub odwrotnie), skopiuj adres, a w Telegramie dodaj YanOS do ekranu głównego telefonu.
## Profil
Pseudonim, prawdziwe imię (opcjonalnie), kilka słów o sobie i język: English, Polski, Русский, Українська. Twój **YanOS ID** jest potrzebny znajomym, aby dodać Cię do grupy.
## Wsparcie
Menu → Wsparcie wysyła wiadomość do administratora; odpowiedź przychodzi od bota.
## Powiadomienia
Telegram, Telegram + to urządzenie lub tylko urządzenie. Na iPhone działa to dla YanOS dodanego do ekranu początkowego."""),
   ru=("Настройки и профиль", """## Оформление
Тема (автоматически, светлая, тёмная) и акцентный цвет.
## Нижняя панель
Выберите четыре приложения нижней панели на телефоне; «Главная» всегда посередине. Здесь же настраиваются виджеты главной.
## Telegram и браузер
Откройте YanOS в браузере из Telegram (или наоборот), скопируйте адрес, а в Telegram добавьте YanOS на экран телефона.
## Профиль
Ник, настоящее имя (по желанию), пара слов о себе и язык: English, Polski, Русский, Українська. Ваш **YanOS ID** нужен друзьям, чтобы добавить вас в группу.
## Поддержка
Меню → Поддержка отправляет сообщение администратору; ответ придёт от бота.
## Уведомления
Telegram, Telegram + это устройство или только устройство. На iPhone уведомления на устройство работают у YanOS на экране «Домой»."""),
   uk=("Налаштування та профіль", """## Оформлення
Тема (автоматично, світла, темна) та акцентний колір.
## Нижня панель
Виберіть чотири застосунки нижньої панелі на телефоні; «Головна» завжди посередині. Тут же налаштовуються віджети головної.
## Telegram і браузер
Відкрийте YanOS у браузері з Telegram (або навпаки), скопіюйте адресу, а в Telegram додайте YanOS на екран телефона.
## Профіль
Нік, справжнє ім'я (за бажанням), кілька слів про себе та мова: English, Polski, Русский, Українська. Ваш **YanOS ID** потрібен друзям, щоб додати вас до групи.
## Підтримка
Меню → Підтримка надсилає повідомлення адміністратору; відповідь прийде від бота.
## Сповіщення
Telegram, Telegram + цей пристрій або лише пристрій. На iPhone сповіщення на пристрій працюють у YanOS на початковому екрані."""))

_a("privacy", "basics", None, "lock",
   en=("Privacy and your data", """## Who sees what
- Everything you create is yours: other people of YanOS can not see it. Every request is checked on the server and only touches the data of the signed-in account.
- An app only reaches its own data, and only if you have that app.
## Where it is kept
- Data lives on the YanOS server. Files, music and books are kept in Telegram and copied to the server only to be shown faster.
- AI keys and mail passwords are encrypted (AES-256) and are never shown again — not even to the administrator in the interface.
## AI
The assistant works on your behalf only, with your data only. What you write to it, and the data it needs to answer, go to the AI provider of your own key (for example Google for Gemini).
## Mail
Letters are not stored in YanOS: they are read from your mail server when you open them. Pictures in letters load only when you ask for them, so senders can not track that you opened the letter.
## Deleting
Removing an app in the Store can delete all its data. Profile → Sign out ends the session on this device."""),
   pl=("Prywatność i Twoje dane", """## Kto co widzi
- Wszystko, co tworzysz, należy do Ciebie: inni użytkownicy YanOS tego nie widzą. Każde żądanie jest sprawdzane na serwerze i dotyczy tylko danych zalogowanego konta.
- Aplikacja ma dostęp tylko do swoich danych i tylko wtedy, gdy masz tę aplikację.
## Gdzie są przechowywane
- Dane są na serwerze YanOS. Pliki, muzyka i książki są w Telegramie i kopiowane na serwer tylko po to, by szybciej się wyświetlały.
- Klucze AI i hasła poczty są szyfrowane (AES-256) i nigdy nie są pokazywane ponownie — nawet administratorowi w interfejsie.
## AI
Asystent działa tylko w Twoim imieniu i tylko na Twoich danych. To, co do niego piszesz, i dane potrzebne do odpowiedzi trafiają do dostawcy AI Twojego klucza (np. Google dla Gemini).
## Poczta
Listy nie są przechowywane w YanOS: są czytane z Twojego serwera poczty, gdy je otwierasz. Obrazy w listach ładują się dopiero na Twoją prośbę, więc nadawcy nie mogą śledzić otwarcia listu.
## Usuwanie
Usunięcie aplikacji w Sklepie może usunąć wszystkie jej dane. Profil → Wyloguj kończy sesję na tym urządzeniu."""),
   ru=("Приватность и ваши данные", """## Кто что видит
- Всё, что вы создаёте, принадлежит вам: другие пользователи YanOS этого не видят. Каждый запрос проверяется на сервере и касается только данных вошедшего аккаунта.
- Приложение видит только свои данные и только если у вас есть это приложение.
## Где хранится
- Данные лежат на сервере YanOS. Файлы, музыка и книги хранятся в Telegram и копируются на сервер только чтобы быстрее открываться.
- AI-ключи и пароли почты зашифрованы (AES-256) и больше никогда не показываются — даже администратору в интерфейсе.
## AI
Ассистент действует только от вашего имени и только с вашими данными. То, что вы ему пишете, и данные, нужные для ответа, уходят AI-провайдеру вашего ключа (например, Google для Gemini).
## Почта
Письма не хранятся в YanOS: они читаются с вашего почтового сервера в момент открытия. Картинки в письмах загружаются только по вашей просьбе, поэтому отправитель не узнает, что вы открыли письмо.
## Удаление
Удаление приложения в Магазине может стереть все его данные. Профиль → Выйти завершает сеанс на этом устройстве."""),
   uk=("Приватність і ваші дані", """## Хто що бачить
- Усе, що ви створюєте, належить вам: інші користувачі YanOS цього не бачать. Кожен запит перевіряється на сервері й стосується лише даних акаунта, з якого виконано вхід.
- Застосунок бачить лише свої дані й лише якщо у вас є цей застосунок.
## Де зберігається
- Дані лежать на сервері YanOS. Файли, музика й книги зберігаються в Telegram і копіюються на сервер лише для швидшого відкриття.
- AI-ключі та паролі пошти зашифровані (AES-256) і більше ніколи не показуються — навіть адміністратору в інтерфейсі.
## AI
Асистент діє лише від вашого імені й лише з вашими даними. Те, що ви йому пишете, і дані, потрібні для відповіді, надходять AI-провайдеру вашого ключа (наприклад, Google для Gemini).
## Пошта
Листи не зберігаються в YanOS: вони читаються з вашого поштового сервера в момент відкриття. Зображення в листах завантажуються лише на ваше прохання, тож відправник не дізнається, що ви відкрили лист.
## Видалення
Видалення застосунку в Магазині може стерти всі його дані. Профіль → Вийти завершує сеанс на цьому пристрої."""))

_a("todo", "apps", "todo", "t_todo",
   en=("Tasks", """- **Views**: Inbox, Today, Upcoming, Important, plus your own lists with colours.
- **Quick add**: type a task and press Enter. Words like "today", "tomorrow" and "!1"–"!3" set the date and the priority.
- Open a task for notes, sub-tasks, date and time, repeat and a **reminder** — the bot sends it to Telegram.
- Tap the circle to complete a task; completed ones are listed separately and can be cleared.
- The tasks widget on Home shows the most important open tasks of a chosen list.
- Sub-tasks are shown under the task: tick them right in the list; when the last one is ticked the task is done (Undo is offered)."""),
   pl=("Zadania", """- **Widoki**: Skrzynka, Dziś, Nadchodzące, Ważne oraz własne listy z kolorami.
- **Szybkie dodawanie**: wpisz zadanie i naciśnij Enter. Słowa „dziś”, „jutro” i „!1”–„!3” ustawiają datę i priorytet.
- Otwórz zadanie, aby dodać notatki, podzadania, datę i godzinę, powtarzanie i **przypomnienie** — bot wyśle je na Telegram.
- Dotknij kółka, aby ukończyć zadanie; ukończone są na osobnej liście i można je wyczyścić.
- Widżet zadań na Starcie pokazuje najważniejsze otwarte zadania wybranej listy.
- Podzadania są pod zadaniem: zaznaczaj je prosto na liście; po ostatnim zadanie jest ukończone (można cofnąć)."""),
   ru=("Задачи", """- **Разделы**: Входящие, Сегодня, Предстоящие, Важное и ваши списки с цветами.
- **Быстрое добавление**: введите задачу и нажмите Enter. Слова «сегодня», «завтра» и «!1»–«!3» задают дату и приоритет.
- Откройте задачу, чтобы добавить заметки, подзадачи, дату и время, повтор и **напоминание** — бот пришлёт его в Telegram.
- Нажмите кружок, чтобы выполнить задачу; выполненные лежат отдельно, их можно очистить.
- Виджет задач на главной показывает самые важные открытые задачи выбранного списка.
- Подзадачи видны под задачей: отмечайте их прямо в списке; после последней задача выполняется сама (можно отменить)."""),
   uk=("Завдання", """- **Розділи**: Вхідні, Сьогодні, Майбутні, Важливе та ваші списки з кольорами.
- **Швидке додавання**: введіть завдання й натисніть Enter. Слова «сьогодні», «завтра» та «!1»–«!3» задають дату й пріоритет.
- Відкрийте завдання, щоб додати нотатки, підзавдання, дату й час, повтор і **нагадування** — бот надішле його в Telegram.
- Натисніть кружечок, щоб виконати завдання; виконані лежать окремо, їх можна очистити.
- Віджет завдань на головній показує найважливіші відкриті завдання вибраного списку.
- Підзавдання видно під завданням: позначайте їх просто в списку; після останнього завдання виконується саме (можна скасувати)."""))

_a("notes", "apps", "notes", "t_notes",
   en=("Notes", """- Notes live in **notebooks**, a notebook has pages — like OneNote.
- The toolbar adds headings, bold, lists and checkboxes; everything saves itself.
- Search finds pages by title and text.
- On a computer a notebook shows its pages on the left and the open page on the right."""),
   pl=("Notatki", """- Notatki są w **notesach**, notes ma strony — jak w OneNote.
- Pasek narzędzi dodaje nagłówki, pogrubienie, listy i pola wyboru; wszystko zapisuje się samo.
- Wyszukiwanie znajduje strony po tytule i treści.
- Na komputerze notes pokazuje strony po lewej, a otwartą stronę po prawej."""),
   ru=("Заметки", """- Заметки лежат в **блокнотах**, у блокнота есть страницы — как в OneNote.
- Панель инструментов добавляет заголовки, жирный текст, списки и чекбоксы; всё сохраняется само.
- Поиск находит страницы по названию и тексту.
- На компьютере блокнот показывает страницы слева и открытую страницу справа."""),
   uk=("Нотатки", """- Нотатки лежать у **блокнотах**, у блокнота є сторінки — як в OneNote.
- Панель інструментів додає заголовки, жирний текст, списки та чекбокси; усе зберігається саме.
- Пошук знаходить сторінки за назвою й текстом.
- На комп'ютері блокнот показує сторінки ліворуч і відкриту сторінку праворуч."""))

_a("calendar", "apps", "calendar", "t_calendar",
   en=("Calendar", """- A month with the agenda of the chosen day, or a list of the coming weeks.
- An event has time, place, colour, **repeat** (daily, weekdays, weekly, monthly, yearly) and a **reminder** from the bot.
- Add an event quickly with **+** on Home.
- **Import** events from an .ics file.
- **Subscription link**: add your YanOS calendar to Google, Apple or Outlook calendars. The link is private — make a new one if you shared it by mistake."""),
   pl=("Kalendarz", """- Miesiąc z planem wybranego dnia lub lista najbliższych tygodni.
- Wydarzenie ma godzinę, miejsce, kolor, **powtarzanie** (codziennie, w dni robocze, co tydzień, co miesiąc, co rok) i **przypomnienie** od bota.
- Szybko dodasz wydarzenie przyciskiem **+** na Starcie.
- **Import** wydarzeń z pliku .ics.
- **Link subskrypcji**: dodaj kalendarz YanOS do Google, Apple lub Outlook. Link jest prywatny — utwórz nowy, jeśli przypadkiem go udostępniłeś."""),
   ru=("Календарь", """- Месяц с расписанием выбранного дня или список ближайших недель.
- У события есть время, место, цвет, **повтор** (каждый день, по будням, каждую неделю, месяц, год) и **напоминание** от бота.
- Быстро добавить событие можно кнопкой **+** на главной.
- **Импорт** событий из файла .ics.
- **Ссылка-подписка**: добавьте календарь YanOS в Google, Apple или Outlook. Ссылка личная — создайте новую, если случайно ею поделились."""),
   uk=("Календар", """- Місяць із розкладом вибраного дня або список найближчих тижнів.
- Подія має час, місце, колір, **повтор** (щодня, у будні, щотижня, щомісяця, щороку) і **нагадування** від бота.
- Швидко додати подію можна кнопкою **+** на головній.
- **Імпорт** подій із файлу .ics.
- **Посилання-підписка**: додайте календар YanOS у Google, Apple або Outlook. Посилання особисте — створіть нове, якщо випадково ним поділилися."""))

_a("mail", "apps", "mail", "t_mail",
   en=("Mail", """Your own mailboxes inside YanOS — up to five.
## Connecting
- Enter the address; YanOS fills in the servers of Gmail, iCloud, Yahoo, Yandex, Mail.ru, WP, Onet, Interia, GMX, Zoho and others itself.
- Most providers need an **app password** instead of the usual one: Gmail (turn on 2-step verification, then Google account → App passwords), iCloud, Yahoo, Yandex, Mail.ru. The link appears in the form.
- Outlook.com and Hotmail accept only Microsoft sign-in from apps, so they may not connect.
- Any other server works with IMAP (993 or 143) and SMTP (465 or 587).
## Reading
- Folders on top, **Unread** filter, search. Tap a letter to read it.
- Pictures are hidden until you tap **Show pictures** — senders can not see that you opened the letter.
- Attachments: preview pictures and text, or **save to Drive**.
## Writing
- **Reply**, **Reply all**, **Forward** (attachments go with it), or the pencil for a new letter.
- Attach files from the device or from Drive (up to 20 MB in total). Your signature is added from the mailbox settings.
## Notifications
YanOS checks the Inbox every few minutes, shows unread letters on Home and sends new ones to Telegram. Switch notifications off in the mailbox menu (⋯)."""),
   pl=("Poczta", """Twoje skrzynki pocztowe w YanOS — do pięciu.
## Podłączanie
- Wpisz adres; YanOS sam uzupełni serwery Gmail, iCloud, Yahoo, Yandex, Mail.ru, WP, Onet, Interia, GMX, Zoho i innych.
- Większość dostawców wymaga **hasła aplikacji** zamiast zwykłego: Gmail (włącz weryfikację dwuetapową, potem konto Google → Hasła do aplikacji), iCloud, Yahoo, Yandex, Mail.ru. Link pojawi się w formularzu.
- Outlook.com i Hotmail przyjmują od aplikacji tylko logowanie Microsoft, więc mogą się nie połączyć.
- Każdy inny serwer działa przez IMAP (993 lub 143) i SMTP (465 lub 587).
## Czytanie
- Foldery u góry, filtr **Nieprzeczytane**, wyszukiwanie. Dotknij listu, aby go przeczytać.
- Obrazy są ukryte, dopóki nie dotkniesz **Pokaż obrazy** — nadawca nie zobaczy, że otworzyłeś list.
- Załączniki: podgląd obrazów i tekstu lub **zapis na Dysku**.
## Pisanie
- **Odpowiedz**, **Odpowiedz wszystkim**, **Przekaż** (z załącznikami) lub ołówek dla nowego listu.
- Dołącz pliki z urządzenia lub z Dysku (łącznie do 20 MB). Podpis dodaje się z ustawień skrzynki.
## Powiadomienia
YanOS co kilka minut sprawdza Odebrane, pokazuje nieprzeczytane na Starcie i wysyła nowe listy na Telegram. Wyłączysz to w menu skrzynki (⋯)."""),
   ru=("Почта", """Ваши почтовые ящики внутри YanOS — до пяти.
## Подключение
- Введите адрес; серверы Gmail, iCloud, Yahoo, Яндекса, Mail.ru, WP, Onet, Interia, GMX, Zoho и других YanOS подставит сам.
- Большинству провайдеров нужен **пароль приложения** вместо обычного: Gmail (включите двухэтапную проверку, затем аккаунт Google → Пароли приложений), iCloud, Yahoo, Яндекс, Mail.ru. Ссылка появится в форме.
- Outlook.com и Hotmail принимают от приложений только вход через Microsoft, поэтому могут не подключиться.
- Любой другой сервер работает по IMAP (993 или 143) и SMTP (465 или 587).
## Чтение
- Папки сверху, фильтр **Непрочитанные**, поиск. Нажмите на письмо, чтобы прочитать.
- Картинки скрыты, пока вы не нажмёте **Показать картинки** — отправитель не узнает, что вы открыли письмо.
- Вложения: просмотр картинок и текста или **сохранение на Диск**.
## Письма
- **Ответить**, **Ответить всем**, **Переслать** (вместе с вложениями) или карандаш для нового письма.
- Прикрепляйте файлы с устройства или с Диска (до 20 МБ вместе). Подпись добавляется из настроек ящика.
## Уведомления
YanOS проверяет «Входящие» каждые несколько минут, показывает непрочитанные на главной и присылает новые письма в Telegram. Выключить можно в меню ящика (⋯)."""),
   uk=("Пошта", """Ваші поштові скриньки всередині YanOS — до п'яти.
## Підключення
- Введіть адресу; сервери Gmail, iCloud, Yahoo, Яндекса, Mail.ru, WP, Onet, Interia, GMX, Zoho та інших YanOS підставить сам.
- Більшості провайдерів потрібен **пароль застосунку** замість звичайного: Gmail (увімкніть двоетапну перевірку, далі акаунт Google → Паролі застосунків), iCloud, Yahoo, Яндекс, Mail.ru. Посилання з'явиться у формі.
- Outlook.com і Hotmail приймають від застосунків лише вхід через Microsoft, тож можуть не підключитися.
- Будь-який інший сервер працює через IMAP (993 або 143) і SMTP (465 або 587).
## Читання
- Папки вгорі, фільтр **Непрочитані**, пошук. Натисніть на лист, щоб прочитати.
- Зображення приховані, доки ви не натиснете **Показати зображення** — відправник не дізнається, що ви відкрили лист.
- Вкладення: перегляд зображень і тексту або **збереження на Диск**.
## Листи
- **Відповісти**, **Відповісти всім**, **Переслати** (разом із вкладеннями) або олівець для нового листа.
- Прикріплюйте файли з пристрою чи з Диска (до 20 МБ разом). Підпис додається з налаштувань скриньки.
## Сповіщення
YanOS перевіряє «Вхідні» кожні кілька хвилин, показує непрочитані на головній і надсилає нові листи в Telegram. Вимкнути можна в меню скриньки (⋯)."""))

_a("links", "apps", "links", "t_links",
   en=("Links", "- Save links with a title, a category (and sub-category) and tags.\n- Search and filter by category or tag.\n- Tap a link to open it."),
   pl=("Linki", "- Zapisuj linki z tytułem, kategorią (i podkategorią) oraz tagami.\n- Wyszukuj i filtruj według kategorii lub tagu.\n- Dotknij linku, aby go otworzyć."),
   ru=("Ссылки", "- Сохраняйте ссылки с названием, категорией (и подкатегорией) и тегами.\n- Ищите и фильтруйте по категории или тегу.\n- Нажмите на ссылку, чтобы открыть её."),
   uk=("Посилання", "- Зберігайте посилання з назвою, категорією (і підкатегорією) та тегами.\n- Шукайте й фільтруйте за категорією або тегом.\n- Натисніть на посилання, щоб відкрити його."))

_a("chat", "apps", "chat", "t_chat",
   en=("Messages", """Personal chats and groups in one list, like a messenger.
- **Write to a person**: the pencil → Write to a person → their YanOS ID (it is in their Profile), or someone from your chats.
- **Groups**: several people and channels for topics; the creator adds members and channels in the group settings.
- Emoji, pictures and files (up to 20 MB). Pictures stay in the chat and do not fill up anybody's Drive; tap one to save it to your Drive or add a book to your Books.
- Tap a message to copy it or delete your own.
- **Telegram**: every personal message comes as a notification at once, groups at most every 15 minutes. **Reply** to the notification in Telegram and the answer goes into the chat — no need to open YanOS. Mute a chat in its menu.
- Nobody can find your chats from outside."""),
   pl=("Wiadomości", """Czaty osobiste i grupy na jednej liście, jak w komunikatorze.
- **Napisz do osoby**: ołówek → Napisz do osoby → jej YanOS ID (jest w Profilu) albo ktoś z Twoich czatów.
- **Grupy**: kilka osób i kanały na tematy; twórca dodaje członków i kanały w ustawieniach grupy.
- Emoji, zdjęcia i pliki (do 20 MB). Zdjęcia zostają w czacie i nie zajmują niczyjego Dysku; dotknij, aby zapisać na swoim Dysku lub dodać książkę do Książek.
- Dotknij wiadomości, aby ją skopiować lub usunąć własną.
- **Telegram**: każda wiadomość osobista przychodzi od razu jako powiadomienie, grupy najwyżej co 15 minut. **Odpowiedz** na powiadomienie w Telegramie, a odpowiedź trafi do czatu — bez otwierania YanOS. Wycisz czat w jego menu.
- Nikt z zewnątrz nie znajdzie Twoich czatów."""),
   ru=("Сообщения", """Личные чаты и группы в одном списке, как в мессенджере.
- **Написать человеку**: карандаш → «Написать человеку» → его YanOS ID (он есть в Профиле) или кто-то из ваших чатов.
- **Группы**: несколько человек и каналы по темам; создатель добавляет участников и каналы в настройках группы.
- Эмодзи, фото и файлы (до 20 МБ). Фото остаются в чате и не занимают ничей Диск; нажмите, чтобы сохранить на свой Диск или добавить книгу в Книги.
- Нажмите на сообщение, чтобы скопировать его или удалить своё.
- **Telegram**: каждое личное сообщение приходит уведомлением сразу, групповые — не чаще раза в 15 минут. **Ответьте** на уведомление в Telegram («Ответить»), и ответ уйдёт в чат — открывать YanOS не нужно. Уведомления чата отключаются в его меню.
- Снаружи ваши чаты никто не найдёт."""),
   uk=("Повідомлення", """Особисті чати та групи в одному списку, як у месенджері.
- **Написати людині**: олівець → «Написати людині» → її YanOS ID (він є в Профілі) або хтось із ваших чатів.
- **Групи**: кілька людей і канали за темами; творець додає учасників і канали в налаштуваннях групи.
- Емодзі, фото й файли (до 20 МБ). Фото лишаються в чаті й не займають нічийого Диска; натисніть, щоб зберегти на свій Диск або додати книгу до Книг.
- Натисніть на повідомлення, щоб скопіювати його або видалити своє.
- **Telegram**: кожне особисте повідомлення приходить сповіщенням одразу, групові — не частіше ніж раз на 15 хвилин. **Відповідайте** на сповіщення в Telegram («Відповісти»), і відповідь піде в чат — відкривати YanOS не потрібно. Сповіщення чату вимикаються в його меню.
- Ззовні ваші чати ніхто не знайде."""))

_a("storage", "apps", "storage", "t_storage",
   en=("Drive+", "- Telegram lets bots keep files only up to 20 MB; with Drive+ a file can be up to **2 GB**.\n- Upload on Drive or in Drive+ as usual: a big file goes up in parts of 19 MB with one progress bar.\n- On Drive it is one file; the first opening takes a little longer while YanOS joins the parts.\n- Drive+ is a subscription in the Store (Telegram Stars); the administrator can also give it.\n- **Upload through the bot**: Drive+ → Upload through the bot (or /upload in the bot) → choose a folder → for 5 minutes send or forward files to the bot. The chat is tidied up and the bot tells you what was saved."),
   pl=("Dysk+", "- Telegram pozwala botom przechowywać pliki tylko do 20 MB; z Dyskiem+ plik może mieć do **2 GB**.\n- Przesyłaj na Dysku lub w Magazynie+ jak zwykle: duży plik idzie w częściach po 19 MB z jednym paskiem postępu.\n- Na Dysku to jeden plik; pierwsze otwarcie trwa dłużej, gdy YanOS łączy części.\n- Dysk+ to subskrypcja w Sklepie (Telegram Stars); administrator może go też podarować.\n- **Przesyłanie przez bota**: Dysk+ → Przesyłanie przez bota (lub /upload w bocie) → wybierz folder → przez 5 minut wysyłaj lub przekazuj pliki. Czat zostanie uporządkowany, a bot powie, co zapisał."),
   ru=("Диск+", "- Telegram разрешает ботам хранить файлы только до 20 МБ; с Диском+ файл может быть до **2 ГБ**.\n- Загружайте на Диске или в Диск+ как обычно: большой файл уходит частями по 19 МБ с одной полосой прогресса.\n- На Диске это один файл; первое открытие чуть дольше, пока YanOS собирает части.\n- Диск+ — подписка в Магазине (Telegram Stars); администратор может и подарить её.\n- **Загрузка через бота**: Диск+ → «Загрузка через бота» (или /upload в боте) → выберите папку → 5 минут присылайте или пересылайте файлы. Чат очистится, бот напишет, что сохранено."),
   uk=("Диск+", "- Telegram дозволяє ботам зберігати файли лише до 20 МБ; зі Диском+ файл може бути до **2 ГБ**.\n- Завантажуйте на Диску чи у Диску+ як зазвичай: великий файл іде частинами по 19 МБ з однією смугою прогресу.\n- На Диску це один файл; перше відкриття трохи довше, поки YanOS збирає частини.\n- Диск+ — підписка в Магазині (Telegram Stars); адміністратор може й подарувати її.\n- **Завантаження через бота**: Диск+ → «Завантаження через бота» (або /upload у боті) → виберіть папку → 5 хвилин надсилайте або пересилайте файли. Чат очиститься, бот напише, що збережено."))

_a("drive", "apps", "drive", "t_drive",
   en=("Drive", """Files are kept in Telegram, YanOS gives them folders.
- **Inbox**: everything you send to the bot. Put a file into a folder and the bot chat is tidied up.
- Folders, grid or list, search, sorting, previews; a viewer for photos, video, audio, PDF and text.
- **Drag** a file (hold and move) onto a folder or onto the path at the top to move it.
- **Select** several files to move, send or delete them at once. **Send to chat** gets a file back into Telegram.
- One file can be up to 20 MB (a limit of Telegram bots).
- Your own folders get a colour and a picture (Android, downloads, documents, games…). **Tags**: ⋯ on a file → Tags; tap a tag at the top to see all its files."""),
   pl=("Dysk", """Pliki są przechowywane w Telegramie, YanOS układa je w foldery.
- **Skrzynka**: wszystko, co wysyłasz botowi. Przenieś plik do folderu, a czat z botem zostanie uporządkowany.
- Foldery, siatka lub lista, wyszukiwanie, sortowanie, podglądy; przeglądarka zdjęć, wideo, audio, PDF i tekstu.
- **Przeciągnij** plik (przytrzymaj i przesuń) na folder lub na ścieżkę u góry, aby go przenieść.
- **Zaznacz** kilka plików, aby przenieść, wysłać lub usunąć je naraz. **Wyślij na czat** zwraca plik do Telegrama.
- Jeden plik może mieć do 20 MB (limit botów Telegrama).
- Własne foldery mają kolor i obrazek (Android, pobrane, dokumenty, gry…). **Etykiety**: ⋯ przy pliku → Etykiety; dotknij etykiety u góry, aby zobaczyć jej pliki."""),
   ru=("Диск", """Файлы хранятся в Telegram, YanOS раскладывает их по папкам.
- **Входящие**: всё, что вы отправляете боту. Положите файл в папку — и чат с ботом очистится.
- Папки, сетка или список, поиск, сортировка, превью; просмотр фото, видео, аудио, PDF и текста.
- **Перетащите** файл (зажмите и ведите) на папку или на путь сверху, чтобы переместить его.
- **Выделите** несколько файлов, чтобы переместить, отправить или удалить их разом. **Отправить в чат** возвращает файл в Telegram.
- Один файл — до 20 МБ (ограничение ботов Telegram).
- Своим папкам можно дать цвет и значок (Android, загрузки, документы, игры…). **Метки**: ⋯ у файла → «Метки»; нажмите метку вверху — увидите все её файлы."""),
   uk=("Диск", """Файли зберігаються в Telegram, YanOS розкладає їх по папках.
- **Вхідні**: усе, що ви надсилаєте боту. Покладіть файл у папку — і чат із ботом очиститься.
- Папки, сітка або список, пошук, сортування, прев'ю; перегляд фото, відео, аудіо, PDF і тексту.
- **Перетягніть** файл (затисніть і ведіть) на папку або на шлях угорі, щоб перемістити його.
- **Виділіть** кілька файлів, щоб перемістити, надіслати чи видалити їх разом. **Надіслати в чат** повертає файл у Telegram.
- Один файл — до 20 МБ (обмеження ботів Telegram).
- Своїм папкам можна дати колір і значок (Android, завантаження, документи, ігри…). **Мітки**: ⋯ біля файлу → «Мітки»; натисніть мітку вгорі — побачите всі її файли."""))

_a("music", "apps", "music", "t_music",
   en=("Music", "- Upload tracks or send audio to the bot — they appear in Music.\n- Make playlists, shuffle, repeat.\n- The player stays with you in every app and game: the equalizer in the top bar opens it."),
   pl=("Muzyka", "- Prześlij utwory lub wyślij audio botowi — pojawią się w Muzyce.\n- Twórz playlisty, odtwarzaj losowo i w pętli.\n- Odtwarzacz zostaje z Tobą w każdej aplikacji i grze: korektor na górnym pasku go otwiera."),
   ru=("Музыка", "- Загрузите треки или отправьте аудио боту — они появятся в Музыке.\n- Плейлисты, перемешивание, повтор.\n- Плеер остаётся с вами в любом приложении и игре: эквалайзер в верхней панели открывает его."),
   uk=("Музика", "- Завантажте треки або надішліть аудіо боту — вони з'являться в Музиці.\n- Плейлисти, перемішування, повтор.\n- Плеєр лишається з вами в будь-якому застосунку та грі: еквалайзер у верхній панелі відкриває його."))

_a("books", "apps", "books", "t_books",
   en=("Books", """A shelf for your own books and a comfortable reader.
## Adding
- **+** → from the device or from Drive. Formats: **EPUB, FB2** (also .fb2.zip), **PDF** (its text, without the page layout), **TXT, HTML**. Up to 20 MB per book.
- A book is prepared once — from a few seconds to a minute. The original file is kept too.
- Books with DRM protection and scanned PDFs without a text layer can not be opened.
## Reading
- Tap the right or left edge (or swipe) to turn pages; tap the middle to show the controls.
- **Aa**: text size, font, line spacing, margins, alignment, theme (light, sepia, dark, black) and pages or scrolling.
- The list icon opens the contents and your bookmarks; the pin adds a bookmark.
- YanOS remembers where you stopped — on every device. **Continue reading** on Home opens the book at that place.
## On the shelf
Filters (reading, not started, finished), sorting and search. **⋯** on a book: edit the title and author, mark as read, download the original (browser), delete."""),
   pl=("Książki", """Półka na Twoje książki i wygodny czytnik.
## Dodawanie
- **+** → z urządzenia lub z Dysku. Formaty: **EPUB, FB2** (także .fb2.zip), **PDF** (sam tekst, bez układu stron), **TXT, HTML**. Do 20 MB na książkę.
- Książka jest przygotowywana raz — od kilku sekund do minuty. Oryginalny plik też zostaje.
- Nie da się otworzyć książek z zabezpieczeniem DRM ani zeskanowanych PDF bez warstwy tekstu.
## Czytanie
- Dotknij prawej lub lewej krawędzi (albo przesuń), aby przewrócić stronę; dotknij środka, aby pokazać przyciski.
- **Aa**: rozmiar tekstu, czcionka, odstępy, marginesy, wyrównanie, motyw (jasny, sepia, ciemny, czarny) oraz strony lub przewijanie.
- Ikona listy otwiera spis treści i zakładki; pinezka dodaje zakładkę.
- YanOS pamięta, gdzie skończyłeś — na każdym urządzeniu. **Czytaj dalej** na Starcie otwiera książkę w tym miejscu.
## Na półce
Filtry (czytane, nierozpoczęte, przeczytane), sortowanie i wyszukiwanie. **⋯** przy książce: zmień tytuł i autora, oznacz jako przeczytaną, pobierz oryginał (przeglądarka), usuń."""),
   ru=("Книги", """Полка для ваших книг и удобная читалка.
## Добавление
- **+** → с устройства или с Диска. Форматы: **EPUB, FB2** (и .fb2.zip), **PDF** (только текст, без вёрстки страниц), **TXT, HTML**. До 20 МБ на книгу.
- Книга готовится один раз — от пары секунд до минуты. Оригинальный файл тоже сохраняется.
- Книги с DRM-защитой и отсканированные PDF без текстового слоя открыть нельзя.
## Чтение
- Нажмите на правый или левый край (или проведите), чтобы листать; нажмите в середину, чтобы показать кнопки.
- **Aa**: размер текста, шрифт, межстрочный интервал, поля, выравнивание, тема (светлая, сепия, тёмная, чёрная) и страницы или прокрутка.
- Значок списка открывает оглавление и закладки; булавка добавляет закладку.
- YanOS помнит, где вы остановились — на любом устройстве. **Продолжить чтение** на главной открывает книгу с этого места.
## На полке
Фильтры (читаю, не начаты, прочитаны), сортировка и поиск. **⋯** у книги: изменить название и автора, отметить прочитанной, скачать оригинал (в браузере), удалить."""),
   uk=("Книги", """Полиця для ваших книг і зручна читалка.
## Додавання
- **+** → з пристрою або з Диска. Формати: **EPUB, FB2** (і .fb2.zip), **PDF** (лише текст, без верстки сторінок), **TXT, HTML**. До 20 МБ на книгу.
- Книга готується один раз — від кількох секунд до хвилини. Оригінальний файл теж зберігається.
- Книги з DRM-захистом і відскановані PDF без текстового шару відкрити не можна.
## Читання
- Натисніть на правий або лівий край (або проведіть), щоб гортати; натисніть посередині, щоб показати кнопки.
- **Aa**: розмір тексту, шрифт, міжрядковий інтервал, поля, вирівнювання, тема (світла, сепія, темна, чорна) і сторінки або прокручування.
- Значок списку відкриває зміст і закладки; шпилька додає закладку.
- YanOS пам'ятає, де ви зупинилися — на будь-якому пристрої. **Продовжити читання** на головній відкриває книгу з цього місця.
## На полиці
Фільтри (читаю, не почато, прочитано), сортування й пошук. **⋯** біля книги: змінити назву й автора, позначити прочитаною, завантажити оригінал (у браузері), видалити."""))

_a("video", "apps", "video", "t_video",
   en=("Video", "- All videos on your Drive, with a player that remembers where you stopped; next / previous at the top.\n- **Clips**: your own feed of short videos. Put them into the Clips folder (Drive or + in Video), open Clips and swipe up. Tap = sound on / off.\n- The music pauses while a video plays. Videos over 20 MB need Drive+."),
   pl=("Wideo", "- Wszystkie wideo z Dysku, z odtwarzaczem, który pamięta, gdzie skończyłeś; następne / poprzednie u góry.\n- **Klipy**: Twój kanał krótkich filmów. Włóż je do folderu Klipy (Dysk lub + w Wideo), otwórz Klipy i przesuwaj w górę. Dotknięcie = dźwięk wł. / wył.\n- Muzyka zatrzymuje się na czas wideo. Wideo ponad 20 MB wymaga Dysku+."),
   ru=("Видео", "- Все видео с Диска и плеер, который помнит, где вы остановились; следующее / предыдущее — сверху.\n- **Клипы**: ваша лента коротких видео. Положите их в папку «Клипы» (на Диске или через + в Видео), откройте Клипы и листайте вверх. Нажатие — звук вкл. / выкл.\n- Музыка на время видео ставится на паузу. Видео больше 20 МБ — с Диском+."),
   uk=("Відео", "- Усі відео з Диска й плеєр, який пам'ятає, де ви зупинилися; наступне / попереднє — угорі.\n- **Кліпи**: ваша стрічка коротких відео. Покладіть їх у папку «Кліпи» (на Диску або через + у Відео), відкрийте Кліпи й гортайте вгору. Натискання — звук увімк. / вимк.\n- Музика на час відео стає на паузу. Відео понад 20 МБ — зі Диском+."))

_a("gallery", "apps", "gallery", "t_gallery",
   en=("Gallery", """All photos and videos from your Drive, by month.
## Albums
- An album is a folder inside **Photos** on Drive. Create one in **Albums**, or hold a photo to choose several and tap the folder icon.
- In an album: **⋯** to rename it, add a subtitle or remove the album (the photos stay in Photos). In a photo: caption, album cover, download.
## Photo book
**Make a photo book** in an album: the pages are laid out by themselves (one, two or three photos a page, a cover and an end page). Swipe or tap the edges to turn pages; on a computer you see two pages at once. **⋯** changes the title and the paper or lays the pages out again.
## AI captions
The AI names the album, chooses a cover and writes short captions. The photos go as one sheet of small numbered previews — one request for every 20 photos, so a free Gemini key is enough. You check everything before it is saved."""),
   pl=("Galeria", """Wszystkie zdjęcia i wideo z Dysku, według miesięcy.
## Albumy
- Album to folder w **Zdjęciach** na Dysku. Utwórz go w **Albumach** albo przytrzymaj zdjęcie, by wybrać kilka, i dotknij ikony folderu.
- W albumie: **⋯** — zmiana nazwy, podtytuł lub usunięcie albumu (zdjęcia zostają w Zdjęciach). W zdjęciu: podpis, okładka albumu, pobieranie.
## Fotoksiążka
**Zrób fotoksiążkę** w albumie: strony układają się same (jedno, dwa lub trzy zdjęcia na stronie, okładka i strona końcowa). Przesuwaj lub dotykaj krawędzi, by przewracać strony; na komputerze widać dwie strony naraz. **⋯** zmienia tytuł i papier albo układa strony od nowa.
## Podpisy AI
AI nazywa album, wybiera okładkę i pisze krótkie podpisy. Zdjęcia idą jako jeden arkusz małych ponumerowanych podglądów — jedno zapytanie na każde 20 zdjęć, więc wystarczy darmowy klucz Gemini. Wszystko sprawdzasz przed zapisaniem."""),
   ru=("Галерея", """Все фото и видео с Диска по месяцам.
## Альбомы
- Альбом — это папка внутри **«Фото»** на Диске. Создайте его во вкладке **«Альбомы»** или удерживайте фото, чтобы выбрать несколько, и нажмите значок папки.
- В альбоме: **⋯** — переименовать, добавить подзаголовок или убрать альбом (фото останутся в «Фото»). В фото: подпись, обложка альбома, скачать.
## Фотокнига
**Сделать фотокнигу** в альбоме: страницы раскладываются сами (одно, два или три фото на странице, обложка и последняя страница). Листайте свайпом или нажатием по краям; на компьютере видно сразу две страницы. **⋯** меняет название и бумагу или раскладывает страницы заново.
## Подписи AI
AI придумывает название альбома, выбирает обложку и пишет короткие подписи. Фото уходят одним листом маленьких пронумерованных превью — один запрос на каждые 20 фото, поэтому хватает бесплатного ключа Gemini. Перед сохранением вы всё проверяете."""),
   uk=("Галерея", """Усі фото й відео з Диска за місяцями.
## Альбоми
- Альбом — це папка всередині **«Фото»** на Диску. Створіть його у вкладці **«Альбоми»** або утримуйте фото, щоб вибрати кілька, і натисніть значок папки.
- В альбомі: **⋯** — перейменувати, додати підзаголовок або прибрати альбом (фото залишаться у «Фото»). У фото: підпис, обкладинка альбому, завантажити.
## Фотокнига
**Зробити фотокнигу** в альбомі: сторінки розкладаються самі (одне, два або три фото на сторінці, обкладинка й остання сторінка). Гортайте свайпом або натисканням по краях; на комп'ютері видно одразу дві сторінки. **⋯** змінює назву й папір або розкладає сторінки заново.
## Підписи AI
AI придумує назву альбому, вибирає обкладинку й пише короткі підписи. Фото йдуть одним аркушем маленьких пронумерованих прев'ю — один запит на кожні 20 фото, тож вистачає безкоштовного ключа Gemini. Перед збереженням ви все перевіряєте."""))

_a("assistant", "apps", "assistant", "t_assistant",
   en=("Assistant", """An AI that works with your YanOS: tasks, calendar, notes, money, food and workouts — in the apps you have.
## What to write
- Plan: "Tomorrow at 10 a call with Anna, remind me 15 minutes before".
- Several things at once: "Add tasks: buy milk, pay rent by Friday, call the bank".
- Ask about your data: "How much did I spend on food this month?", "What do I have on Thursday?".
- Log: "Lunch: borscht and bread", "Ran 5 km in 30 minutes".
After changes it lists what it did (the chips under the answer). The trash icon clears the conversation.
## What it needs
An AI key in the **AI keys** app (a Gemini key is free).
## What it can see
Only your own data and only in your apps: every action runs as you, and the server never lets it reach other people's data. Your messages and the data needed for the answer go to the provider of your key."""),
   pl=("Asystent", """AI, które pracuje z Twoim YanOS: zadania, kalendarz, notatki, finanse, jedzenie i treningi — w aplikacjach, które masz.
## Co pisać
- Planuj: „Jutro o 10 rozmowa z Anną, przypomnij 15 minut wcześniej”.
- Kilka rzeczy naraz: „Dodaj zadania: kupić mleko, zapłacić czynsz do piątku, zadzwonić do banku”.
- Pytaj o dane: „Ile wydałem na jedzenie w tym miesiącu?”, „Co mam w czwartek?”.
- Zapisuj: „Obiad: barszcz i chleb”, „Biegałem 5 km w 30 minut”.
Po zmianach pokazuje, co zrobił (etykiety pod odpowiedzią). Kosz czyści rozmowę.
## Czego potrzebuje
Klucza AI w aplikacji **Klucze AI** (klucz Gemini jest darmowy).
## Co widzi
Tylko Twoje dane i tylko w Twoich aplikacjach: każda akcja działa w Twoim imieniu, a serwer nigdy nie da mu dostępu do danych innych osób. Twoje wiadomości i dane potrzebne do odpowiedzi trafiają do dostawcy Twojego klucza."""),
   ru=("Ассистент", """AI, который работает с вашим YanOS: задачи, календарь, заметки, деньги, еда и тренировки — в тех приложениях, что у вас есть.
## Что писать
- Планируйте: «Завтра в 10 созвон с Аней, напомни за 15 минут».
- Несколько дел сразу: «Добавь задачи: купить молоко, оплатить аренду до пятницы, позвонить в банк».
- Спрашивайте о данных: «Сколько я потратил на еду в этом месяце?», «Что у меня в четверг?».
- Записывайте: «Обед: борщ и хлеб», «Пробежал 5 км за 30 минут».
После изменений он показывает, что сделал (метки под ответом). Корзина очищает разговор.
## Что нужно
AI-ключ в приложении **AI ключи** (ключ Gemini бесплатный).
## Что он видит
Только ваши данные и только в ваших приложениях: каждое действие выполняется от вашего имени, и сервер никогда не пустит его к чужим данным. Ваши сообщения и данные, нужные для ответа, уходят провайдеру вашего ключа."""),
   uk=("Асистент", """AI, який працює з вашим YanOS: завдання, календар, нотатки, гроші, їжа й тренування — у тих застосунках, що у вас є.
## Що писати
- Плануйте: «Завтра о 10 дзвінок з Анею, нагадай за 15 хвилин».
- Кілька справ одразу: «Додай завдання: купити молоко, сплатити оренду до п'ятниці, зателефонувати в банк».
- Питайте про дані: «Скільки я витратив на їжу цього місяця?», «Що в мене в четвер?».
- Записуйте: «Обід: борщ і хліб», «Пробіг 5 км за 30 хвилин».
Після змін він показує, що зробив (мітки під відповіддю). Кошик очищає розмову.
## Що потрібно
AI-ключ у застосунку **AI ключі** (ключ Gemini безкоштовний).
## Що він бачить
Лише ваші дані й лише у ваших застосунках: кожна дія виконується від вашого імені, і сервер ніколи не пустить його до чужих даних. Ваші повідомлення й дані, потрібні для відповіді, надходять провайдеру вашого ключа."""))

_a("ai", "apps", "ai", "t_ai",
   en=("AI keys", """YanOS uses AI through **your own key** — you choose the provider and pay it directly (or use a free one).
## Adding a key
- **+ Add** → provider → paste the key → **Check the key**. YanOS asks the provider which models this key can use; pick one (the recommended one is first).
- Free option: a Gemini key from Google AI Studio (aistudio.google.com) — no card needed.
## Managing
Tap a key: test it, **change the model**, make it the default one, delete it.
## Where it is used
Assistant, the food estimate from text or a photo in Nutrition, and the AI chat to try a key.
## Safety
Keys are encrypted on the server, only the last four characters are ever shown, and only you can use your key.
## If something does not work
"Key not accepted" — check the key; "Model not available" — choose another model; "Limit reached" — wait or use another key."""),
   pl=("Klucze AI", """YanOS używa AI przez **Twój własny klucz** — wybierasz dostawcę i płacisz mu bezpośrednio (lub korzystasz z darmowego).
## Dodawanie klucza
- **+ Dodaj** → dostawca → wklej klucz → **Sprawdź klucz**. YanOS pyta dostawcę, których modeli może używać ten klucz; wybierz jeden (polecany jest pierwszy).
- Darmowa opcja: klucz Gemini z Google AI Studio (aistudio.google.com) — bez karty.
## Zarządzanie
Dotknij klucza: przetestuj, **zmień model**, ustaw jako domyślny, usuń.
## Gdzie jest używany
Asystent, szacowanie posiłku z tekstu lub zdjęcia w Żywieniu i czat AI do sprawdzenia klucza.
## Bezpieczeństwo
Klucze są szyfrowane na serwerze, widać tylko cztery ostatnie znaki i tylko Ty możesz używać swojego klucza.
## Gdy coś nie działa
„Klucz nie został przyjęty” — sprawdź klucz; „Model niedostępny” — wybierz inny model; „Limit wyczerpany” — poczekaj lub użyj innego klucza."""),
   ru=("AI ключи", """YanOS работает с AI через **ваш собственный ключ** — вы выбираете провайдера и платите ему напрямую (или берёте бесплатный).
## Добавление ключа
- **+ Добавить** → провайдер → вставьте ключ → **Проверить ключ**. YanOS спросит у провайдера, какие модели доступны этому ключу; выберите одну (рекомендуемая — первая).
- Бесплатный вариант: ключ Gemini из Google AI Studio (aistudio.google.com) — без карты.
## Управление
Нажмите на ключ: проверить, **сменить модель**, сделать основным, удалить.
## Где используется
Ассистент, оценка еды по тексту или фото в Питании и AI-чат для проверки ключа.
## Безопасность
Ключи зашифрованы на сервере, видны только последние четыре символа, и пользоваться вашим ключом можете только вы.
## Если не работает
«Ключ не принят» — проверьте ключ; «Модель недоступна» — выберите другую модель; «Лимит исчерпан» — подождите или используйте другой ключ."""),
   uk=("AI ключі", """YanOS працює з AI через **ваш власний ключ** — ви обираєте провайдера й платите йому напряму (або берете безкоштовний).
## Додавання ключа
- **+ Додати** → провайдер → вставте ключ → **Перевірити ключ**. YanOS запитає в провайдера, які моделі доступні цьому ключу; виберіть одну (рекомендована — перша).
- Безкоштовний варіант: ключ Gemini з Google AI Studio (aistudio.google.com) — без картки.
## Керування
Натисніть на ключ: перевірити, **змінити модель**, зробити основним, видалити.
## Де використовується
Асистент, оцінка їжі за текстом або фото в Харчуванні та AI-чат для перевірки ключа.
## Безпека
Ключі зашифровані на сервері, видно лише останні чотири символи, і користуватися вашим ключем можете лише ви.
## Якщо не працює
«Ключ не прийнято» — перевірте ключ; «Модель недоступна» — виберіть іншу модель; «Ліміт вичерпано» — зачекайте або використайте інший ключ."""))

_a("finance", "apps", "finance", "t_finance",
   en=("Finance", "- Accounts, expenses, income and transfers by category.\n- A monthly budget and the month overview: a category chart and six months of history.\n- Add an expense with **+** on Home. The currency is set in the app's settings."),
   pl=("Finanse", "- Konta, wydatki, przychody i przelewy według kategorii.\n- Miesięczny budżet i przegląd miesiąca: wykres kategorii i sześć miesięcy historii.\n- Dodaj wydatek przyciskiem **+** na Starcie. Walutę ustawisz w ustawieniach aplikacji."),
   ru=("Финансы", "- Счета, расходы, доходы и переводы по категориям.\n- Бюджет на месяц и обзор месяца: диаграмма категорий и история за полгода.\n- Расход добавляется кнопкой **+** на главной. Валюта — в настройках приложения."),
   uk=("Фінанси", "- Рахунки, витрати, доходи й перекази за категоріями.\n- Бюджет на місяць і огляд місяця: діаграма категорій та історія за пів року.\n- Витрата додається кнопкою **+** на головній. Валюта — у налаштуваннях застосунку."))

_a("calories", "apps", "calories", "t_calories",
   en=("Nutrition", "- Meals of the day with calories, protein, fat and carbs.\n- **AI estimate**: describe the food or take a photo (needs an AI key).\n- Recent foods for one-tap repeats, water, weight with a chart, a goal calculator.\n- Calories burned in Sport are added to the day's budget."),
   pl=("Żywienie", "- Posiłki dnia z kaloriami, białkiem, tłuszczami i węglowodanami.\n- **Szacowanie AI**: opisz jedzenie lub zrób zdjęcie (potrzebny klucz AI).\n- Ostatnie produkty do powtórzenia jednym dotknięciem, woda, waga z wykresem, kalkulator celu.\n- Kalorie spalone w Sporcie są dodawane do dziennego budżetu."),
   ru=("Питание", "- Приёмы пищи за день с калориями, белками, жирами и углеводами.\n- **Оценка AI**: опишите еду или сфотографируйте (нужен AI-ключ).\n- Недавние блюда для повтора в одно касание, вода, вес с графиком, калькулятор цели.\n- Калории, сожжённые в Спорте, добавляются к дневной норме."),
   uk=("Харчування", "- Прийоми їжі за день із калоріями, білками, жирами та вуглеводами.\n- **Оцінка AI**: опишіть їжу або сфотографуйте (потрібен AI-ключ).\n- Нещодавні страви для повтору одним дотиком, вода, вага з графіком, калькулятор мети.\n- Калорії, спалені в Спорті, додаються до денної норми."))

_a("sport", "apps", "sport", "t_sport",
   en=("Sport", "- Workouts: running, walking, cycling, gym, swimming, yoga and more — minutes, distance, exercises (sets × reps × kg).\n- Burned calories are counted from your weight in Nutrition.\n- The week, a 7-day chart, your streak and the history."),
   pl=("Sport", "- Treningi: bieg, spacer, rower, siłownia, pływanie, joga i inne — minuty, dystans, ćwiczenia (serie × powtórzenia × kg).\n- Spalone kalorie liczone są z Twojej wagi w Żywieniu.\n- Tydzień, wykres 7 dni, seria i historia."),
   ru=("Спорт", "- Тренировки: бег, ходьба, велосипед, зал, плавание, йога и другие — минуты, дистанция, упражнения (подходы × повторы × кг).\n- Сожжённые калории считаются по вашему весу из Питания.\n- Неделя, график за 7 дней, серия и история."),
   uk=("Спорт", "- Тренування: біг, ходьба, велосипед, зал, плавання, йога та інші — хвилини, дистанція, вправи (підходи × повтори × кг).\n- Спалені калорії рахуються за вашою вагою з Харчування.\n- Тиждень, графік за 7 днів, серія та історія."))

_a("site", "apps", "site", "t_site",
   en=("My site", """Your own web page built from blocks.
- First ask for an address; the administrator approves it.
- **Studio**: on a computer — blocks on the left, live preview (computer, tablet, phone) in the middle, settings of the chosen block or the design on the right. On a phone the same as pages.
- Pictures come from Drive. Themes and block styles change the look. Blog posts are written in the same place.
- Changes save themselves; **Publish** puts them online. Statistics show visits without cookies."""),
   pl=("Moja strona", """Twoja własna strona z bloków.
- Najpierw poproś o adres; administrator go zatwierdzi.
- **Studio**: na komputerze — bloki po lewej, podgląd na żywo (komputer, tablet, telefon) pośrodku, ustawienia wybranego bloku lub wyglądu po prawej. Na telefonie to samo jako strony.
- Obrazy pochodzą z Dysku. Motywy i style bloków zmieniają wygląd. Wpisy bloga piszesz w tym samym miejscu.
- Zmiany zapisują się same; **Opublikuj** wystawia je online. Statystyki pokazują wizyty bez plików cookie."""),
   ru=("Мой сайт", """Ваша собственная страница из блоков.
- Сначала запросите адрес; администратор его одобрит.
- **Студия**: на компьютере — блоки слева, живой предпросмотр (компьютер, планшет, телефон) в центре, настройки выбранного блока или оформления справа. На телефоне то же самое по страницам.
- Картинки берутся с Диска. Темы и стили блоков меняют вид. Посты блога пишутся там же.
- Изменения сохраняются сами; **Опубликовать** выкладывает их. Статистика показывает посещения без cookie."""),
   uk=("Мій сайт", """Ваша власна сторінка з блоків.
- Спочатку попросіть адресу; адміністратор її схвалить.
- **Студія**: на комп'ютері — блоки ліворуч, живий перегляд (комп'ютер, планшет, телефон) у центрі, налаштування вибраного блоку чи оформлення праворуч. На телефоні те саме по сторінках.
- Зображення беруться з Диска. Теми та стилі блоків змінюють вигляд. Пости блогу пишуться там само.
- Зміни зберігаються самі; **Опублікувати** викладає їх. Статистика показує відвідування без cookie."""))


def articles(lang: str, can) -> list[dict]:
    """Articles in the user's language (English if missing) that this person may read; can(app) -> bool."""
    out = []
    for aid, (group, app, icon, texts) in ARTICLES.items():
        if app and not can(app):
            continue
        title, body = texts.get(lang) or texts["en"]
        out.append({"id": aid, "group": group, "app": app, "icon": icon, "title": title, "body": body})
    return out
