# What the owner checks

The owner downloads and looks at every version you send before publishing it. Here is everything a version can be
sent back for. Check it yourself before sending, and it will be published on the first try.

## Sent back at once

- **Foreign or unclear code.** Minified scripts that are not needed to run, obfuscated code, "download and run",
  attempts to get around the page policy.
- **Requests to other sites**, trackers, analytics, ads, data collection. (The page policy blocks them anyway.)
- **Deceiving people**: windows that look like a Telegram, bank or YanOS sign-in; asking for a password, a card or a
  phone number.
- **Other people's rights**: characters, music, pictures and names that are not yours and not allowed by a licence.
- **Does not work**: does not open, crashes, the game cannot be finished, buttons do not respond, things overflow the
  edge on a phone.

## Must have

- `index.html` and `yanos.json` with a clear `id`, a title and description in 4 languages, `version`.
- `/_yanos/sdk.js` included; saves and records go through the SDK.
- Texts in 4 languages (`en`, `pl`, `ru`, `uk`), light and dark theme.
- Works well on the devices given in `needs` (`both`: touch at 320 px and mouse with keyboard; `phone`: touch at
  320 px; `desktop`: mouse and keyboard).
- The top 56 px are free.
- Sound can be turned off; the app pauses while hidden.
- Clear from the first launch: a hint or a short tutorial.
- No `alert`, `confirm`, `prompt`; no `<form>` that submits.

## Updates

- Players' saves are not lost. If the format changes, the old one is converted to the new one.
- `version` in `yanos.json` is higher than in the previous version.
- The update comment (or the description) says what changed.

## Also taken into account

- Size: no needless heavy files, compressed images, SVG preferred.
- The phone does not heat up: measured redrawing, no endless heavy animations.
- A neat, calm interface in the YanOS style (the palette and sizes are in `APPS.md`).
