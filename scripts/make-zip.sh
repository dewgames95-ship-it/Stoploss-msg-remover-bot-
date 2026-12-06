#!/usr/bin/env bash
# Clean source zip for a new owner: no owner rules, no owner database id, no owner signing key, no built APK.
# Usage: bash scripts/make-zip.sh [out.zip]   (run `node scripts/cf.js export` first to include the latest admin settings)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=$(realpath -m "${1:-novatrade-source.zip}")
T=$(mktemp -d); D="$T/novatrade"
mkdir -p "$D"
git ls-files -co --exclude-standard | grep -vE '^(clauderules\.md|CLAUDE\.md|android/release\.jks\.enc|apk/|tests/results\.json|scratchpad/)' | while read -r f; do mkdir -p "$D/$(dirname "$f")"; cp "$f" "$D/$f"; done
sed -i 's/database_id = "[^"]*"/database_id = "SET-BY-SETUP"/' "$D/wrangler.toml"
sed -i 's|^siteUrl=.*|siteUrl=https://YOUR-SITE.example.com/|' "$D/android/app.properties"
sed -i 's|^configUrl=.*|configUrl=|' "$D/android/app.properties"   # a new owner has no remote address file until they set one
cp setup/CLAUDE.md "$D/CLAUDE.md"
rm -f "$OUT"; (cd "$T" && zip -qr "$OUT" novatrade)
rm -rf "$T"; echo "Created $OUT"
