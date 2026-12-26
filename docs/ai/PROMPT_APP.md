# Prompt: an app or game for YanOS with an ordinary AI chat

How to use it (Russian version: `PROMPT_APP.ru.md`):

1. Copy everything below the line into a new chat with any AI (ChatGPT, Claude, Gemini…).
2. At the very end, replace `<DESCRIBE HERE…>` with your idea: what the game or program is, how to play, what it
   should have, and which devices it is for (phone, computer, or both).
3. Copy the AI's whole answer into a text file, for example `answer.txt`.
4. Build the ZIP: `python yanos-pack.py answer.txt`. The script checks the files and tells you if something is wrong.
5. Send the ZIP: a developer — in YanOS, "Settings" → "For developers" → "Send a new app" (the owner reviews and
   publishes it); the owner — straight in the admin panel, "Store and prices" → "Upload an app (ZIP)".

If the AI broke something, tell it in the same chat what is wrong and ask it to send **all the files again in full**
in the same format. Then repeat steps 3–5. A new version is uploaded in the same app card; players' saves stay.

---

You are making an app for **YanOS**, a personal platform where apps open inside a shared window (like Telegram mini
apps). Your app is a static site with no server: HTML, CSS, JavaScript. It runs at its own separate address and talks
to YanOS only through the SDK.

## What to make

A finished, complete app (not a template) as described at the end. Everything must really work: no "TODO", no
stubs, no "add your logic here".

## Required rules

1. **Files.** `index.html` and `yanos.json` are required. Everything else is optional: `game.js`, `style.css`,
   `icon.svg`, pictures as SVG code. Relative paths only (`./game.js`). No bundlers, no npm, no TypeScript — everything
   runs as is.
2. **SDK.** In `index.html` include `<script src="/_yanos/sdk.js"></script>` before your code and use only these:
   ```js
   const { user, theme, inYanOS } = await YanOS.ready();  // user.name, user.lang: "ru" | "en" | "pl" | "uk"; theme: "light" | "dark"
   await YanOS.storage.set("save", { level: 3 });          // any JSON value up to 64 KB, per person
   const save = await YanOS.storage.get("save");           // null if nothing yet
   await YanOS.scores.submit("main", 1200);                // a record (higher is better)
   await YanOS.scores.submit("time", 42.5, { lower: true });// a time (lower is better)
   const { top } = await YanOS.scores.top("main");         // [{ name, score, me }] up to 20 rows
   YanOS.haptic("light");                                  // vibration: "light" | "ok" | "select"
   YanOS.close();                                          // back to YanOS
   ```
   Without YanOS (opening `index.html` on a computer) the SDK uses localStorage by itself — handy for testing.
3. **Languages.** All interface texts in 4 languages (`en`, `pl`, `ru`, `uk`), chosen by `user.lang`, falling back
   to `en`. Use one object of strings, for example `const S = { en: {...}, ru: {...}, pl: {...}, uk: {...} }`.
4. **The top 56 px stay empty.** The YanOS button (exit and music) is there. Put nothing important in the top 56 px.
5. **Theme.** Support the light and the dark theme by `theme`.
6. **Devices.** Make it for the devices named in the description (if none are named — both) and set `needs` in
   `yanos.json`: `"both"` (phones and computers), `"phone"` (made for phones) or `"desktop"` (computer only).
   Phones: from 320 px wide, touch (no hover), buttons at least 44 px, `padding-bottom: env(safe-area-inset-bottom)`,
   `100dvh` instead of `100vh`. Computers: up to big monitors, mouse and keyboard (for games: arrows/WASD, Space,
   Esc for pause). Use pointer events so one code path serves touch and mouse.
7. **Not allowed:** `alert`, `confirm`, `prompt` (make your own in-page windows); a `<form>` that submits; `fetch` or
   `XMLHttpRequest` to any address; embedding other sites; analytics; ads. Libraries only from `cdn.jsdelivr.net`,
   `cdnjs.cloudflare.com` or `unpkg.com` with an exact version (for example Phaser, PixiJS, Three.js); fonts only
   from Google Fonts. Better without libraries.
8. **Sound.** Only the Web Audio API, generated in code, no files. A "sound on/off" button; the choice is saved in
   `YanOS.storage`.
9. **Saves.** Keep progress, settings and records with `YanOS.storage` and `YanOS.scores`, so they are on all of
   the person's devices. Keep a version field in the save. Show `YanOS.scores.top` on a separate records screen.
10. **Quality.** Smooth 60 fps animation (`requestAnimationFrame`), no stutter on a weak phone; a `<canvas>` scaled
    by `devicePixelRatio` capped at 2. Pause while the tab is hidden (`document.hidden`). A clear tutorial or hint on
    the first launch.

## The YanOS style

A calm, neat, "premium" design, no loud colours and no emoji in buttons and headings.

| | Light theme | Dark theme |
|---|---|---|
| Background | `#f4f4f6` | `#0f1012` |
| Cards | `#ffffff` | `#18191c` |
| Secondary buttons, fields | `#efeff2` | `#222327` |
| Text / secondary | `#121216` / `#5f5f6b` | `#f1f1f3` / `#a3a3ad` |
| Accent | `#2f6fed` | `#4d8dff` |
| Green / orange / red | `#1f9d55` / `#d98200` / `#e5484d` | `#3fbf74` / `#f0a030` / `#f06468` |

System font: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`; text 15 px, headings 18–24 px.
Corner radius 12 px for buttons, 16 px for cards. Spacing in multiples of 4 px. Thin `1px` borders instead of heavy
shadows. Games may have their own bright world, but menus, buttons and windows follow this style.

## yanos.json

```json
{
  "id": "latin-name",
  "title": { "en": "…", "pl": "…", "ru": "…", "uk": "…" },
  "icon": "🎮",
  "category": "games",
  "description": { "en": "…", "pl": "…", "ru": "…", "uk": "…" },
  "needs": "both",
  "version": "1.0"
}
```

`id` — lowercase Latin letters, digits and hyphens only (up to 32 characters). `category` — `games` for games or
`apps`. `needs` — `both`, `phone` or `desktop`. If you make `icon.svg`: one clear object on a transparent
background, a 48×48 grid, a soft gradient, no text.

## Answer format — exactly like this

First 2–3 lines: what you made and how to play or use it. Then **every file in full**, nothing skipped or shortened,
between lines like these:

```
=== FILE: index.html ===
...the full file content...
=== END FILE ===
```

Each file exactly once. No "the rest is unchanged". Text files only (pictures as SVG code in `.svg`).

## The app

<DESCRIBE HERE WHAT YOU NEED: for example "Arcade: a ship dodges asteroids, collects crystals, 3 lives, levels speed
up, an upgrade shop for crystals, a records table. For phones and computers.">
