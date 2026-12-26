# Third-party notices

YanOS uses the following third-party software. All of them allow commercial use. Their licenses are kept here
as required. Nothing from them is modified.

## Python packages (installed from PyPI, not vendored)

| Package | License |
|---|---|
| starlette, uvicorn, httpx, httpcore, websockets, idna, click | BSD-3-Clause |
| anyio, h11, wsproto, cffi | MIT |
| cryptography | Apache-2.0 OR BSD-3-Clause |
| pycparser | BSD-3-Clause |
| pypdf (text of PDF books) | BSD-3-Clause |
| Pillow (small previews of photos) | MIT-CMU (HPND) |
| certifi | MPL-2.0 (used unmodified) |
| typing_extensions | PSF-2.0 |
| pytest (tests only) | MIT |

## Runtime software on the server (installed separately, not part of this repository)

| Software | License |
|---|---|
| Node.js | MIT |
| cloudflared | Apache-2.0 |
| Python | PSF-2.0 |

## Icons

Several UI icons (arrow, play, stop, refresh, document, people, link, history, logout, terminal, person-add,
eye, apps, etc.) are SVG paths from **Material Icons** by Google, licensed under the Apache License 2.0:
https://github.com/google/material-design-icons — https://www.apache.org/licenses/LICENSE-2.0

The YanOS logo and wordmark (`core/yanos_core/wordmark.py` -> `logo.svg`, PNG icons) and the app icons
(`core/yanos_core/web/launcher/icons.js`) are original work of this repository.

## Telegram

The Mini App integration loads Telegram's official `telegram-web-app.js` from telegram.org at runtime, as
documented by Telegram for Mini Apps. Telegram's name and logo are trademarks of Telegram; YanOS does not use
the Telegram logo. The look of the interface ("in the style of Telegram for Android": colours, list layout)
is original CSS written for this repository.

## Fonts

No font files are shipped. The CSS asks the browser for the system font (Roboto on Android, Segoe UI on Windows,
San Francisco on Apple devices).

## Intro voice

`core/yanos_core/web/intro.mp3` ("Powered by YanOS") was synthesized with the Kokoro-82M text-to-speech model
(hexgrad/Kokoro-82M, Apache License 2.0) through kokoro-onnx (MIT), then slowed, warmed and given a soft reverb.
The audio itself is YanOS's own; the model is not shipped.

## YanOS Edition apps (tools/puter-apps)

32 apps of The Everything Project by Puter Technologies Inc. (https://github.com/HeyPuter/everything, pinned commit in
`tools/puter-apps/apps.json`) are packed as "YanOS Edition" apps by `tools/puter-apps/pack.py`. They are not stored in
this repository: the packer builds them from the original source. Their own code is not edited; YanOS swaps Puter.js for
`core/yanos_core/web/puter.js` and adds translations, a manifest and a smaller copy of the icon. Each ZIP carries the
original licence (LICENSE) and a NOTICE.txt saying what changed; the store page and the app menu name the authors and
link the source.

| Apps | License |
|---|---|
| 30 apps (games, office, finance, business, creative tools) | MIT |
| Spreadsheets (spreadsheet), Video Editor (video-studio) | AGPL-3.0-only: each ZIP carries `source.zip`, the complete source of that version, linked from the app menu |

Translations: Polish texts are made on this computer with Argos Translate (MIT) models; Russian and Ukrainian are by
hand (`tools/puter-apps/i18n/_hand/`).
