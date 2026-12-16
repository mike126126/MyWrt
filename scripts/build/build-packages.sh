#!/usr/bin/env bash
# Reproducible build, persistent signing, manifest & channel index generator for MyWrt OpenWrt 25.12.6 APK packages.
# NEVER generates throwaway keys: fails closed if persistent signing private keys are absent.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
OUT_DIR="${MYWRT_OUT_DIR:-${REPO_ROOT}/dist/packages}"

MYWRT_SEMVER="${MYWRT_SEMVER:-0.1.0-alpha.1-test.2}"
MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION:-0.1.0_alpha1}"
MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE:-2}"
MYWRT_CHANNEL="${MYWRT_CHANNEL:-development}"
MYWRT_SIGNING_KEY_ID="${MYWRT_SIGNING_KEY_ID:-mywrt-dev-v1}"
MYWRT_RELEASE_NOTES="${MYWRT_RELEASE_NOTES:-MyWrt ${MYWRT_SEMVER} development pre-release.}"
MYWRT_DOWNLOAD_BASE="${MYWRT_DOWNLOAD_BASE:-https://github.com/mike126126/MyWrt/releases/download/v${MYWRT_SEMVER}}"
MYWRT_MIRROR_BASE="${MYWRT_MIRROR_BASE:-}"

KEY_DIR="${MYWRT_KEY_DIR:-${HOME}/mywrt-signing/dev-v1}"
APK_SIGN_KEY="${MYWRT_APK_SIGN_KEY:-${KEY_DIR}/${MYWRT_SIGNING_KEY_ID}.apk.key.pem}"
USIGN_SEC_KEY="${MYWRT_USIGN_SEC_KEY:-${KEY_DIR}/${MYWRT_SIGNING_KEY_ID}.usign.sec}"
APK_PUB_KEY="${REPO_ROOT}/keys/${MYWRT_SIGNING_KEY_ID}.apk.pub.pem"
USIGN_PUB_KEY="${REPO_ROOT}/keys/${MYWRT_SIGNING_KEY_ID}.usign.pub"

if [ ! -d "${SDK_DIR}" ] || [ ! -f "${SDK_DIR}/rules.mk" ]; then
  echo "ERROR: OpenWrt SDK not found at ${SDK_DIR}" >&2
  exit 1
fi
APK_BIN="${SDK_DIR}/staging_dir/host/bin/apk"
USIGN_BIN="${SDK_DIR}/staging_dir/host/bin/usign"
[ -x "${APK_BIN}" ] || { echo "ERROR: Host apk binary not found at ${APK_BIN}" >&2; exit 1; }
[ -x "${USIGN_BIN}" ] || { echo "ERROR: Host usign binary not found at ${USIGN_BIN}" >&2; exit 1; }

# Fail closed if persistent signing keys are missing (never generate random keys!)
[ -f "${APK_SIGN_KEY}" ] || { echo "ERROR: Persistent APK signing private key missing: ${APK_SIGN_KEY}" >&2; exit 1; }
[ -f "${USIGN_SEC_KEY}" ] || { echo "ERROR: Persistent usign private key missing: ${USIGN_SEC_KEY}" >&2; exit 1; }
[ -f "${APK_PUB_KEY}" ] || { echo "ERROR: Committed APK public key missing: ${APK_PUB_KEY}" >&2; exit 1; }
[ -f "${USIGN_PUB_KEY}" ] || { echo "ERROR: Committed usign public key missing: ${USIGN_PUB_KEY}" >&2; exit 1; }

GIT_COMMIT="$(cd "${REPO_ROOT}" && git rev-parse HEAD)"
APK_VERSION="${MYWRT_PKG_VERSION}-r${MYWRT_PKG_RELEASE}"

echo "==> 1. Building frontend production bundle (version=${MYWRT_SEMVER})..."
(
  cd "${REPO_ROOT}/frontend"
  npm run build
)
PWA_VERSION="$(node -e "const v=JSON.parse(require('fs').readFileSync('${REPO_ROOT}/frontend/dist/version.json','utf8')); console.log(v.version+'-'+v.cache)")"

echo "==> 2. Staging package source trees into SDK (${APK_VERSION})..."
rm -rf "${SDK_DIR}/package/mywrt-core" "${SDK_DIR}/package/luci-theme-mywrt"
mkdir -p \
  "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode" \
  "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d" \
  "${SDK_DIR}/package/mywrt-core/files/usr/libexec/mywrt" \
  "${SDK_DIR}/package/mywrt-core/files/usr/bin" \
  "${SDK_DIR}/package/mywrt-core/files/etc/mywrt/keys" \
  "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt"

cp "${REPO_ROOT}/packages/mywrt-core/Makefile" "${SDK_DIR}/package/mywrt-core/Makefile"
cp "${REPO_ROOT}/backend/ucode/mywrt" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode/mywrt"
cp "${REPO_ROOT}/backend/acl/mywrt-core.json" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d/mywrt-core.json"
cp "${REPO_ROOT}/backend/bin/mywrt-updater" "${SDK_DIR}/package/mywrt-core/files/usr/libexec/mywrt/mywrt-updater"
cp "${REPO_ROOT}/backend/bin/mywrt" "${SDK_DIR}/package/mywrt-core/files/usr/bin/mywrt"
cp "${APK_PUB_KEY}" "${SDK_DIR}/package/mywrt-core/files/etc/mywrt/keys/"
cp "${USIGN_PUB_KEY}" "${SDK_DIR}/package/mywrt-core/files/etc/mywrt/keys/"

cp "${REPO_ROOT}/packages/luci-theme-mywrt/Makefile" "${SDK_DIR}/package/luci-theme-mywrt/Makefile"
cp -R "${REPO_ROOT}/frontend/dist/." "${SDK_DIR}/package/luci-theme-mywrt/files/www/mywrt/"

echo "==> 3. Compiling APK packages with OpenWrt 25.12.6 SDK..."
(
  cd "${SDK_DIR}"
  rm -rf bin/packages/aarch64_generic/base/mywrt-core*.apk bin/packages/aarch64_generic/base/luci-theme-mywrt*.apk
  make defconfig >/dev/null
  make package/mywrt-core/compile MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION}" MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE}" V=s
  make package/luci-theme-mywrt/compile MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION}" MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE}" V=s
)

echo "==> 4. Collecting, signing, and verifying APK v3 packages..."
mkdir -p "${OUT_DIR}"
rm -f "${OUT_DIR}"/*.apk "${OUT_DIR}/SHA256SUMS" "${OUT_DIR}/manifest.json" "${OUT_DIR}/manifest.json.sig"
find "${SDK_DIR}/bin/packages" -type f \( -name "mywrt-core-${APK_VERSION}.apk" -o -name "luci-theme-mywrt-${APK_VERSION}.apk" \) -exec cp -v {} "${OUT_DIR}/" \;
cp "${APK_PUB_KEY}" "${USIGN_PUB_KEY}" "${OUT_DIR}/"

TMP_KEYS="$(mktemp -d)"
trap 'rm -rf "${TMP_KEYS}"' EXIT
cp "${APK_PUB_KEY}" "${TMP_KEYS}/"

CORE_FILE="mywrt-core-${APK_VERSION}.apk"
UI_FILE="luci-theme-mywrt-${APK_VERSION}.apk"

for fname in "${CORE_FILE}" "${UI_FILE}"; do
  pkg="${OUT_DIR}/${fname}"
  [ -f "${pkg}" ] || { echo "ERROR: Expected APK not built: ${pkg}" >&2; exit 1; }
  "${APK_BIN}" adbsign --allow-untrusted --sign-key "${APK_SIGN_KEY}" "${pkg}"
  "${APK_BIN}" verify --keys-dir "${TMP_KEYS}" "${pkg}"
done

echo "==> 5. Auditing strict APK file path whitelist..."
for fname in "${CORE_FILE}" "${UI_FILE}"; do
  pkg="${OUT_DIR}/${fname}"
  dump="$("${APK_BIN}" adbdump "${pkg}")"
  files="$(printf '%s\n' "${dump}" | awk '
    /^paths:/ { in_paths=1; next }
    in_paths && /^[a-z]+:/ { in_paths=0 }
    in_paths && /^  - name: / { dir=substr($0, 11); next }
    in_paths && /^      - name: / { f=substr($0, 15); print dir "/" f }
  ')"
  [ -n "${files}" ] || { echo "ERROR: Empty file list in ${fname}" >&2; exit 1; }
  while IFS= read -r fpath; do
    case "${fname}" in
      mywrt-core-*.apk)
        case "${fpath}" in
          lib/apk/packages/mywrt-core.list|usr/share/rpcd/acl.d/mywrt-core.json|usr/share/rpcd/ucode/mywrt|usr/libexec/mywrt/mywrt-updater|usr/bin/mywrt|etc/mywrt/keys/*) ;;
          *) echo "ERROR: Unexpected path in ${fname}: ${fpath}" >&2; exit 1 ;;
        esac
        ;;
      luci-theme-mywrt-*.apk)
        case "${fpath}" in
          lib/apk/packages/luci-theme-mywrt.list|www/mywrt/*) ;;
          *) echo "ERROR: Unexpected path in ${fname}: ${fpath}" >&2; exit 1 ;;
        esac
        ;;
    esac
  done <<< "${files}"
done

echo "==> 6. Generating signed manifest.json & SHA256SUMS..."
CORE_SHA="$(sha256sum "${OUT_DIR}/${CORE_FILE}" | awk '{print $1}')"
UI_SHA="$(sha256sum "${OUT_DIR}/${UI_FILE}" | awk '{print $1}')"
CORE_SIZE="$(wc -c < "${OUT_DIR}/${CORE_FILE}" | tr -d ' ')"
UI_SIZE="$(wc -c < "${OUT_DIR}/${UI_FILE}" | tr -d ' ')"
TOTAL_SIZE="$((CORE_SIZE + UI_SIZE))"
PUBLISHED_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
EXPIRES_EPOCH="$(( $(date -u '+%s') + 15552000 ))"
EXPIRES_AT="$(date -u -d "@${EXPIRES_EPOCH}" '+%Y-%m-%dT%H:%M:%SZ')"
CORE_MIRROR=""
UI_MIRROR=""
if [ -n "${MYWRT_MIRROR_BASE}" ]; then
  CORE_MIRROR="${MYWRT_MIRROR_BASE}/${CORE_FILE}"
  UI_MIRROR="${MYWRT_MIRROR_BASE}/${UI_FILE}"
fi

cat > "${OUT_DIR}/manifest.json" <<EOF
{
  "schema_version": 1,
  "version": "${MYWRT_SEMVER}",
  "apk_version": "${APK_VERSION}",
  "channel": "${MYWRT_CHANNEL}",
  "published_at": "${PUBLISHED_AT}",
  "expires_at": "${EXPIRES_AT}",
  "expires_epoch": ${EXPIRES_EPOCH},
  "git_commit": "${GIT_COMMIT}",
  "min_upgrade_version": "0.1.0-alpha.1-test.1",
  "protocol_version": "1",
  "supported_openwrt": ">=25.12.0",
  "package_manager": "apk",
  "arch": "noarch",
  "verified_firmwares": ["OpenWrt 25.12.6 (rockchip/armv8)"],
  "core_package": "mywrt-core",
  "core_filename": "${CORE_FILE}",
  "core_size_bytes": ${CORE_SIZE},
  "core_sha256": "${CORE_SHA}",
  "core_url": "${MYWRT_DOWNLOAD_BASE}/${CORE_FILE}",
  "core_mirror_url": "${CORE_MIRROR}",
  "ui_package": "luci-theme-mywrt",
  "ui_filename": "${UI_FILE}",
  "ui_size_bytes": ${UI_SIZE},
  "ui_sha256": "${UI_SHA}",
  "ui_url": "${MYWRT_DOWNLOAD_BASE}/${UI_FILE}",
  "ui_mirror_url": "${UI_MIRROR}",
  "total_size_bytes": ${TOTAL_SIZE},
  "release_notes": "${MYWRT_RELEASE_NOTES}",
  "requires_reboot": false,
  "signing_key_id": "${MYWRT_SIGNING_KEY_ID}",
  "pwa_version": "${PWA_VERSION}",
  "compatibility": {
    "ipk_supported": false,
    "apk_v3_supported": true
  }
}
EOF

"${USIGN_BIN}" -S -m "${OUT_DIR}/manifest.json" -s "${USIGN_SEC_KEY}" -x "${OUT_DIR}/manifest.json.sig"
"${USIGN_BIN}" -V -m "${OUT_DIR}/manifest.json" -p "${USIGN_PUB_KEY}" -x "${OUT_DIR}/manifest.json.sig"

(
  cd "${OUT_DIR}"
  sha256sum "${CORE_FILE}" "${UI_FILE}" manifest.json manifest.json.sig "${MYWRT_SIGNING_KEY_ID}.apk.pub.pem" "${MYWRT_SIGNING_KEY_ID}.usign.pub" > SHA256SUMS
  cat SHA256SUMS
)
echo "==> Signed release artifacts ready in ${OUT_DIR}"
