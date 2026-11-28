#!/usr/bin/env bash
# Linux/macOS version of build-apk.ps1: builds a signed Otter Waiter APK (Trusted Web Activity).
#
#   bash android/build-apk.sh <your-otter-domain> [asset-base-url]
#
# Needs: Node, JDK 17 (JAVA_HOME), Android SDK with build-tools 36.1.0 (ANDROID_HOME, default ~/Android/Sdk),
# and the signing key in ~/.otter/ (otter-waiter.keystore + keystore.properties). The key never goes in the repo.
set -euo pipefail

domain="${1:?usage: build-apk.sh <domain> [asset-base-url]}"
here="$(cd "$(dirname "$0")" && pwd)"
sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
tools="$sdk/build-tools/36.1.0"
keystore="$HOME/.otter/otter-waiter.keystore"
out="$here/otter-waiter.apk"

[ -f "$keystore" ] || { echo "Signing key not found at $keystore" >&2; exit 1; }
[ -d "$tools" ] || { echo "Android build-tools 36.1.0 not found at $tools" >&2; exit 1; }
: "${JAVA_HOME:?set JAVA_HOME to a JDK 17}"

cd "$here"
# 1. Point the project at the domain and regenerate it (icons and web manifest come from the asset base).
node set-host.mjs "$@"
npx -y @bubblewrap/cli@1.28.0 update --skipVersionUpgrade

# 2. Gradle release build (unsigned).
export ANDROID_HOME="$sdk"
./gradlew assembleRelease --no-daemon --console=plain

# 3. Align and sign. The password goes through an environment variable, never the command line.
OTTER_KS_PW="$(sed -n 's/^password=//p' "$HOME/.otter/keystore.properties")"
export OTTER_KS_PW
trap 'unset OTTER_KS_PW' EXIT
aligned="$here/app-release-aligned.apk"
"$tools/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk "$aligned"
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias otter-waiter --ks-pass env:OTTER_KS_PW --key-pass env:OTTER_KS_PW --out "$out" "$aligned"
rm "$aligned"

# 4. Verify.
"$tools/apksigner" verify "$out"
echo "Built $out for https://$domain/w/"
