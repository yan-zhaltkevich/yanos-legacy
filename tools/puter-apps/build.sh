#!/usr/bin/env bash
# Build all YanOS Edition apps from source into tools/puter-apps/out/zips/ (needs git, Node.js 22+, Python 3 with Pillow).
#   bash tools/puter-apps/build.sh            # everything
#   bash tools/puter-apps/build.sh chess pdf  # some apps (by their "src" or "id" from apps.json)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/out"
SRC="$OUT/everything"
COMMIT="$(python -c "import json,sys;print(json.load(open(sys.argv[1]))['commit'])" "$HERE/apps.json")"
mkdir -p "$OUT"
if [ ! -d "$SRC/.git" ]; then
  git -c core.autocrlf=false clone --filter=blob:none https://github.com/HeyPuter/everything.git "$SRC"
fi
git -C "$SRC" -c core.autocrlf=false fetch -q origin "$COMMIT" 2>/dev/null || true
git -C "$SRC" -c core.autocrlf=false checkout -q "$COMMIT"
APPS=$(python - "$HERE/apps.json" "$@" <<'PY'
import json, sys
cat = json.load(open(sys.argv[1]))
want = set(sys.argv[2:])
print(" ".join(a["src"] for a in cat["apps"] if not want or a["src"] in want or a["id"] in want))
PY
)
for a in $APPS; do
  echo "== $a"
  ( cd "$SRC/src/$a" && npm ci --ignore-scripts --no-audit --no-fund >/dev/null && npm run build >/dev/null ) || { echo "build failed: $a"; exit 1; }
done
# the texts of the apps, the hand translations, then the language files (Polish from the cache in i18n/_mt;
# texts new since the cache need Argos Translate, see mt.py — without it they simply stay English)
python "$HERE/extract.py" --src "$SRC/src" >/dev/null
python "$HERE/build_hand.py" >/dev/null
python "$HERE/mt.py" >/dev/null || echo "mt.py: new Polish texts need Argos Translate (see mt.py); the rest is done"
python "$HERE/pack.py" --src "$SRC/src" --out "$OUT/zips" "$@"
echo "ZIPs: $OUT/zips — upload them all at once in the admin: Store and prices → Upload an app (ZIP)"
