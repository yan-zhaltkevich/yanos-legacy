#!/usr/bin/env bash
# Build, sign and publish one ligo6 Android app to the YanOS public site (core/yanos_core/android_dl.py).
#   tools/android/publish.sh launcher "Что нового в этой версии"
# Runs on the owner's Mac: the signing key never leaves ~/.android-keys. Needs `ssh pi` (see ~/.ssh/config) and
# sudo on the Pi. Before each release raise versionCode in <app>/build.gradle.kts, or the apps won't see it.
set -euo pipefail
APP="${1:?usage: publish.sh launcher|weather [changes]}"
CHANGES="${2:-}"
case "$APP" in launcher|weather) ;; *) echo "unknown app: $APP" >&2; exit 1 ;; esac
HERE="$(cd "$(dirname "$0")" && pwd)"
LIGO6="${LIGO6:-$HERE/../../../android/ligo6}"
DEST="${YANOS_ANDROID_DIR:-/var/lib/yanos/core/android}"

GRADLE="$LIGO6/$APP/build.gradle.kts"
CODE="$(sed -nE 's/^[[:space:]]*versionCode = ([0-9]+).*/\1/p' "$GRADLE" | head -1)"
NAME="$(sed -nE 's/^[[:space:]]*versionName = "([^"]+)".*/\1/p' "$GRADLE" | head -1)"
[ -n "$CODE" ] && [ -n "$NAME" ] || { echo "no versionCode/versionName in $GRADLE" >&2; exit 1; }

(cd "$LIGO6" && ./gradlew -q ":$APP:assembleRelease")
APK="$(ls -t "$LIGO6/$APP"/build/outputs/apk/release/*.apk | head -1)"
FILE="$APP-$NAME.apk"
SHA="$(shasum -a 256 "$APK" | cut -d' ' -f1)"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cp "$APK" "$TMP/$FILE"
python3 - "$TMP/latest.json" "$CODE" "$NAME" "$FILE" "$SHA" "$CHANGES" <<'PY'
import json, sys
out, code, name, file, sha, changes = sys.argv[1:]
json.dump({"versionCode": int(code), "versionName": name, "file": file, "sha256": sha, "changes": changes},
          open(out, "w"), ensure_ascii=False)
PY

echo "publishing $FILE (versionCode $CODE, sha256 $SHA)"
REMOTE="/tmp/yanos-apk-$APP"
ssh pi "rm -rf $REMOTE && mkdir -p $REMOTE"
scp -q "$TMP/$FILE" "$TMP/latest.json" "pi:$REMOTE/"
# the APK first, latest.json last: a client never sees a version whose file is not there yet
ssh pi "sudo install -d -o yanos -g yanos -m 755 $DEST $DEST/$APP \
  && sudo install -o yanos -g yanos -m 644 $REMOTE/$FILE $DEST/$APP/$FILE \
  && sudo install -o yanos -g yanos -m 644 $REMOTE/latest.json $DEST/$APP/latest.json \
  && rm -rf $REMOTE"
echo "done: https://yanos.example.com/android/$APP.apk"
