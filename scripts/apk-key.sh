#!/usr/bin/env bash
# Make your OWN Android signing key (do this once per app owner).
# Writes android/release.jks.enc (encrypted, safe to commit) and prints the password.
# Put that password in GitHub: Settings > Secrets and variables > Actions > New secret, name KEYSTORE_PASS.
# Keep the password and keystore backup safe: lose them and installed apps can never be updated again.
set -euo pipefail
cd "$(dirname "$0")/.."
P=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32)
T=$(mktemp -d)
keytool -genkeypair -keystore "$T/release.jks" -storetype PKCS12 -alias nova -keyalg RSA -keysize 4096 -validity 36500 \
  -storepass "$P" -keypass "$P" -dname "CN=NovaTrade, O=NovaTrade, C=IN" >/dev/null 2>&1
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$T/release.jks" -out android/release.jks.enc -pass "pass:$P"
mkdir -p "$HOME/novatrade-keys" && cp "$T/release.jks" "$HOME/novatrade-keys/release.jks" && rm -rf "$T"
echo "Saved android/release.jks.enc and a backup at ~/novatrade-keys/release.jks"
echo "GitHub secret KEYSTORE_PASS = $P"
