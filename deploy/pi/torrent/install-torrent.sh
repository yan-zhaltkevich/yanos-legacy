#!/bin/bash
# The owner's torrents: Transmission on the Pi downloads, YanOS puts the files into Drive (Telegram) and frees the disk.
#
#   sudo bash deploy/pi/torrent/install-torrent.sh      # install / update (idempotent)
#
# 1. transmission-daemon (Debian package); RPC only on 127.0.0.1:9091 with a generated password that goes into
#    /etc/yanos/secrets/core.env as TORRENT_RPC_USER / TORRENT_RPC_PASSWORD (never printed)
# 2. /var/lib/yanos-torrent (debian-transmission:yanos 2770): the core reads finished files, Transmission deletes them
# 3. one download at a time, no seeding (ratio 0), sparse files, writes at most 4 MB/s (systemd drop-in)
# 4. restart of yanos-core so it sees the password
# Nothing is opened from outside: Transmission only connects out (no port forwarding, no UPnP).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
log() { printf '\033[1m== %s\033[0m\n' "$*"; }
ENV=/etc/yanos/secrets/core.env

log "package: transmission-daemon"
DEBIAN_FRONTEND=noninteractive ionice -c3 nice -n 15 apt-get install -y -qq -o Dpkg::Options::=--force-confold transmission-daemon python3 >/dev/null
systemctl stop transmission-daemon || true

log "folders"
install -d -m 2770 -o debian-transmission -g yanos /var/lib/yanos-torrent
install -d -m 2770 -o debian-transmission -g yanos /var/lib/yanos-torrent/done /var/lib/yanos-torrent/incomplete

log "RPC password (kept in $ENV, not printed)"
if ! grep -q '^TORRENT_RPC_PASSWORD=' "$ENV"; then
  umask 077
  { echo "TORRENT_RPC_USER=yanos"; echo "TORRENT_RPC_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_hex(24))')"; } >> "$ENV"
fi

log "settings"
( set -a; . "$ENV"; set +a
  python3 - /etc/transmission-daemon/settings.json <<'PY'
import json, os, sys
p = sys.argv[1]
try:
    s = json.load(open(p))
except (OSError, ValueError):
    s = {}
s.update({
    "rpc-enabled": True, "rpc-bind-address": "127.0.0.1", "rpc-port": 9091, "rpc-url": "/transmission/",
    "rpc-authentication-required": True, "rpc-username": os.environ["TORRENT_RPC_USER"],
    "rpc-password": os.environ["TORRENT_RPC_PASSWORD"], "rpc-whitelist-enabled": True, "rpc-whitelist": "127.0.0.1,::1",
    "rpc-host-whitelist-enabled": True, "rpc-host-whitelist": "127.0.0.1,localhost",
    "download-dir": "/var/lib/yanos-torrent/done", "incomplete-dir": "/var/lib/yanos-torrent/incomplete",
    "incomplete-dir-enabled": True, "watch-dir-enabled": False,
    "download-queue-enabled": True, "download-queue-size": 1, "seed-queue-enabled": True, "seed-queue-size": 0,
    "ratio-limit-enabled": True, "ratio-limit": 0, "idle-seeding-limit-enabled": True, "idle-seeding-limit": 1,
    "speed-limit-up-enabled": True, "speed-limit-up": 300,
    "port-forwarding-enabled": False, "lpd-enabled": False, "peer-limit-global": 80, "peer-limit-per-torrent": 40,
    "preallocation": 1, "cache-size-mb": 8, "umask": 2, "start-added-torrents": False, "trash-original-torrent-files": False,
    "message-level": 1,
})
json.dump(s, open(p, "w"), indent=4)
PY
)
chown debian-transmission:debian-transmission /etc/transmission-daemon/settings.json
chmod 600 /etc/transmission-daemon/settings.json

log "limits, start"
install -d /etc/systemd/system/transmission-daemon.service.d
install -m 644 "$HERE/transmission-yanos.conf" /etc/systemd/system/transmission-daemon.service.d/yanos.conf
systemctl daemon-reload
systemctl enable --now transmission-daemon
sleep 3
systemctl is-active transmission-daemon
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9091/transmission/rpc || true)
echo "rpc answers: $code (409 = alive, waiting for the session handshake)"

log "yanos-core (picks up the password)"
systemctl restart yanos-core
sleep 8
systemctl is-active yanos-core
