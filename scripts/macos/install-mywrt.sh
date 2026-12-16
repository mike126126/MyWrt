#!/usr/bin/env bash
# MyWrt macOS One-Click Safe Test Installer for OpenWrt 25.12+ (APK v3)
# Uses only standard macOS tools (bash, shasum, tar, ssh).
# Compatible with OpenWrt Dropbear (uses tar-over-ssh, no SFTP subsystem needed).
# Never logs passwords and never bypasses SSH host key verification.
set -euo pipefail

HOST="${MYWRT_ROUTER_HOST:-192.168.88.1}"
PORT="${MYWRT_ROUTER_PORT:-51922}"
USER_NAME="${MYWRT_ROUTER_USER:-root}"
AUTO_YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--host) HOST="$2"; shift 2 ;;
    -p|--port) PORT="$2"; shift 2 ;;
    -u|--user) USER_NAME="$2"; shift 2 ;;
    -y|--yes) AUTO_YES=1; shift ;;
    --help)
      echo "Usage: $0 [-h router_ip] [-p ssh_port] [-u ssh_user] [-y]"
      echo "Defaults: host=${HOST}, port=${PORT}, user=${USER_NAME}"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUNDLE_DIR=""
for candidate in "${SCRIPT_DIR}/.." "${SCRIPT_DIR}" "${SCRIPT_DIR}/../../dist/packages"; do
  if [ -f "${candidate}/SHA256SUMS" ] && [ -f "${candidate}/mywrt-test-signing.pub.pem" ]; then
    BUNDLE_DIR="$(cd "${candidate}" && pwd)"
    break
  fi
done
[ -n "${BUNDLE_DIR}" ] || { echo "ERROR: Could not locate SHA256SUMS and mywrt-test-signing.pub.pem." >&2; exit 1; }

INSTALL_SH=""
UNINSTALL_SH=""
for p in "${BUNDLE_DIR}/install-test.sh" "${BUNDLE_DIR}/scripts/install/install-test.sh" "${SCRIPT_DIR}/../install/install-test.sh"; do
  [ -f "${p}" ] && INSTALL_SH="${p}" && break
done
for p in "${BUNDLE_DIR}/uninstall-test.sh" "${BUNDLE_DIR}/scripts/uninstall/uninstall-test.sh" "${SCRIPT_DIR}/../uninstall/uninstall-test.sh"; do
  [ -f "${p}" ] && UNINSTALL_SH="${p}" && break
done
[ -n "${INSTALL_SH}" ] || { echo "ERROR: install-test.sh not found." >&2; exit 1; }
[ -n "${UNINSTALL_SH}" ] || { echo "ERROR: uninstall-test.sh not found." >&2; exit 1; }

echo "==> 1. Verifying local SHA256SUMS on macOS..."
(cd "${BUNDLE_DIR}" && shasum -a 256 -c SHA256SUMS)

echo "==> 2. Checking target router identity and compatibility (${USER_NAME}@${HOST}:${PORT})..."
TARGET_INFO="$(ssh -p "${PORT}" "${USER_NAME}@${HOST}" \
  'printf "Model: %s\n" "$(tr -d "\0" < /proc/device-tree/model 2>/dev/null || uname -m)"; grep -E "^(NAME|VERSION_ID|OPENWRT_ARCH)=" /etc/os-release 2>/dev/null || true; apk --version 2>/dev/null || echo "apk: MISSING"')"

echo "------------------------------------------------------------"
printf '%s\n' "${TARGET_INFO}"
echo "------------------------------------------------------------"
echo "Packages to install from ${BUNDLE_DIR}:"
ls -1 "${BUNDLE_DIR}"/*.apk "${BUNDLE_DIR}/mywrt-test-signing.pub.pem"
echo "------------------------------------------------------------"

if printf '%s\n' "${TARGET_INFO}" | grep -q 'apk: MISSING'; then
  echo "ERROR: Target router does not have apk installed. Aborting." >&2
  exit 1
fi

if [ "${AUTO_YES}" != "1" ]; then
  printf 'Proceed with safe coexisting installation on %s? [y/N] ' "${HOST}"
  read -r reply
  case "${reply}" in
    y|Y|yes|YES) ;;
    *) echo "Cancelled by user."; exit 0 ;;
  esac
fi

echo "==> 3. Transferring verified packages and scripts via Dropbear-compatible tar-over-ssh..."
STAGE="$(mktemp -d)"
trap 'rm -rf "${STAGE}"' EXIT
cp "${BUNDLE_DIR}"/*.apk "${BUNDLE_DIR}/SHA256SUMS" "${BUNDLE_DIR}/mywrt-test-signing.pub.pem" "${STAGE}/"
cp "${INSTALL_SH}" "${STAGE}/install-test.sh"
cp "${UNINSTALL_SH}" "${STAGE}/uninstall-test.sh"

(cd "${STAGE}" && COPYFILE_DISABLE=1 tar -cf - ./*) | \
  ssh -p "${PORT}" "${USER_NAME}@${HOST}" \
  'rm -rf /tmp/mywrt-test && mkdir -p /tmp/mywrt-test && tar -xf - -C /tmp/mywrt-test && sh /tmp/mywrt-test/install-test.sh /tmp/mywrt-test'

echo ""
echo "==> Done! Open MyWrt in your browser:"
echo "    HTTP  (LAN web):  http://${HOST}/mywrt/"
echo "    HTTPS (PWA):      https://<your-trusted-router-domain>/mywrt/"
echo "    Native LuCI:      http://${HOST}/cgi-bin/luci"
echo "    Safe uninstall:   bash \"${SCRIPT_DIR}/uninstall-mywrt.sh\" -h ${HOST} -p ${PORT} -u ${USER_NAME}"
