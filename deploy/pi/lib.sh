# Shared helpers for deploy/pi scripts (sourced, not executed).
log()  { echo "==> $*"; }
die()  { echo "!!! $*" >&2; exit 1; }

# Read-only check of the friend's game: it must stay up through anything we do.
game_check() {
  local domain="${YANOS_DOMAIN:-example.com}" local_code public_code state
  local_code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8000/api/health || true)
  public_code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://mind-your-own-business.$domain/api/health" || true)
  state=$(systemctl is-active myob.service || true)
  echo "    myob.service=$state  local=$local_code  public=$public_code"
}
