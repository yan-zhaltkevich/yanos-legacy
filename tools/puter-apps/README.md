# YanOS Edition apps

32 apps from [The Everything Project](https://github.com/HeyPuter/everything) by Puter (MIT; Spreadsheets and Video
Editor are AGPL-3.0), made to run inside YanOS as apps without a server. They were written for Puter's cloud
(Puter.js: sign-in, key-value store, files, AI…); in YanOS that cloud is YanOS itself:

| Puter.js | YanOS Edition (`core/yanos_core/web/puter.js` + `staticapps.AppData`) |
|---|---|
| `puter.auth` | the YanOS user (games nickname; the app never learns the Telegram id) |
| `puter.kv` | the app's key-value store on its own address, per person (1 MB a value, 10 000 keys) |
| `puter.fs` | the app's files on the Pi, per person (95 MB a file, 512 MB in all) |
| `puter.ui` open / save dialogs | YanOS dialogs: this computer, the app's files, **YanOS Drive** (Telegram) |
| `puter.ai`, workers, hosting, peer, e-mail | not available ("Not available in YanOS Edition"); online play is off |

The apps' own code is not edited. `pack.py` swaps the Puter.js address for `/_yanos/puter.js`, removes visitor
analytics, adds `yanos.json` (names in 4 languages, category, "made for a computer", credits), the icon, the licence,
`NOTICE.txt`, translations and, for the AGPL apps, `source.zip`.

## Build and upload

```bash
bash tools/puter-apps/build.sh
```

Needs git, Node.js 22+ and Python 3 with Pillow. The ZIPs land in `tools/puter-apps/out/zips/` (not in git). In the
admin: **Store and prices → Upload an app (ZIP)**, pick all ZIPs at once. A ZIP of an app that is already there
becomes its new version (data of the people stays). Who may use them: as for any app ("Groups and access").

Try them on this computer before uploading (the real YanOS server code, no Telegram):

```bash
python tools/puter-apps/devserver.py --zips tools/puter-apps/out/zips
```

then open `http://os.yan.localhost:8790/__dev` (YanOS with the apps) or one app alone:
`http://play-<id>.yan.localhost:8790/__dev?lang=ru`.

## Languages

`puter.js` swaps the app's English texts for the person's language as they appear on the page (also titles,
placeholders, tooltips). The texts come from `i18n/<id>/<lang>.json`:

1. `extract.py --src <everything>/src` collects the texts of each app into `i18n/<id>/texts.json` (texts and texts with
   changing parts, "patterns").
2. Hand translations: `i18n/_hand/*.txt` (shared by all apps) and `i18n/<id>/hand.txt` (one app), lines
   `English | Russian | Ukrainian | Polish | English for YanOS`; `build_hand.py` turns them into JSON.
3. `mt.py` writes the files of each app: hand translations first; Polish also from the offline machine translator
   (Argos Translate, cached in `i18n/_mt/`). Russian and Ukrainian come only from hand translations: the machine
   models mangle short interface words.

Today: Polish fully; Russian and Ukrainian — the games fully, plus ~1 700 common texts (menus, buttons, dialogs) in every
app. The rest stays English until translated: add lines to `i18n/_hand/*.txt`, run `build_hand.py`, `mt.py`, `pack.py`.
English gets one change: the words about Puter (for example "Save to Puter") speak about YanOS.

## Rules

- Never edit the apps' code by hand; everything goes through `pack.py`, `puter.js` and the dictionaries.
- A new Puter release: change `commit` in `apps.json`, run `extract.py` and `mt.py`, then `build.sh`.
- `"eval": true` in `apps.json` lets one app build code at run time (3D Studio needs it); nothing else changes for it.
- Credits stay visible: the store page and the YanOS menu of the app name the authors, the licence and the source.
