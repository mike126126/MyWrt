#!/usr/bin/env bash
# Reproducible build script for MyWrt OpenWrt APK packages using the official OpenWrt 25.12.6 SDK.
# Usage:
#   OPENWRT_SDK_DIR=/path/to/openwrt-sdk-25.12.6-rockchip-armv8_... ./scripts/build/build-packages.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
OUT_DIR="${REPO_ROOT}/dist/packages"

if [ ! -d "${SDK_DIR}" ] || [ ! -f "${SDK_DIR}/rules.mk" ]; then
  echo "ERROR: OpenWrt SDK not found at ${SDK_DIR}" >&2
  echo "Set OPENWRT_SDK_DIR to an extracted OpenWrt 25.12.6 SDK directory." >&2
  exit 1
fi

echo "==> 1. Building frontend production bundle..."
(cd "${REPO_ROOT}/frontend" && npm run build)

echo "==> 2. Staging package source trees into SDK..."
rm -rf "${SDK_DIR}/package/mywrt-core" "${SDK_DIR}/package/luci-theme-mywrt"
mkdir -p "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode"
mkdir -p "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d"
mkdir -p "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt"

cp "${REPO_ROOT}/packages/mywrt-core/Makefile" "${SDK_DIR}/package/mywrt-core/Makefile"
cp "${REPO_ROOT}/backend/ucode/mywrt" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode/mywrt"
cp "${REPO_ROOT}/backend/acl/mywrt-core.json" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d/mywrt-core.json"

cp "${REPO_ROOT}/packages/luci-theme-mywrt/Makefile" "${SDK_DIR}/package/luci-theme-mywrt/Makefile"
cp -R "${REPO_ROOT}/frontend/dist/." "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt/"

echo "==> 3. Configuring SDK and compiling APK packages..."
(
  cd "${SDK_DIR}"
  make defconfig >/dev/null
  make package/mywrt-core/compile V=s
  make package/luci-theme-mywrt/compile V=s
)

echo "==> 4. Collecting built APK artifacts and SHA256 checksums..."
mkdir -p "${OUT_DIR}"
rm -f "${OUT_DIR}"/*.apk "${OUT_DIR}/SHA256SUMS"
find "${SDK_DIR}/bin/packages" -type f \( -name 'mywrt-core*.apk' -o -name 'luci-theme-mywrt*.apk' \) -exec cp -v {} "${OUT_DIR}/" \;

(
  cd "${OUT_DIR}"
  sha256sum *.apk > SHA256SUMS
  cat SHA256SUMS
)

echo "==> 5. Verifying APK v3 package metadata & file lists..."
APK_BIN="${SDK_DIR}/staging_dir/host/bin/apk"
if [ -x "${APK_BIN}" ]; then
  for pkg in "${OUT_DIR}"/*.apk; do
    echo "--- $(basename "${pkg}") ---"
    "${APK_BIN}" adbdump "${pkg}" 2>/dev/null | grep -E '^(  name|  version|  arch|  license|  - name):' | head -30 || true
  done
fi

echo "==> Done! Artifacts written to ${OUT_DIR}"
