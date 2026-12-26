// The page of AOSP Launcher MDL: texts in four languages (the browser's by default, the choice remembered).
(() => {
  const T = {
    en: { by: "by Ligo6", lead: "The classic Android home screen in the spirit of KitKat — fast, light and clutter-free.", dl: "Download APK", req: "Android 13 or newer · free · no ads", f1h: "Just like KitKat", f1p: "Pages, a dock with the apps button, folders, widgets. Dock styles of 4.2, 4.4 and 5.0.", f2h: "18 icon shapes", f2p: "AOSP, MIUI, Nubia, squircle, circle, teardrop, flower — or no shape, as the developer made it.", f3h: "Handy search", f3p: "Finds apps without accents and remembers the ones you opened lately.", f4h: "Updates itself", f4p: "About → Check for updates: downloads and installs the new version.", howh: "How to install", s1: "Tap “Download APK” on your phone.", s2: "Open the file and allow installing from the browser.", s3: "Press Home and choose AOSP Launcher MDL." },
    pl: { by: "od Ligo6", lead: "Klasyczny ekran główny Androida w duchu KitKata — szybki, lekki i bez zbędności.", dl: "Pobierz APK", req: "Android 13 lub nowszy · za darmo · bez reklam", f1h: "Jak w KitKacie", f1p: "Strony, dok z przyciskiem menu, foldery, widżety. Style doku 4.2, 4.4 i 5.0.", f2h: "18 kształtów ikon", f2p: "AOSP, MIUI, Nubia, squircle, koło, kropla, kwiat — albo bez kształtu, jak zrobił twórca.", f3h: "Wygodne wyszukiwanie", f3p: "Znajduje bez polskich znaków i pamięta ostatnio otwierane aplikacje.", f4h: "Aktualizuje się sam", f4p: "O launcherze → Sprawdź aktualizacje: pobierze i zainstaluje nową wersję.", howh: "Jak zainstalować", s1: "Dotknij „Pobierz APK” na telefonie.", s2: "Otwórz plik i zezwól na instalację z przeglądarki.", s3: "Naciśnij Ekran główny i wybierz AOSP Launcher MDL." },
    ru: { by: "от Ligo6", lead: "Классический домашний экран Android в духе KitKat — быстрый, лёгкий и без лишнего.", dl: "Скачать APK", req: "Android 13 и новее · бесплатно · без рекламы", f1h: "Как в KitKat", f1p: "Страницы, док с кнопкой меню, папки, виджеты. Стили дока 4.2, 4.4 и 5.0.", f2h: "18 форм иконок", f2p: "AOSP, MIUI, Nubia, сквиркл, круг, капля, цветок — или без формы, как задумал разработчик.", f3h: "Удобный поиск", f3p: "Находит без польских и других диакритических букв, помнит недавние приложения.", f4h: "Обновления сами", f4p: "«О лаунчере» → «Проверить обновления»: скачает и установит новую версию.", howh: "Как установить", s1: "Нажмите «Скачать APK» на телефоне.", s2: "Откройте файл и разрешите установку из браузера.", s3: "Нажмите «Домой» и выберите AOSP Launcher MDL." },
    uk: { by: "від Ligo6", lead: "Класичний головний екран Android у дусі KitKat — швидкий, легкий і без зайвого.", dl: "Завантажити APK", req: "Android 13 і новіше · безкоштовно · без реклами", f1h: "Як у KitKat", f1p: "Сторінки, док із кнопкою меню, теки, віджети. Стилі доку 4.2, 4.4 і 5.0.", f2h: "18 форм іконок", f2p: "AOSP, MIUI, Nubia, сквіркл, коло, крапля, квітка — або без форми, як задумав розробник.", f3h: "Зручний пошук", f3p: "Знаходить без діакритичних літер і пам'ятає нещодавні застосунки.", f4h: "Оновлюється сам", f4p: "«Про лаунчер» → «Перевірити оновлення»: завантажить і встановить нову версію.", howh: "Як встановити", s1: "Натисніть «Завантажити APK» на телефоні.", s2: "Відкрийте файл і дозвольте встановлення з браузера.", s3: "Натисніть «Додому» й оберіть AOSP Launcher MDL." },
  };
  let saved = null;
  try { saved = localStorage.getItem("lang"); } catch (e) {}
  const guess = (navigator.language || "en").slice(0, 2);
  let lang = T[saved] ? saved : T[guess] ? guess : "en";
  function apply() {
    document.documentElement.lang = lang;
    for (const el of document.querySelectorAll("[data-t]")) { const v = T[lang][el.dataset.t]; if (v) el.textContent = v; }
    for (const b of document.querySelectorAll(".lang button")) b.classList.toggle("on", b.dataset.lang === lang);
  }
  for (const b of document.querySelectorAll(".lang button")) b.addEventListener("click", () => {
    lang = b.dataset.lang; try { localStorage.setItem("lang", lang); } catch (e) {} apply();
  });
  apply();
})();
