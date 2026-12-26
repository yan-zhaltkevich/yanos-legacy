#!/bin/bash
# YanOS — stage 0: prepare the host (idempotent, safe to re-run).
#
#   sudo bash deploy/pi/bootstrap.sh
#
# Never touches: myob.* (friend's game), the shared cloudflared.service and its config,
# /opt/myob, ports 8000/8001. Aborts instead of upgrading already-installed packages.
#
# Env overrides:
#   YANOS_DOMAIN   (default example.com)
#   CF_ORIGINCERT  (default /home/ligo6/.cloudflared/cert.pem — from `cloudflared tunnel login`)
#   YANOS_TUNNEL   (default yanos)
set -euo pipefail

DOMAIN="${YANOS_DOMAIN:-example.com}"
CF_ORIGINCERT="${CF_ORIGINCERT:-/home/ligo6/.cloudflared/cert.pem}"
TUNNEL="${YANOS_TUNNEL:-yanos}"
CORE_PORT=7000
CF_DIR=/etc/yanos/cloudflared
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKGS=(zstd)
# Node.js: official build (bundles its own OpenSSL) — no system libraries are touched.
NODE_VERSION="${YANOS_NODE_VERSION:-v24.21.0}"
NODE_ROOT=/opt/yanos/node

log()  { echo "==> $*"; }
die()  { echo "!!! $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run with sudo"

game_check() {
  local local_code public_code state
  local_code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8000/api/health || true)
  public_code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://mind-your-own-business.$DOMAIN/api/health" || true)
  state=$(systemctl is-active myob.service || true)
  echo "    myob.service=$state  local=$local_code  public=$public_code"
}

log "game state BEFORE"; game_check

# --- 1. packages -----------------------------------------------------------
log "packages: ${PKGS[*]}"
missing=()
for p in "${PKGS[@]}"; do dpkg-query -W -f='${Status}' "$p" 2>/dev/null | grep -q "install ok installed" || missing+=("$p"); done
if ((${#missing[@]})); then
  apt-get update -qq
  # Refuse if installing would upgrade anything already on the system (could affect the game).
  # An upgrade looks like "Inst pkg [old-version] (new-version ...)"; a fresh install has no "[...]" after the name.
  upgrades=$(apt-get install -s --no-install-recommends "${missing[@]}" | awk '/^Inst [^ ]+ \[/{print $2}' | xargs)
  [[ -z "$upgrades" ]] || die "installing would UPGRADE existing packages: $upgrades — stopping, ask the owner"
  # needrestart must not restart running services (myob).
  NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l DEBIAN_FRONTEND=noninteractive \
    apt-get install -y -qq --no-install-recommends "${missing[@]}"
else
  echo "    already installed"
fi

# --- 1b. Node.js -----------------------------------------------------------
log "node $NODE_VERSION -> $NODE_ROOT"
case "$(uname -m)" in aarch64) NODE_ARCH=arm64 ;; x86_64) NODE_ARCH=x64 ;; *) die "unsupported arch $(uname -m)" ;; esac
NODE_DIR="$NODE_ROOT/$NODE_VERSION"
if [[ -x "$NODE_DIR/bin/node" ]]; then
  echo "    already installed"
else
  tarball="node-$NODE_VERSION-linux-$NODE_ARCH.tar.gz"
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/$tarball"    "https://nodejs.org/dist/$NODE_VERSION/$tarball"
  curl -fsSL -o "$tmp/SHASUMS256"  "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
  (cd "$tmp" && grep " $tarball\$" SHASUMS256 | sha256sum -c --quiet -) || die "node checksum mismatch"
  install -d -m 755 "$NODE_ROOT" "$tmp/x"
  tar -xzf "$tmp/$tarball" -C "$tmp/x" --strip-components=1 --no-same-owner
  chown -R root:root "$tmp/x"; chmod -R go-w "$tmp/x"
  mv "$tmp/x" "$NODE_DIR"
  echo "    installed (sha256 ok)"
fi
ln -sfn "$NODE_DIR" "$NODE_ROOT/current"
echo "    $("$NODE_ROOT/current/bin/node" --version), npm $("$NODE_ROOT/current/bin/node" "$NODE_ROOT/current/lib/node_modules/npm/bin/npm-cli.js" --version)"

# --- 2. users --------------------------------------------------------------
mkuser() {  # name home
  if id "$1" &>/dev/null; then echo "    user $1 exists"; return; fi
  useradd --system --user-group --no-create-home --home-dir "$2" --shell /usr/sbin/nologin "$1"
  echo "    user $1 created"
}
log "system users"
mkuser yanos        /var/lib/yanos/core
mkuser yanos-build  /var/cache/yanos-build
mkuser yanos-tunnel /nonexistent

# --- 3. directories --------------------------------------------------------
log "directories"
install -d -m 755 -o root        -g root         /opt/yanos /opt/yanos/releases /var/lib/yanos /etc/yanos
install -d -m 750 -o yanos       -g yanos        /var/lib/yanos/core
install -d -m 750 -o yanos-build -g yanos-build  /var/cache/yanos-build
install -d -m 700 -o root        -g root         /etc/yanos/secrets
install -d -m 750 -o root        -g yanos-tunnel "$CF_DIR"

# --- 4. tunnel -------------------------------------------------------------
log "tunnel '$TUNNEL'"
[[ -r "$CF_ORIGINCERT" ]] || die "no origin cert at $CF_ORIGINCERT (run 'cloudflared tunnel login' first)"
cf() { cloudflared tunnel --origincert "$CF_ORIGINCERT" "$@"; }

tunnel_id() {
  cf list --name "$TUNNEL" --output json 2>/dev/null \
    | python3 -c 'import json,sys; d=json.load(sys.stdin) or []; print(d[0]["id"] if d else "")'
}
TID=$(tunnel_id)
if [[ -z "$TID" ]]; then
  cf create --credentials-file "$CF_DIR/new.json" "$TUNNEL" >/dev/null
  TID=$(tunnel_id)
  [[ -n "$TID" ]] || die "tunnel create failed"
  mv "$CF_DIR/new.json" "$CF_DIR/$TID.json"
  echo "    created $TID"
else
  echo "    exists $TID"
  if [[ ! -f "$CF_DIR/$TID.json" ]]; then
    # e.g. restore on a new server: re-fetch credentials for the existing tunnel (output not printed).
    cf token --cred-file "$CF_DIR/$TID.json" "$TUNNEL" >/dev/null
    echo "    credentials re-fetched"
  fi
fi
chown yanos-tunnel:yanos-tunnel "$CF_DIR/$TID.json"
chmod 400 "$CF_DIR/$TID.json"

cat > "$CF_DIR/config.yml.tmp" <<EOF
# Managed by YanOS bootstrap.sh — separate tunnel; the shared /etc/cloudflared is not used.
tunnel: $TID
credentials-file: $CF_DIR/$TID.json
no-autoupdate: true
metrics: 127.0.0.1:20250
ingress:
  - hostname: "*.$DOMAIN"
    service: http://127.0.0.1:$CORE_PORT
  - service: http_status:404
EOF
chown root:yanos-tunnel "$CF_DIR/config.yml.tmp"; chmod 640 "$CF_DIR/config.yml.tmp"
mv "$CF_DIR/config.yml.tmp" "$CF_DIR/config.yml"
cloudflared --config "$CF_DIR/config.yml" tunnel ingress validate

log "DNS *.$DOMAIN -> $TUNNEL"
# --config is required: without it cloudflared (as root) reads the SHARED /etc/cloudflared/config.yml
# and routes to the game's tunnel. --overwrite-dns only ever rewrites the YanOS wildcard record.
out=$(cloudflared tunnel --config "$CF_DIR/config.yml" --origincert "$CF_ORIGINCERT" \
        route dns --overwrite-dns "$TID" "*.$DOMAIN" 2>&1) || { echo "$out" >&2; die "DNS route failed"; }
echo "    $(tail -1 <<<"$out")"
grep -q "$TID" <<<"$out" || die "DNS record does not point to tunnel $TID"

# --- 5. service ------------------------------------------------------------
log "cloudflared-yanos.service"
install -m 644 "$HERE/systemd/cloudflared-yanos.service" /etc/systemd/system/cloudflared-yanos.service
systemctl daemon-reload
systemctl enable cloudflared-yanos.service >/dev/null 2>&1
systemctl restart cloudflared-yanos.service   # only OUR service
sleep 6
systemctl is-active cloudflared-yanos.service || { journalctl -u cloudflared-yanos -n 30 --no-pager; die "tunnel service not active"; }
journalctl -u cloudflared-yanos -n 50 --no-pager | grep -c "Registered tunnel connection" | xargs -I{} echo "    connections registered: {}" || true

log "game state AFTER"; game_check
log "done"
