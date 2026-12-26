# Shared helpers for deploy/pi scripts (sourced, not executed).
log()  { echo "==> $*"; }
die()  { echo "!!! $*" >&2; exit 1; }

# Read-only check of the friend's game: it must stay up through anything we do.
game_check() {   # optional: set YANOS_WATCH_UNIT to a service on the same host that must keep running
  [[ -n "${YANOS_WATCH_UNIT:-}" ]] || return 0
  echo "    $YANOS_WATCH_UNIT=$(systemctl is-active "$YANOS_WATCH_UNIT" || true)"
}
