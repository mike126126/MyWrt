#!/usr/bin/env bash
# Reproducible OpenWrt SDK build; no custom release signing secrets.
# Release integrity is verified against official GitHub asset digests; no custom key provisioning.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
OUT_DIR="${MYWRT_OUT_DIR:-${REPO_ROOT}/dist/packages}"

MYWRT_SEMVER="${MYWRT_SEMVER:-0.1.0-alpha.1-test.7}"
MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION:-0.1.0_alpha1}"
MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE:-7}"
MYWRT_CHANNEL="${MYWRT_CHANNEL:-development}"
if [ ! -d "${SDK_DIR}" ] || [ ! -f "${SDK_DIR}/rules.mk" ]; then
  echo "ERROR: OpenWrt SDK not found at ${SDK_DIR}" >&2
  exit 1
fi
APK_BIN="${SDK_DIR}/staging_dir/host/bin/apk"
[ -x "${APK_BIN}" ] || { echo "ERROR: Host apk binary not found at ${APK_BIN}" >&2; exit 1; }

APK_VERSION="${MYWRT_PKG_VERSION}-r${MYWRT_PKG_RELEASE}"

echo "==> 1. Building frontend production bundle (version=${MYWRT_SEMVER})..."
(
  cd "${REPO_ROOT}/frontend"
  MYWRT_SEMVER="${MYWRT_SEMVER}" npm run build
)

echo "==> 2. Staging package source trees into SDK (${APK_VERSION})..."
rm -rf "${SDK_DIR}/package/mywrt-core" "${SDK_DIR}/package/luci-theme-mywrt"
mkdir -p \
  "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode" \
  "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d" \
  "${SDK_DIR}/package/mywrt-core/files/usr/libexec/mywrt" \
  "${SDK_DIR}/package/mywrt-core/files/usr/bin" \
  "${SDK_DIR}/package/luci-theme-mywrt/files/www/luci-static/mywrt"

cp "${REPO_ROOT}/packages/mywrt-core/Makefile" "${SDK_DIR}/package/mywrt-core/Makefile"
sed -e "s/0\.1\.0-alpha\.1-test\.3/${MYWRT_SEMVER}/g" -e "s/0\.1\.0_alpha1-r3/${APK_VERSION}/g" "${REPO_ROOT}/backend/ucode/mywrt" > "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/ucode/mywrt"
cp "${REPO_ROOT}/backend/acl/mywrt-core.json" "${SDK_DIR}/package/mywrt-core/files/usr/share/rpcd/acl.d/mywrt-core.json"
cp "${REPO_ROOT}/backend/bin/mywrt-updater" "${SDK_DIR}/package/mywrt-core/files/usr/libexec/mywrt/mywrt-updater"
cp "${REPO_ROOT}/backend/bin/mywrt" "${SDK_DIR}/package/mywrt-core/files/usr/bin/mywrt"

cp "${REPO_ROOT}/packages/luci-theme-mywrt/Makefile" "${SDK_DIR}/package/luci-theme-mywrt/Makefile"
cp -R "${REPO_ROOT}/packages/luci-theme-mywrt/root" "${SDK_DIR}/package/luci-theme-mywrt/"
install -m 755 "${REPO_ROOT}/packages/luci-theme-mywrt/integration/root-response.sh" "${SDK_DIR}/package/luci-theme-mywrt/root/usr/libexec/mywrt/root-response"
chmod 755 "${SDK_DIR}/package/luci-theme-mywrt/root/www/cgi-bin/mywrt-root"
chmod 755 "${SDK_DIR}/package/luci-theme-mywrt/root/usr/libexec/mywrt/theme-register" "${SDK_DIR}/package/luci-theme-mywrt/root/etc/uci-defaults/30-luci-theme-mywrt"
cp -R "${REPO_ROOT}/frontend/dist/." "${SDK_DIR}/package/luci-theme-mywrt/files/www/luci-static/mywrt/"

echo "==> 3. Compiling APK packages with OpenWrt 25.12.6 SDK..."
(
  cd "${SDK_DIR}"
  rm -rf bin/packages/aarch64_generic/base/mywrt-core*.apk bin/packages/aarch64_generic/base/luci-theme-mywrt*.apk
  make defconfig >/dev/null
  make package/mywrt-core/compile MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION}" MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE}" V=s
  make package/luci-theme-mywrt/compile MYWRT_PKG_VERSION="${MYWRT_PKG_VERSION}" MYWRT_PKG_RELEASE="${MYWRT_PKG_RELEASE}" V=s
)

echo "==> 4. Collecting APK packages..."
mkdir -p "${OUT_DIR}"
rm -f "${OUT_DIR}"/*.apk "${OUT_DIR}/SHA256SUMS" "${OUT_DIR}/manifest.json" "${OUT_DIR}/manifest.json.sig"
CORE_FILE="mywrt-core-${APK_VERSION}.apk"
UI_FILE="luci-theme-mywrt-${APK_VERSION}.apk"
find "${SDK_DIR}/bin/packages" -type f \( -name "${CORE_FILE}" -o -name "${UI_FILE}" \) -exec cp -v {} "${OUT_DIR}/" \;
for fname in "${CORE_FILE}" "${UI_FILE}"; do
  pkg="${OUT_DIR}/${fname}"
  [ -s "${pkg}" ] || { echo "Missing APK ${pkg}" >&2; exit 1; }
  dump="$("${APK_BIN}" adbdump "${pkg}")"
  files="$(printf '%s\n' "${dump}" | awk '
    /^paths:/ { in_paths=1; next }
    in_paths && /^[a-z]+:/ { in_paths=0 }
    in_paths && /^  - name: / { dir=substr($0, 11); next }
    in_paths && /^      - name: / { f=substr($0, 15); print dir "/" f }
  ')"
  [ -n "${files}" ] || { echo "Empty file list: ${fname}" >&2; exit 1; }
  while IFS= read -r fpath; do
    case "${fpath}" in *..*|/*) exit 1 ;; esac
    case "${fname}:${fpath}" in
      mywrt-core-*:lib/apk/packages/mywrt-core.list|mywrt-core-*:usr/share/rpcd/acl.d/mywrt-core.json|mywrt-core-*:usr/share/rpcd/ucode/mywrt|mywrt-core-*:usr/libexec/mywrt/mywrt-updater|mywrt-core-*:usr/bin/mywrt|luci-theme-mywrt-*:lib/apk/packages/luci-theme-mywrt.list|luci-theme-mywrt-*:www/luci-static/mywrt/*|luci-theme-mywrt-*:www/mywrt-sw.js|luci-theme-mywrt-*:www/cgi-bin/mywrt-root|luci-theme-mywrt-*:usr/libexec/mywrt/root-response|luci-theme-mywrt-*:www/luci-static/resources/menu-mywrt.js|luci-theme-mywrt-*:etc/uci-defaults/30-luci-theme-mywrt|luci-theme-mywrt-*:usr/libexec/mywrt/theme-register|luci-theme-mywrt-*:usr/share/ucode/luci/template/themes/mywrt/header.ut|luci-theme-mywrt-*:usr/share/ucode/luci/template/themes/mywrt/footer.ut|luci-theme-mywrt-*:usr/share/ucode/luci/template/themes/mywrt/sysauth.ut) ;;
      *) echo "Unexpected path in ${fname}: ${fpath}" >&2; exit 1 ;;
    esac
  done <<< "${files}"
  if [ "$fname" = "$UI_FILE" ]; then
    for required_path in \
      www/cgi-bin/mywrt-root www/mywrt-sw.js usr/libexec/mywrt/root-response \
      usr/libexec/mywrt/theme-register etc/uci-defaults/30-luci-theme-mywrt \
      www/luci-static/mywrt/index.html www/luci-static/mywrt/manifest.json \
      www/luci-static/mywrt/sw.js www/luci-static/mywrt/compat.css \
      www/luci-static/mywrt/icons/logo.svg www/luci-static/mywrt/icons/icon-512.png \
      www/luci-static/mywrt/icons/maskable-512.png www/luci-static/resources/menu-mywrt.js \
      usr/share/ucode/luci/template/themes/mywrt/header.ut \
      usr/share/ucode/luci/template/themes/mywrt/footer.ut \
      usr/share/ucode/luci/template/themes/mywrt/sysauth.ut; do
      grep -Fxq "$required_path" <<< "$files" || { echo "Missing required root theme path: $required_path" >&2; exit 1; }
    done
    echo 'APK root theme layout and approved icon assets: PASS'
  fi
done
python3 - "${REPO_ROOT}" "${OUT_DIR}" "${MYWRT_SEMVER}" "${CORE_FILE}" "${UI_FILE}" <<'PY'
from pathlib import Path
import sys, hashlib, json, subprocess
root, out = map(Path, sys.argv[1:3])
version, core, ui = sys.argv[3:]
tag = "v" + version
base = "https://github.com/mike126126/MyWrt/releases/download/" + tag
assets = []
for name in (core, ui):
    data = (out / name).read_bytes()
    assets.append({"name":name, "size":len(data), "digest":"sha256:"+hashlib.sha256(data).hexdigest(), "state":"uploaded", "browser_download_url":base+"/"+name})
release = {"tag_name":tag,"draft":False,"prerelease":"-" in version,"target_commitish":subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip(),"body":"Pinned first-install release","assets":assets}
template = (root / "install.sh").read_text()
updater = (root / "backend/bin/mywrt-updater").read_text()
marker = "\t# @MYWRT_EMBEDDED_UPDATER@\n\treturn 1"
assert template.count(marker) == 1
assert "\nMYWRT_UPDATER_PAYLOAD\n" not in updater
release_marker = "\t# @MYWRT_EMBEDDED_RELEASE@\n\treturn 1"
assert template.count(release_marker) == 1
template = template.replace(release_marker, "cat <<'MYWRT_RELEASE_PAYLOAD'\n" + json.dumps(release,separators=(",",":")) + "\nMYWRT_RELEASE_PAYLOAD")
(out / "install.sh").write_text(template.replace(marker, "cat <<'MYWRT_UPDATER_PAYLOAD'\n" + updater.rstrip("\n") + "\nMYWRT_UPDATER_PAYLOAD"))
PY
sh -n "${OUT_DIR}/install.sh"
(cd "${OUT_DIR}" && sha256sum "${CORE_FILE}" "${UI_FILE}" install.sh > SHA256SUMS)
echo "Release artifacts ready: ${OUT_DIR}"
