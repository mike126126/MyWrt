#!/usr/bin/env bash
# Reproducible build & signing script for MyWrt OpenWrt 25.12.6 APK packages.
# Usage:
#   OPENWRT_SDK_DIR=/path/to/openwrt-sdk-25.12.6-rockchip-armv8_... ./scripts/build/build-packages.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
OUT_DIR="${REPO_ROOT}/dist/packages"
KEY_DIR="${MYWRT_KEY_DIR:-${HOME}/mywrt-signing}"
SIGN_KEY="${MYWRT_SIGN_KEY:-${KEY_DIR}/mywrt-test-signing.key.pem}"
PUB_KEY_NAME="mywrt-test-signing.pub.pem"

if [ ! -d "${SDK_DIR}" ] || [ ! -f "${SDK_DIR}/rules.mk" ]; then
  echo "ERROR: OpenWrt SDK not found at ${SDK_DIR}" >&2
  echo "Set OPENWRT_SDK_DIR to an extracted OpenWrt 25.12.6 SDK directory." >&2
  exit 1
fi

APK_BIN="${SDK_DIR}/staging_dir/host/bin/apk"
if [ ! -x "${APK_BIN}" ]; then
  echo "ERROR: Host apk binary not found at ${APK_BIN}" >&2
  exit 1
fi

echo "==> 1. Building frontend production bundle..."
(cd "${REPO_ROOT}/frontend" && npm run build)

echo "==> 2. Preparing ECDSA signing keypair (kept outside git repo)..."
mkdir -p "${KEY_DIR}"
chmod 700 "${KEY_DIR}"
if [ ! -f "${SIGN_KEY}" ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out "${SIGN_KEY}"
  chmod 600 "${SIGN_KEY}"
  echo "Generated new test signing private key at ${SIGN_KEY}"
fi

echo "==> 3. Staging package source trees into SDK..."
rm -rf "${SDK_DIR}/package/mywrt-core" "${SDK_DIR}/package/luci-theme-mywrt"
mkdir -p "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode"
mkdir -p "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d"
mkdir -p "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt"

cp "${REPO_ROOT}/packages/mywrt-core/Makefile" "${SDK_DIR}/package/mywrt-core/Makefile"
cp "${REPO_ROOT}/backend/ucode/mywrt" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode/mywrt"
cp "${REPO_ROOT}/backend/acl/mywrt-core.json" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d/mywrt-core.json"

cp "${REPO_ROOT}/packages/luci-theme-mywrt/Makefile" "${SDK_DIR}/package/luci-theme-mywrt/Makefile"
cp -R "${REPO_ROOT}/frontend/dist/." "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt/"

echo "==> 4. Configuring SDK and compiling APK packages..."
(
  cd "${SDK_DIR}"
  make defconfig >/dev/null
  make package/mywrt-core/compile V=s
  make package/luci-theme-mywrt/compile V=s
)

echo "==> 5. Collecting, signing, and verifying APK v3 packages..."
mkdir -p "${OUT_DIR}"
rm -f "${OUT_DIR}"/*.apk "${OUT_DIR}/SHA256SUMS" "${OUT_DIR}/${PUB_KEY_NAME}"
find "${SDK_DIR}/bin/packages" -type f \( -name 'mywrt-core*.apk' -o -name 'luci-theme-mywrt*.apk' \) -exec cp -v {} "${OUT_DIR}/" \;

openssl pkey -in "${SIGN_KEY}" -pubout -out "${OUT_DIR}/${PUB_KEY_NAME}"

TMP_KEYS="$(mktemp -d)"
trap 'rm -rf "${TMP_KEYS}"' EXIT
cp "${OUT_DIR}/${PUB_KEY_NAME}" "${TMP_KEYS}/${PUB_KEY_NAME}"

for pkg in "${OUT_DIR}"/*.apk; do
  "${APK_BIN}" adbsign --allow-untrusted --sign-key "${SIGN_KEY}" "${pkg}"
  "${APK_BIN}" verify --keys-dir "${TMP_KEYS}" "${pkg}"
done

echo "==> 6. Auditing strict APK file path whitelist..."
for pkg in "${OUT_DIR}"/*.apk; do
  base="$(basename "${pkg}")"
  dump="$("${APK_BIN}" adbdump "${pkg}")"
  files="$(printf '%s\n' "${dump}" | awk '
    /^paths:/ { in_paths=1; next }
    in_paths && /^[a-z]+:/ { in_paths=0 }
    in_paths && /^  - name: / { dir=substr($0, 11); next }
    in_paths && /^      - name: / { f=substr($0, 15); print dir "/" f }
  ')"
  if [ -z "${files}" ]; then
    echo "ERROR: No files extracted from ${base}" >&2
    exit 1
  fi
  echo "--- ${base} files ---"
  printf '%s\n' "${files}"
  while IFS= read -r fpath; do
    case "${base}" in
      mywrt-core-*.apk)
        case "${fpath}" in
          lib/apk/packages/mywrt-core.list|usr/share/rpcd/acl.d/mywrt-core.json|usr/share/rpcd/ucode/mywrt) ;;
          *) echo "ERROR: Unexpected file in ${base}: ${fpath}" >&2; exit 1 ;;
        esac
        ;;
      luci-theme-mywrt-*.apk)
        case "${fpath}" in
          lib/apk/packages/luci-theme-mywrt.list|www/mywrt/*) ;;
          *) echo "ERROR: Unexpected file in ${base}: ${fpath}" >&2; exit 1 ;;
        esac
        ;;
    esac
  done <<< "${files}"
done

echo "==> 7. Generating SHA256SUMS..."
(
  cd "${OUT_DIR}"
  sha256sum ./*.apk "${PUB_KEY_NAME}" > SHA256SUMS
  cat SHA256SUMS
)

echo "==> Done! Signed APK artifacts written to ${OUT_DIR}"
