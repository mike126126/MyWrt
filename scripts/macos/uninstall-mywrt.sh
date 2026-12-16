#!/usr/bin/env bash
# MyWrt macOS One-Click Safe Uninstaller for OpenWrt 25.12+ (APK v3)
set -euo pipefail

HOST="${MYWRT_ROUTER_HOST:-192.168.88.1}"
PORT="${MYWRT_ROUTER_PORT:-51922}"
USER_NAME="${MYWRT_ROUTER_USER:-root}"

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--host) HOST="$2"; shift 2 ;;
    -p|--port) PORT="$2"; shift 2 ;;
    -u|--user) USER_NAME="$2"; shift 2 ;;
    --help)
      echo "Usage: $0 [-h router_ip] [-p ssh_port] [-u ssh_user]"
      echo "Defaults: host=${HOST}, port=${PORT}, user=${USER_NAME}"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
UNINSTALL_SH=""
for p in \
  "${SCRIPT_DIR}/../uninstall/uninstall-test.sh" \
  "${SCRIPT_DIR}/../scripts/uninstall/uninstall-test.sh" \
  "${SCRIPT_DIR}/../uninstall-test.sh" \
  "${SCRIPT_DIR}/uninstall-test.sh"; do
  [ -f "${p}" ] && UNINSTALL_SH="${p}" && break
done
[ -n "${UNINSTALL_SH}" ] || { echo "ERROR: uninstall-test.sh not found." >&2; exit 1; }

echo "==> Running safe uninstaller on ${USER_NAME}@${HOST}:${PORT}..."
ssh -p "${PORT}" "${USER_NAME}@${HOST}" \
  'mkdir -p /tmp/mywrt-uninstall && cat > /tmp/mywrt-uninstall/uninstall-test.sh && sh /tmp/mywrt-uninstall/uninstall-test.sh && rm -rf /tmp/mywrt-uninstall /tmp/mywrt-test' \
  < "${UNINSTALL_SH}"
