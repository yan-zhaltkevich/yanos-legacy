# YanOS: developer guide

This kit is for people the YanOS owner has given a **developer account**. With it you make your own apps and games
for YanOS and send them for review right from YanOS. The owner looks at every version and either publishes it or
sends it back with a comment.

The kit contains:

| File | What for |
|---|---|
| `README.md` | this guide (Russian: `README.ru.md`) |
| `RULES.md` | what the owner checks and why versions are sent back (Russian: `RULES.ru.md`) |
| `PROMPT_APP.md` | a ready prompt for any AI (ChatGPT, Claude, Gemini…) (Russian: `PROMPT_APP.ru.md`) |
| `yanos-pack.py` | packs the AI's answer into a ZIP and checks it |
| `APPS.md` | the SDK, the YanOS style and security in detail |
| `example-minesweeper/` | a finished example game: minesweeper with levels, records and saves |

## 1. What a YanOS app is

YanOS is a personal platform: tasks, notes, chats, a drive, games. People open it in Telegram and in a browser, on a
phone and on a computer. To them your app looks like every other one: an icon on the home screen, it opens inside
YanOS with the "Powered by YanOS" splash, YanOS music keeps playing, and there is an exit button at the top.

Technically it is a **static site with no server**: `index.html` plus JavaScript, CSS and images in one ZIP.

- It lives at its own address, `https://play-<id>.example.com/`, apart from YanOS. YanOS cookies, data and pages
  are out of its reach.
- It talks to YanOS only through the **SDK** (`/_yanos/sdk.js`): the player's name and language, theme, saves,
  records, vibration, exit.
- A strict page policy: your own files and three CDNs (`cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`)
  plus Google Fonts. The browser blocks requests to other sites, forms and embedded foreign pages.
- Only people the owner has given access can open it (free, for Telegram Stars, or by subscription).

Apps with their own server (online, with a database) cannot be uploaded through a developer account, only ZIPs.

## 2. Quick start with an AI

1. Open any AI chat, paste the whole of `PROMPT_APP.md` and describe your idea at the end.
2. Save the AI's whole answer into a text file, for example `answer.txt`.
3. Build the ZIP (Python 3.8+ is needed, nothing to install):
   ```bash
   python yanos-pack.py answer.txt
   ```
   The script checks the answer and builds `<id>.zip`. If it prints `error:`, send the errors to the AI and ask it
   to send all the files again in full.
4. Unzip it into a folder and double-click `index.html`: without YanOS the SDK uses the browser's storage and the
   player is "Guest". Almost everything can be checked this way.
5. In YanOS: **Settings → For developers → Send a new app** and pick the ZIP.
6. Wait for a message: "published", or "sent back" with what to fix.

You can do it without an AI too: see `example-minesweeper/` and the SDK below.

## 3. What goes into the ZIP

```
my-game.zip
├── index.html      ← required
├── yanos.json      ← title, icon, category, description, devices, version
├── icon.svg        ← the icon (SVG is best; or icon.png 512×512)
├── game.js, style.css, images/, sounds/ …
```

Paths inside are relative only. You may zip the whole folder. Limits: ZIP up to 60 MB, unpacked up to 200 MB,
up to 3000 files.

`yanos.json`:

```json
{
  "id": "space-runner",
  "title": { "en": "Space Runner", "pl": "Kosmiczny bieg", "ru": "Космический бег", "uk": "Космічний біг" },
  "icon": "🚀",
  "category": "games",
  "description": { "en": "Fly between asteroids", "pl": "…", "ru": "…", "uk": "…" },
  "needs": "both",
  "version": "1.0"
}
```

- `id`: lowercase Latin letters, digits and hyphens. It becomes the address `play-<id>`. It never changes after
  publishing.
- `category`: `games` or `apps` (also `productivity`, `finance`, `health`, `files`, `social`, `ai`, `web`).
- `needs` — which devices the app is made for. The store shows it, and the owner may change it when publishing:
  - `both` — universal: works well on phones and on computers (the best choice);
  - `phone` — made for phones (touch, portrait); on a computer it still opens, with a note;
  - `desktop` — computer only (mouse, keyboard, big screen); phones are warned before opening;
  - `landscape` — needs a horizontal screen; phones are asked to turn.
- `version`: raise it with every update (`1.0` → `1.1`) so the owner sees what changed.

## 4. SDK

```html
<script src="/_yanos/sdk.js"></script>
<script>
  const { user, theme, inYanOS } = await YanOS.ready();      // user.name, user.lang: ru | en | pl | uk; theme: light | dark
  await YanOS.storage.set("save", { level: 3, coins: 120 }); // JSON up to 64 KB, per person, on all their devices
  const save = await YanOS.storage.get("save");              // null if nothing yet
  await YanOS.scores.submit("main", 1200);                   // a record (higher is better)
  await YanOS.scores.submit("time", 42.5, { lower: true });  // a time (lower is better)
  const { top } = await YanOS.scores.top("main");            // [{ name, score, me }] up to 20 rows
  YanOS.haptic("light");                                     // vibration: light | ok | select
  YanOS.close();                                             // back to YanOS
</script>
```

Players appear in tables only by their game nicknames: your app never gets real names or Telegram accounts.

## 5. Making it feel native

- **Keep the top 56 px empty**: the YanOS button lives there.
- **4 languages** (`en`, `pl`, `ru`, `uk`) by `user.lang`, falling back to `en`.
- **Light and dark theme** by `theme`.
- **The devices you promise in `needs`**: from 320 px, touch as well as mouse and keyboard, `100dvh` instead of
  `100vh`, `env(safe-area-inset-bottom)` at the bottom.
- **Calm design**: the palette and sizes are in `APPS.md` and `PROMPT_APP.md`. Your own in-page windows instead of
  `alert`/`confirm`/`prompt`.
- **Sound** only with an "off" button; YanOS music is not interrupted.
- **Pause** while the app is hidden (`document.hidden`); no endless heavy animations, so phones do not heat up.

## 6. Tips

**Devices**
- Design for a phone first, then let the layout grow: a centred column up to ~720 px, or a side panel on wide screens.
  A universal app (`needs: "both"`) reaches the most people.
- Use `@media (hover: hover)` for hover effects and `pointer` events for input: one code path for touch and mouse.
- Buttons at least 44×44 px; keep important controls within thumb reach at the bottom of a phone screen.
- Test at 320, 390 and 1440 px wide (browser DevTools → device toolbar), in both themes.
- For a game, add keyboard controls on computers (arrows/WASD, Space, Esc for pause) and on-screen controls on phones.

**Performance**
- Draw with `requestAnimationFrame` and only when something changes; stop the loop while paused or hidden.
- Scale a `<canvas>` by `devicePixelRatio`, but cap it at 2 — a 3× canvas is slow on cheap phones.
- Compress images, prefer SVG; load big assets only when they are needed.
- Generate sounds with Web Audio instead of shipping audio files: it is small and loads instantly.

**Saves and records**
- Save little and often (after a level, on `visibilitychange`), not every frame.
- Keep a `v` field in the save; when the format changes, convert old saves instead of dropping them.
- One record table per mode (`"easy"`, `"hard"`), named once and never renamed.

**Before you send**
- Run `python yanos-pack.py` even if you wrote the code yourself: it catches the common mistakes.
- Play it from start to finish on a real phone: inside YanOS it opens from the address in your developer page.
- Write in the update comment what changed: reviews go faster.

## 7. Updates

**For developers → My published apps → Send an update.** A new version is reviewed too. Once published it reaches
everyone who has the app at once. Players' saves and records stay as long as you keep the `storage` keys and the
record table names. If you change the save format, read the old one and convert it.

Up to 3 versions can wait for review at once. You can withdraw one that is no longer needed.

## 8. Price and access

The owner sets the price (free, Telegram Stars once or by subscription), the Store carousel and who can use the app.
After publishing, a new app first opens only for you, so you can check it inside YanOS.

## 9. Questions

- **Can I have my own server or database?** Not through a developer account. For anything shared between players
  there is `YanOS.scores`. If you truly need a server, write to the owner.
- **Can I use libraries (Phaser, PixiJS, Three.js)?** Yes, from the three CDNs with an exact version, or as files
  inside the ZIP.
- **Why doesn't `fetch` to my site work?** The page policy forbids it, by design.
- **Where do I see what's wrong?** In a desktop browser: F12 → Console, inside YanOS and when opening `index.html`.
