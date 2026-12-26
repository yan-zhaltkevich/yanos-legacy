#!/bin/bash
# YanOS — install / upgrade from a source tree (idempotent).
#
#   sudo bash deploy/pi/install.sh [--owner-id ID] [--bot-username NAME]
#
# 1. installs root tools to /usr/local/sbin and systemd units (copies — nothing runs from the repo)
# 2. creates /etc/yanos/core.toml (random secret admin host) and the master key, if missing
# 3. copies the tree into /opt/yanos/releases/<id>, builds dependencies as yanos-build
# 4. switches /opt/yanos/current, applies projects, restarts yanos-core, checks health
# 5. on failure switches back to the previous release
# Requires bootstrap.sh to have run. Never touches other services or a shared cloudflared.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "$HERE/../.." && pwd)"
# shellcheck source=lib.sh
source "$HERE/lib.sh"

DOMAIN="${YANOS_DOMAIN:-example.com}"
OWNER_ID=""; BOT_USERNAME=""
while (($#)); do
  case "$1" in
    --owner-id) OWNER_ID="$2"; shift 2 ;;
    --bot-username) BOT_USERNAME="${2#@}"; shift 2 ;;
    *) die "unknown option $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || die "run with sudo"
id yanos &>/dev/null || die "run deploy/pi/bootstrap.sh first"
[[ -f "$SRC/core/yanos_core/app.py" ]] || die "source tree not found at $SRC"

log "other services BEFORE"; game_check

# --- 1. root tools + units --------------------------------------------------------
log "root tools -> /usr/local/sbin"
for t in yanos-ctl yanos-apply yanos-set-secret yanos-update yanos-backup; do
  install -m 755 -o root -g root "$HERE/$t" "/usr/local/sbin/$t"
done
log "systemd units"
for u in yanos-core.service yanos-app@.service yanos-ctl.socket yanos-ctl@.service cloudflared-yanos.service \
         yanos-update.service yanos-update.timer yanos-rollback.service yanos-backup.service yanos-backup.timer; do
  install -m 644 -o root -g root "$HERE/systemd/$u" "/etc/systemd/system/$u"
done
install -d -m 700 -o root -g root /etc/yanos/run
systemctl daemon-reload

# --- 2. config + master key ---------------------------------------------------------
CORE_TOML=/etc/yanos/core.toml
if [[ ! -f $CORE_TOML ]]; then
  [[ -n "$OWNER_ID" && -n "$BOT_USERNAME" ]] || die "first install needs --owner-id and --bot-username"
  [[ "$OWNER_ID" =~ ^[0-9]{3,15}$ ]] || die "bad --owner-id"
  [[ "$BOT_USERNAME" =~ ^[A-Za-z0-9_]{5,32}$ ]] || die "bad --bot-username"
  suffix=$(python3 -c 'import secrets,string; print("".join(secrets.choice(string.ascii_lowercase+string.digits) for _ in range(8)))')
  cat > "$CORE_TOML.tmp" <<EOF
# YanOS core config (created by install.sh). Secrets live in /etc/yanos/secrets/core.env.
domain = "$DOMAIN"
admin_host = "yanos-$suffix.$DOMAIN"
owner_id = $OWNER_ID
bot_username = "$BOT_USERNAME"
listen_port = 7000

EOF
  chown root:yanos "$CORE_TOML.tmp"; chmod 640 "$CORE_TOML.tmp"; mv "$CORE_TOML.tmp" "$CORE_TOML"
  echo "    created $CORE_TOML"
fi
grep -q '^\[update\]' "$CORE_TOML" || \
  printf '\n[update]\nrepo = "%s"\n' "${YANOS_REPO:-git@github.com:yan-zhaltkevich/yanos-legacy.git}" >> "$CORE_TOML"
ADMIN_HOST=$(python3 -c 'import tomllib; print(tomllib.load(open("/etc/yanos/core.toml","rb"))["admin_host"])')

CORE_ENV=/etc/yanos/secrets/core.env
umask 077
touch "$CORE_ENV"; chmod 600 "$CORE_ENV"
if ! grep -q '^YANOS_MASTER_KEY=' "$CORE_ENV"; then
  echo "YANOS_MASTER_KEY=$(python3 -c 'import secrets; print(secrets.token_hex(32))')" >> "$CORE_ENV"
  echo "    master key generated (not shown)"
fi
umask 022

# --- deploy key (read-only, used by yanos-update as yanos-build) ----------------------
DEPLOY=/etc/yanos/deploy
install -d -m 700 -o yanos-build -g yanos-build "$DEPLOY"
install -m 644 -o yanos-build -g yanos-build "$HERE/github_known_hosts" "$DEPLOY/known_hosts"
if [[ ! -f "$DEPLOY/id_ed25519" ]]; then
  runuser -u yanos-build -- ssh-keygen -q -t ed25519 -N "" -C "yanos-pi-deploy" -f "$DEPLOY/id_ed25519"
  echo "    deploy key generated"
fi

# --- 3. release ---------------------------------------------------------------------
REL_ID="r$(date +%Y%m%d-%H%M%S)-manual"
REL="/opt/yanos/releases/$REL_ID"
log "release $REL_ID"
install -d -m 755 "$REL"
tar -C "$SRC" --exclude=.git --exclude='.venv*' --exclude=__pycache__ --exclude=node_modules \
    --exclude='*.pyc' --exclude=.pytest_cache -cf - . | tar -C "$REL" -xf - --no-same-owner
chown -R root:root "$REL"; chmod -R go-w "$REL"
/usr/local/sbin/yanos-apply check "$REL"
/usr/local/sbin/yanos-apply build "$REL"
"$REL/.venvs/core/bin/python" -c "import sys; sys.path.insert(0, '$REL/core'); import yanos_core.app" \
  || die "core does not import"

# --- 4. switch + activate --------------------------------------------------------
PREV=$(readlink -f /opt/yanos/current 2>/dev/null || true)
[[ "$PREV" == /opt/yanos/releases/* ]] || PREV=""
ln -sfn "$REL" /opt/yanos/current.new && mv -T /opt/yanos/current.new /opt/yanos/current
log "current -> $REL_ID (previous: ${PREV:-none})"

rollback() {
  echo "!!! $1 — rolling back" >&2
  if [[ -n "$PREV" ]]; then
    ln -sfn "$PREV" /opt/yanos/current.new && mv -T /opt/yanos/current.new /opt/yanos/current
    /usr/local/sbin/yanos-apply activate "$PREV" --restart || true
    systemctl restart yanos-core.service || true
    echo "    rolled back to $(basename "$PREV")" >&2
  fi
  game_check
  exit 1
}

/usr/local/sbin/yanos-apply activate "$REL" --restart || rollback "activate failed"
systemctl enable --now yanos-ctl.socket >/dev/null 2>&1
systemctl enable yanos-core.service >/dev/null 2>&1
systemctl enable --now yanos-backup.timer >/dev/null 2>&1
systemctl restart yanos-core.service

log "health"
ok=""
for _ in $(seq 1 20); do
  sleep 1
  if curl -sf -m 2 http://127.0.0.1:7000/_yanos/health >/dev/null; then ok=1; break; fi
done
[[ -n "$ok" ]] || { journalctl -u yanos-core -n 30 --no-pager; rollback "core health failed"; }
echo "    core: $(curl -s -m 2 http://127.0.0.1:7000/_yanos/health)"
code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$ADMIN_HOST/" || true)
echo "    admin via tunnel: HTTP $code (401 = login page, as expected)"

# keep the 5 newest releases (never the current or previous one)
ls -1dt /opt/yanos/releases/r* 2>/dev/null | tail -n +6 | while read -r old; do
  [[ "$old" == "$REL" || "$old" == "$PREV" ]] || rm -rf -- "$old"
done

log "auto-update"
REPO=$(python3 -c 'import tomllib; print(tomllib.load(open("/etc/yanos/core.toml","rb"))["update"]["repo"])')
GIT_SSH="ssh -i $DEPLOY/id_ed25519 -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$DEPLOY/known_hosts"
if runuser -u yanos-build -- env HOME=/var/cache/yanos-build GIT_SSH_COMMAND="$GIT_SSH" \
     git ls-remote --heads "$REPO" main >/dev/null 2>&1; then
  systemctl enable --now yanos-update.timer >/dev/null 2>&1
  echo "    repo reachable, yanos-update.timer enabled"
else
  systemctl disable --now yanos-update.timer >/dev/null 2>&1 || true
  echo "!!  repo not reachable with the deploy key — add it on GitHub (Settings -> Deploy keys, read-only):"
  echo "    $(cat "$DEPLOY/id_ed25519.pub")"
fi

log "other services AFTER"; game_check
grep -q '^BOT_TOKEN=' "$CORE_ENV" || echo "!!  BOT_TOKEN not set yet: sudo yanos-set-secret core BOT_TOKEN"
log "done — admin: https://$ADMIN_HOST/"
