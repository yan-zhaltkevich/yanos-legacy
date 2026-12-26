#!/bin/bash
# The owner's private Plex on the Pi: films and series from the "Plex" folder of their YanOS Drive (kept in Telegram).
#
#   sudo bash deploy/pi/plex/install-plex.sh            # install / update (idempotent)
#   sudo bash deploy/pi/plex/install-plex.sh --tune     # after Plex is set up in the browser: no heavy background work
#
# 1. rclone (Debian package) and Plex Media Server (Plex's official apt repository, arm64)
# 2. the user yanos-plex, /srv/yanos-plex (the mount), /var/cache/yanos-plex (5 GB cache, written at most 4 MB/s)
# 3. /etc/yanos/plex/rclone.conf: the YanOS source http://127.0.0.1:<port>/_yanos/plexsrc/ with its token
#    (derived from the master key here, never printed)
# 4. yanos-plexfs.service (the mount) and limits for plexmediaserver (CPU, memory, disk) so YanOS and the friend's
#    game always come first
# Plex itself is reached only in the home network (http://<pi>:32400/web); nothing goes through the YanOS tunnel.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
log() { printf '\033[1m== %s\033[0m\n' "$*"; }

if [[ "${1:-}" == "--tune" ]]; then
  # Plex reads whole films for preview thumbnails, intro/credits detection and loudness analysis: all off, so only
  # what is watched is fetched from Telegram. Library scans run every 6 hours (the mount has no change events).
  PREFS="/var/lib/plexmediaserver/Library/Application Support/Plex Media Server/Preferences.xml"
  [[ -f "$PREFS" ]] || { echo "open http://<pi>:32400/web once and sign in first" >&2; exit 1; }
  systemctl stop plexmediaserver
  python3 - "$PREFS" <<'PY'
import sys, xml.etree.ElementTree as ET
p = sys.argv[1]
t = ET.parse(p); r = t.getroot()
want = {"GenerateBIFBehavior": "never", "GenerateChapterThumbBehavior": "never", "LoudnessAnalysisBehavior": "never",
        "GenerateIntroMarkerBehavior": "never", "GenerateCreditsMarkerBehavior": "never", "GenerateAdMarkerBehavior": "never",
        "ButlerTaskDeepMediaAnalysis": "0", "ButlerTaskRefreshPeriodicMetadata": "1", "FSEventLibraryUpdatesEnabled": "0",
        "FSEventLibraryPartialScanEnabled": "0", "ScheduledLibraryUpdatesEnabled": "1", "ScheduledLibraryUpdateInterval": "21600",
        "TranscoderH264BackgroundPreset": "veryfast", "TranscoderQuality": "0"}
for k, v in want.items():
    r.set(k, v)
t.write(p, encoding="utf-8", xml_declaration=True)
print("tuned:", ", ".join(want))
PY
  chown plex:plex "$PREFS"
  # the server's own token, so YanOS can ask Plex to look at its libraries right after a film is saved
  python3 - "$PREFS" > /etc/yanos/plex/plex.token.tmp <<'PY'
import sys, xml.etree.ElementTree as ET
print(ET.parse(sys.argv[1]).getroot().get("PlexOnlineToken", ""))
PY
chown root:yanos /etc/yanos/plex/plex.token.tmp && chmod 640 /etc/yanos/plex/plex.token.tmp
mv /etc/yanos/plex/plex.token.tmp /etc/yanos/plex/plex.token
chmod 751 /etc/yanos/plex
systemctl start plexmediaserver
exit 0
fi

log "packages: rclone, fuse3"
apt-get update -qq
apt-get install -y -qq rclone fuse3 python3 curl gnupg >/dev/null

log "Plex Media Server (official repository)"
if [[ ! -f /usr/share/keyrings/plex.gpg ]]; then
  curl -fsSL https://downloads.plex.tv/plex-keys/PlexSign.v2.key | gpg --dearmor -o /usr/share/keyrings/plex.gpg
fi
echo "deb [signed-by=/usr/share/keyrings/plex.gpg] https://repo.plex.tv/deb/ public main" > /etc/apt/sources.list.d/plexmediaserver.list
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq -o Dpkg::Options::=--force-confold plexmediaserver >/dev/null

log "user, folders"
id yanos-plex &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin yanos-plex
install -d -m 755 -o yanos-plex -g yanos-plex /srv/yanos-plex
install -d -m 700 -o yanos-plex -g yanos-plex /var/cache/yanos-plex
install -d -m 751 -o root -g yanos-plex /etc/yanos/plex
grep -qE '^\s*user_allow_other' /etc/fuse.conf || echo user_allow_other >> /etc/fuse.conf

log "rclone remote (token from the master key, not printed)"
PORT=$(python3 -c 'import tomllib; print(tomllib.load(open("/etc/yanos/core.toml","rb")).get("listen_port", 7000))')
umask 077
( set -a; . /etc/yanos/secrets/core.env; set +a
  python3 - "$PORT" > /etc/yanos/plex/rclone.conf.tmp <<'PY'
import hashlib, hmac, os, sys
t = hmac.new(bytes.fromhex(os.environ["YANOS_MASTER_KEY"]), b"plexsrc:v1", hashlib.sha256).hexdigest()
print(f"[yanos]\ntype = http\nurl = http://127.0.0.1:{sys.argv[1]}/_yanos/plexsrc/\nheaders = Authorization,Bearer {t}\n")
PY
)
chown root:yanos-plex /etc/yanos/plex/rclone.conf.tmp
chmod 640 /etc/yanos/plex/rclone.conf.tmp
mv /etc/yanos/plex/rclone.conf.tmp /etc/yanos/plex/rclone.conf

log "services"
install -m 644 "$HERE/yanos-plexfs.service" /etc/systemd/system/yanos-plexfs.service
install -d /etc/systemd/system/plexmediaserver.service.d
install -m 644 "$HERE/plexmediaserver-yanos.conf" /etc/systemd/system/plexmediaserver.service.d/yanos.conf
systemctl daemon-reload
systemctl enable --now yanos-plexfs.service
systemctl enable plexmediaserver.service
systemctl restart plexmediaserver.service

sleep 3
systemctl is-active yanos-plexfs plexmediaserver
ls /srv/yanos-plex | head
IP=$(hostname -I | awk '{print $1}')
echo
echo "Plex: open http://$IP:32400/web from a computer at home, sign in with your Plex account, then add libraries:"
echo "  Films  -> /srv/yanos-plex/Фильмы      Series -> /srv/yanos-plex/Сериалы"
echo "and run: sudo bash deploy/pi/plex/install-plex.sh --tune"
