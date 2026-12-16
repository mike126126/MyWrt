#!/usr/bin/env bash
# Generates and usign-signs a channel discovery index (channels/<channel>.json{,.sig}).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
USIGN_BIN="${MYWRT_USIGN_BIN:-${SDK_DIR}/staging_dir/host/bin/usign}"

CHANNEL="${1:?channel required (stable|beta|development)}"
LATEST_VERSION="${2:-}"
MANIFEST_URL="${3:-}"
KEY_ID="${4:-mywrt-dev-v1}"
OUT_DIR="${5:-${REPO_ROOT}/channels}"

KEY_DIR="${MYWRT_KEY_DIR:-${HOME}/mywrt-signing/dev-v1}"
USIGN_SEC_KEY="${MYWRT_USIGN_SEC_KEY:-${KEY_DIR}/${KEY_ID}.usign.sec}"
USIGN_PUB_KEY="${REPO_ROOT}/keys/${KEY_ID}.usign.pub"

[ -x "${USIGN_BIN}" ] || { echo "ERROR: usign not found at ${USIGN_BIN}" >&2; exit 1; }
[ -f "${USIGN_SEC_KEY}" ] || { echo "ERROR: usign secret key not found: ${USIGN_SEC_KEY}" >&2; exit 1; }
[ -f "${USIGN_PUB_KEY}" ] || { echo "ERROR: usign public key not found: ${USIGN_PUB_KEY}" >&2; exit 1; }

mkdir -p "${OUT_DIR}"
PUBLISHED_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
EXPIRES_EPOCH="$(( $(date -u '+%s') + 15552000 ))"
EXPIRES_AT="$(date -u -d "@${EXPIRES_EPOCH}" '+%Y-%m-%dT%H:%M:%SZ')"
MANIFEST_SIG_URL=""
[ -n "${MANIFEST_URL}" ] && MANIFEST_SIG_URL="${MANIFEST_URL}.sig"

cat > "${OUT_DIR}/${CHANNEL}.json" <<EOF
{
  "schema_version": 1,
  "channel": "${CHANNEL}",
  "latest_version": "${LATEST_VERSION}",
  "latest_manifest_url": "${MANIFEST_URL}",
  "latest_manifest_sig_url": "${MANIFEST_SIG_URL}",
  "published_at": "${PUBLISHED_AT}",
  "expires_at": "${EXPIRES_AT}",
  "expires_epoch": ${EXPIRES_EPOCH},
  "signing_key_id": "${KEY_ID}"
}
EOF

"${USIGN_BIN}" -S -m "${OUT_DIR}/${CHANNEL}.json" -s "${USIGN_SEC_KEY}" -x "${OUT_DIR}/${CHANNEL}.json.sig"
"${USIGN_BIN}" -V -m "${OUT_DIR}/${CHANNEL}.json" -p "${USIGN_PUB_KEY}" -x "${OUT_DIR}/${CHANNEL}.json.sig"
echo "Signed channel index ready: ${OUT_DIR}/${CHANNEL}.json{,.sig}"
