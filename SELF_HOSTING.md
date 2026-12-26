# Running your own YanOS

This is how YanOS ran: one small computer at home, reachable from anywhere through a Cloudflare Tunnel, signed in
with Telegram. Plan for about an hour. An AI coding agent (Claude Code, Codex, Cursor…) can do most of the steps for
you: point it at this file and at [AGENTS.md](AGENTS.md).

## What you need

- **A computer that stays on:** a Raspberry Pi 4 or 5 (2 GB+), or any Debian/Ubuntu machine. 16 GB of storage is plenty —
  files are kept in Telegram, not on the disk.
- **A domain** on Cloudflare (the free plan is enough). YanOS uses its subdomains: `os.` for the launcher, a random
  secret one for the admin, `play-<app>.` for apps, `yanos.` for the public site, `forms.` for questionnaires.
- **A Telegram bot** from [@BotFather](https://t.me/BotFather) (its token and @username) and **your Telegram user id**
  (for example from [@userinfobot](https://t.me/userinfobot)). The owner is the person with that id.
- **A GitHub fork** of this repository, if you want automatic updates (recommended).

## 1. Prepare the machine

```bash
sudo apt update && sudo apt install -y git python3-venv curl
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | \
  sudo tee /etc/apt/sources.list.d/cloudflared.list && sudo apt update && sudo apt install -y cloudflared
cloudflared tunnel login          # opens a browser: pick your domain; saves ~/.cloudflared/cert.pem
git clone https://github.com/<you>/yanos-legacy.git && cd yanos-legacy
```

## 2. Bootstrap (users, folders, the tunnel, DNS)

```bash
sudo YANOS_DOMAIN=example.com bash deploy/pi/bootstrap.sh
```

It creates the system users (`yanos`, `yanos-build`, `yanos-tunnel`), the folders, Node.js for app builds, and a
tunnel named `yanos` that sends `*.example.com` to the core on `127.0.0.1:7000`. Safe to run again.

## 3. Install

```bash
sudo YANOS_DOMAIN=example.com YANOS_REPO=git@github.com:<you>/yanos-legacy.git \
  bash deploy/pi/install.sh --owner-id 123456789 --bot-username your_bot
sudo yanos-set-secret core BOT_TOKEN        # paste the token from BotFather (input is hidden)
```

`install.sh` writes `/etc/yanos/core.toml` (with a random admin address), creates the master key in
`/etc/yanos/secrets/`, copies the tree to `/opt/yanos/releases/<id>`, starts `yanos-core` and checks its health.
It prints a **deploy key**: add it to your fork (Settings → Deploy keys, read-only) and run `install.sh` once more to
switch on automatic updates.

## 4. Sign in

Open `https://os.example.com`, press **Sign in with Telegram** and confirm in your bot (or scan the QR code with your
phone). You are the owner: the admin address is in `/etc/yanos/core.toml` (`admin_host`) and in the launcher under
Settings. Other people who sign in wait for your approval in Telegram.

To keep files: create a private Telegram channel and, as the owner, add the bot to it as an administrator. YanOS
takes that channel as its storage by itself (the nightly backups go there too). Drive, Music and the other apps keep
files in it; without a channel, files go to each person's chat with the bot.

## How updates work

Every push to `main` of your fork runs the tests on GitHub Actions; if they pass, a tag `r<date>-<time>-<sha>` is made
(`.github/workflows/release.yml`). Every 2 minutes the machine looks for a newer tag, builds it as `yanos-build`, runs
the tests again on the device, switches, checks health — and switches back by itself if anything fails. Changes to
root scripts or systemd units are held until you approve them in Telegram.

## Backups

`yanos-backup.timer` sends the databases and configuration (never secrets) to your Telegram every night. Keep the
master key (`/etc/yanos/secrets/core.env`) somewhere safe yourself: encrypted user keys need it.

## Useful commands

```bash
systemctl status yanos-core            # is it running
sudo journalctl -u yanos-core -f       # its log
sudo yanos-update check                # look for an update now
sudo yanos-update rollback             # back to the previous release
```

## Apps without a server

Upload a ZIP with `index.html` (and an optional `yanos.json`) in the admin → Apps. Each app gets its own origin and
opens inside YanOS. The developer guide is in [docs/dev/README.md](docs/dev/README.md);
[tools/puter-apps](tools/puter-apps) shows how open-source programs were ported in bulk.
