#!/bin/bash
# Publishes the phone app: takes the unsigned APK that GitHub built for the pushed commit (branch android-build), signs it, and puts it with
# its latest.json into the clone of valkyrys-updates (packages/android/). The phone app finds it there (Settings > Updates).
#   tools/publish_android.sh            (the version is the one in electron-app/package.json; push main first and wait for the build)
# Needs keys/android-signing.pem (not in git). "Iterate"/"Release" should publish the phone app too, after the desktop update.
set -euo pipefail
SP="$(cd "$(dirname "$0")/.." && pwd)"; UP="${UPDATES_DIR:-/home/claude/valkyrys-updates}"; cd "$SP"
VER=$(node -p "require('./electron-app/package.json').version"); HEAD_SHA=$(git rev-parse HEAD)
[ -f keys/android-signing.pem ] || { echo "keys/android-signing.pem is missing"; exit 2; }
mkdir -p out/android
git fetch -q --depth 1 origin android-build
BUILT=$(git show FETCH_HEAD:build.txt | tr '\n' ' ')
[ "$BUILT" = "$VER $HEAD_SHA " ] || { echo "the build on android-build is '$BUILT', wanted '$VER $HEAD_SHA' (not built yet?)"; exit 3; }
git show FETCH_HEAD:valkyrys-unsigned.apk > out/android/valkyrys-unsigned.apk
python3 tools/sign_apk.py out/android/valkyrys-unsigned.apk out/android/Valkyrys.apk keys/android-signing.pem
apksigtool verify out/android/Valkyrys.apk 2>&1 | grep -q "v2 verified" || { echo "the signature does not verify"; exit 4; }
git -C "$UP" pull -q --rebase origin main
mkdir -p "$UP/packages/android" && cp out/android/Valkyrys.apk "$UP/packages/android/Valkyrys.apk"
VER="$VER" UP="$UP" node -e '
const fs = require("fs"), crypto = require("crypto"), { VER, UP } = process.env, apk = fs.readFileSync(UP + "/packages/android/Valkyrys.apk");
let notes = []; try { const d = JSON.parse(fs.readFileSync(UP + "/latest.json", "utf8")); if (d.version === VER && Array.isArray(d.notes)) notes = d.notes; } catch (e) {} // the same notes as the desktop update of this version
fs.writeFileSync(UP + "/packages/android/latest.json", JSON.stringify({ version: VER, file: "Valkyrys.apk", size: apk.length, sha256: crypto.createHash("sha256").update(apk).digest("hex"), notes }, null, 1) + "\n");'
git -C "$UP" add packages/android && git -C "$UP" commit -q -m "Valkyrys Android $VER" && git -C "$UP" push -q origin main
echo "published Android $VER"; cat "$UP/packages/android/latest.json" | head -5
