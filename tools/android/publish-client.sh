#!/usr/bin/env bash
# Build the YanOS Android client (release, signed) and upload it to the update server.
#   YANOS_RELEASE_TOKEN=... tools/android/publish-client.sh
# Runs on a developer's machine or in GitHub Actions — never on the Pi (AGENTS.md §2).
# Needs: JDK 21, Android SDK, the signing properties (~/.android-keys/yanos-client.properties or -Pyanos.signing),
# a versionCode higher than the one on the server, and an entry at the top of clients/android/CHANGELOG.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/../../clients/android"
SERVER="${YANOS_SITE:-https://yanos.example.com}"
: "${YANOS_RELEASE_TOKEN:?set YANOS_RELEASE_TOKEN (the owner creates it in the admin → Releases)}"

GRADLE="$ROOT/app/build.gradle.kts"
CODE="$(sed -nE 's/^[[:space:]]*versionCode = ([0-9]+).*/\1/p' "$GRADLE" | head -1)"
NAME="$(sed -nE 's/^[[:space:]]*versionName = "([^"]+)".*/\1/p' "$GRADLE" | head -1)"
# Release notes: the first "## <version>" block of CHANGELOG.md, with "### ru|en|pl|uk" parts (lines before any
# "###" count as Russian). Russian goes to X-Changes (Telegram), all languages to X-Changes-I18n (the app shows its own).
NOTES="$(python3 - "$ROOT/CHANGELOG.md" <<'PY'
import json, re, sys, urllib.parse
text = open(sys.argv[1], encoding="utf-8").read()
blocks = re.split(r"^## .*$", text, flags=re.M)
block = blocks[1] if len(blocks) > 1 else ""
langs, cur = {}, "ru"
for line in block.splitlines():
    m = re.match(r"^###\s+([a-z]{2})\s*$", line.strip())
    if m:
        cur = m.group(1); continue
    if line.strip():
        langs.setdefault(cur, []).append(re.sub(r"^-\s*", "", line.strip()))
out = {k: "\n".join(v) for k, v in langs.items()}
print(urllib.parse.quote(out.get("ru", next(iter(out.values()), ""))))
print(urllib.parse.quote(json.dumps(out, ensure_ascii=False)))
PY
)"
ENC="$(sed -n 1p <<<"$NOTES")"; ENC_I18N="$(sed -n 2p <<<"$NOTES")"

(cd "$ROOT" && ./gradlew -q :app:assembleRelease ${YANOS_SIGNING:+-Pyanos.signing="$YANOS_SIGNING"})
APK="$ROOT/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || { echo "no signed APK (is the signing properties file there?)" >&2; exit 1; }

echo "uploading YanOS client $NAME (versionCode $CODE)"
# The Pi restarts YanOS when the same push also changed the server: wait for it (502/503) for up to ~6 minutes.
for attempt in $(seq 1 24); do
  STATUS="$(curl -sS -o /tmp/yanos-upload.json -w '%{http_code}' -X POST "$SERVER/android/client/upload" \
    -H "Authorization: Bearer $YANOS_RELEASE_TOKEN" -H "X-Version-Code: $CODE" -H "X-Version-Name: $NAME" \
    -H "X-Changes: $ENC" -H "X-Changes-I18n: $ENC_I18N" -H "Content-Type: application/vnd.android.package-archive" --data-binary "@$APK" || echo 000)"
  case "$STATUS" in 502|503|504|000) echo "server busy (HTTP $STATUS), retrying in 15 s…"; sleep 15 ;; *) break ;; esac
done
cat /tmp/yanos-upload.json; echo
case "$STATUS" in
  200) echo "published: $SERVER/android/client.apk" ;;
  409) echo "the server already has this versionCode or a higher one: raise versionCode in $GRADLE" >&2; exit 1 ;;
  *) echo "upload failed: HTTP $STATUS" >&2; exit 1 ;;
esac
