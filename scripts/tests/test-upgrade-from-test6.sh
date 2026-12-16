#!/usr/bin/env bash
# Use the exact released test.6 updater, not the candidate updater, against the
# actual new SDK APKs. This is an artifact audit, not a hardware upgrade test.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
sdk="${OPENWRT_SDK_DIR:?OpenWrt SDK is required}"
apk="$sdk/staging_dir/host/bin/apk"
out="${MYWRT_OUT_DIR:-$repo/dist/packages}"
version="${MYWRT_SEMVER:?release version required}"
apk_version="${MYWRT_PKG_VERSION:?}-r${MYWRT_PKG_RELEASE:?}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
old_commit=c1d3ae7ffaaf1873aad0f1ac0a16952b3f7b03df
# Checkout uses a shallow history. Read the immutable public release commit.
curl --fail --silent --show-error --location --connect-timeout 10 --max-time 60 \
  "https://raw.githubusercontent.com/mike126126/MyWrt/$old_commit/backend/bin/mywrt-updater" > "$work/old-updater.sh"
# Exclude command dispatch; source only the original functions. All state paths
# point into a temporary host directory and no APK install or RPC is invoked.
awk '/^ACTION="\$\{1:-status\}"/ { exit } { print }' "$work/old-updater.sh" > "$work/functions.sh"
grep -q '^audit_apk_strict()' "$work/functions.sh"
grep -q '^semver_cmp()' "$work/functions.sh"
if grep -q '^ACTION=' "$work/functions.sh"; then exit 1; fi
mkdir -p "$work/audit"
MYWRT_ETC="$work/etc" MYWRT_RUN="$work/run" MYWRT_APK_BIN="$apk" \
  sh -eu -c '
    . "$1"
    [ "$(semver_cmp "$2" 0.1.0-alpha.1-test.6)" = 1 ]
    audit_apk_strict "$3" core "$5"
    audit_apk_strict "$4" ui "$5"
  ' sh "$work/functions.sh" "$version" "$out/mywrt-core-$apk_version.apk" \
  "$out/luci-theme-mywrt-$apk_version.apk" "$work/audit"
echo "Released test.6 updater accepts candidate $version APKs and version ordering: PASS"
