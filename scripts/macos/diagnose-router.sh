#!/usr/bin/env bash
# MyWrt macOS One-Click Read-Only Router Diagnostics
# Compatible with macOS built-in OpenSSH + OpenWrt Dropbear (uses ssh stdin piping, no SFTP dependency).
# Never logs passwords and never bypasses SSH host key verification.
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
DIAG_SCRIPT=""
for candidate in \
  "${SCRIPT_DIR}/../diagnostics/collect-router-info.sh" \
  "${SCRIPT_DIR}/../scripts/diagnostics/collect-router-info.sh" \
  "${SCRIPT_DIR}/collect-router-info.sh"; do
  if [ -f "${candidate}" ]; then
    DIAG_SCRIPT="${candidate}"
    break
  fi
done
[ -n "${DIAG_SCRIPT}" ] || { echo "ERROR: collect-router-info.sh not found." >&2; exit 1; }

OUT_LOCAL="mywrt-router-diagnostics-$(date +%Y%m%d-%H%M%S).txt"

echo "==> Running read-only sanitized diagnostics on ${USER_NAME}@${HOST}:${PORT}..."
echo "    (SSH host key verification is enabled; enter your SSH password/key passphrase when prompted)"

ssh -p "${PORT}" "${USER_NAME}@${HOST}" \
  'mkdir -p /tmp/mywrt-diag && cat > /tmp/mywrt-diag/collect-router-info.sh && sh /tmp/mywrt-diag/collect-router-info.sh /tmp/mywrt-diag/report.txt >/dev/null && cat /tmp/mywrt-diag/report.txt && rm -rf /tmp/mywrt-diag' \
  < "${DIAG_SCRIPT}" > "${OUT_LOCAL}"

chmod 600 "${OUT_LOCAL}"
echo ""
echo "==> Sanitized diagnostics saved locally to: ${OUT_LOCAL}"
echo "    Please review this file before sharing."
