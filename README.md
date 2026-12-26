# YanOS (legacy) — a personal operating system in the browser, self-hosted on a Raspberry Pi

> **Status: retired (December 2026), open for contributions.** This is the first version of YanOS, published as open
> source for anyone who wants to run it, learn from it or take parts of it. It no longer runs as a service and its
> author has moved on to the next YanOS (a new, smaller project on Firebase), but pull requests are welcome.

**[Run your own →](SELF_HOSTING.md)** · **[Contribute →](CONTRIBUTING.md)** · MIT License

YanOS was an experiment: *what if a small group of friends had their own "Google" — files, music, apps and games —
running on a $60 computer at home, opened from any phone or laptop, signed in with Telegram?*

It ran from October to December 2026 on a Raspberry Pi 4 behind a Cloudflare Tunnel, for a handful of people.
Almost all of it was written together with AI coding agents (Claude Code), and the repository was organised so that
agents could keep working on it safely: rules for agents, tests for every change, automatic releases that test
themselves on the Pi and roll back on failure.

![Home on a computer](site/shots/en/home-desk.webp)

<p>
  <img src="site/shots/en/home-phone.webp" width="24%" alt="Home on a phone">
  <img src="site/shots/en/apps-phone.webp" width="24%" alt="Apps">
  <img src="site/shots/en/games-phone.webp" width="24%" alt="Game Center">
  <img src="site/shots/en/settings-phone.webp" width="24%" alt="Settings">
</p>

## A look around

| Home | Apps | To-do |
|---|---|---|
| ![](site/shots/en/home-desk.webp) | ![](site/shots/en/apps-desk.webp) | ![](site/shots/en/todo-desk.webp) |
| **Notes** | **Calendar** | **Finance** |
| ![](site/shots/en/notes-desk.webp) | ![](site/shots/en/calendar-desk.webp) | ![](site/shots/en/finance-desk.webp) |
| **Nutrition** | **Game Center** | **Settings** |
| ![](site/shots/en/calories-desk.webp) | ![](site/shots/en/games-desk.webp) | ![](site/shots/en/settings-desk.webp) |

*Screenshots of a demo account with made-up data. The interface also speaks Polish, Russian and Ukrainian
(`site/shots/pl`, `ru`, `uk`).*

## What it could do

- **One sign-in for everything.** Open the Telegram bot (or the Mini App), confirm, and you are in on every device.
  On a computer without Telegram: a QR code, or "send the request to my phone" with number matching.
- **31 built-in apps:** Drive (files kept in a Telegram channel, so storage was free), Music with covers, tags and a
  visualiser, Video, Gallery, Books, To-do, Notes, Calendar, Mail, Messages, Links, Finance, Nutrition, Sport,
  an AI Assistant with tools over your own data, AI keys, a personal website builder, a company workspace, a job
  search, a browser, a Studio where AI agents make game art with your own Gemini / ChatGPT, and more.
- **An app platform.** "Apps without a server" are a ZIP with `index.html`: each gets its own origin
  (`play-<slug>.<domain>`), opens inside YanOS, and talks to it only through a small SDK (who plays, saved data,
  leaderboards). 30+ open-source programs were ported this way — photo, video and audio editors, a spreadsheet,
  documents, PDF tools, CAD, a circuit simulator, a terminal with a Linux VM (v86), chess, checkers and others.
  A developer programme let friends submit their own apps for review.
- **Games** with a Game Center: achievements, levels and leaderboards by nickname; a match-3 with 60+ generated
  levels, Spider Solitaire and multiplayer games that ran as their own processes.
- **A native Android client** (Kotlin, Jetpack Compose): native screens for the main apps, a full music player with a
  media session, downloads to Drive, its own update channel.
- **For the owner:** an admin with people, groups, access rules, app prices in Telegram Stars, releases, metrics,
  logs and a support mode; Telegram notifications for everything that needs a decision.

## How it worked

```
phone / laptop ──► Cloudflare ──► tunnel ──► Raspberry Pi 4
                                              ├─ yanos-core (Python, Starlette, one process)
                                              │    routes by host: launcher · admin · apps · public site · forms
                                              │    Telegram bot (login, notifications, file storage)
                                              │    SQLite (WAL) · files in a private Telegram channel
                                              ├─ yanos-app@<project>  (projects with their own server)
                                              └─ timers: auto-update every 2 min · nightly backup to Telegram
```

- **No build on the Pi.** GitHub Actions runs the tests on every push to `main` and makes a release tag; the Pi picks
  the newest tag, runs the tests again on the device, switches, checks health and rolls back by itself if anything
  fails. Root-level changes are held until the owner approves them in Telegram.
- **Security by default:** sessions per host (`__Host-` cookies), CSRF checks, every app on its own origin with a
  strict CSP, signed user headers for projects, a small allow-listed root helper instead of `sudo` in the core,
  secrets outside the repository, encrypted user keys (AES-GCM with a master key).
- **Small hardware, small footprint:** the whole core used ~100 MB of RAM; files lived in Telegram, so the SD card only
  held the database and app bundles.

More detail (in Russian): [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md), [APPS.md](APPS.md);
the rules the AI agents worked by: [AGENTS.md](AGENTS.md).

## In numbers

| | |
|---|---|
| Python (core, tests, tools) | ~33,600 lines |
| JavaScript (web apps) | ~18,300 lines |
| Kotlin (Android client) | ~4,900 lines |
| Built-in apps / ported apps | 31 / 30+ |
| Automated tests | 262 |
| Languages of the interface | English, Polish, Russian, Ukrainian |

## Repository

```
core/            the server: yanos_core (router, auth, bot, launcher, admin, apps) and its tests
core/yanos_core/web/   the web interface: launcher, apps, admin, shared UI kit
clients/android/ the Android client
deploy/pi/       install, auto-update, backup, systemd units for the Raspberry Pi
site/            the public site about YanOS
tools/           porting open-source apps, the AI Studio kit and browser extension, Android publishing
docs/dev/        the guide for app developers; docs/ai/ prompts for building apps with an AI
```

## Running it locally

YanOS was made for one server, but the core starts on any machine with Python 3.11+:

```bash
cd core
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest            # 262 tests
```

To start the server you need a Telegram bot and a config file:

```bash
cat > /tmp/yanos.toml <<'EOF'
domain = "localhost"
admin_host = "admin.localhost"
launcher_host = "os.localhost"
owner_id = 123456789          # your Telegram user id
bot_username = "your_bot"
[paths]
data_dir = "/tmp/yanos-data"
projects_file = "/tmp/yanos-data/projects.json"
EOF
mkdir -p /tmp/yanos-data && echo '{"projects": []}' > /tmp/yanos-data/projects.json
YANOS_CONFIG=/tmp/yanos.toml YANOS_MASTER_KEY=$(python3 -c 'import secrets;print(secrets.token_hex(32))') \
BOT_TOKEN=<your bot token> .venv/bin/python -m yanos_core
```

For a real server with your own domain, Telegram bot and automatic updates, follow **[SELF_HOSTING.md](SELF_HOSTING.md)**.

## What is not here

This public copy has a fresh history and leaves out everything that was not ours to publish or not public by
nature: the servers of friends' games and of private business projects, all user data, secrets and server
addresses. Tests that needed those projects are skipped.

## Contributing

Fixes, new app ports, translations and docs are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Security issues:
[SECURITY.md](SECURITY.md).

## Credits and licences

YanOS is © 2026 Yan Zhaltkevich and released under the [MIT License](LICENSE).
Ported apps and bundled third-party code keep their own licences — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
(among them apps from [Puter](https://github.com/HeyPuter), [v86](https://github.com/copy/v86) and the libraries
listed there).
