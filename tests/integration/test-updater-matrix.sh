#!/usr/bin/env bash
# Real OpenWrt 25.12.6 `apk` + `usign` + `mywrt-updater` Lifecycle Integration Test Matrix.
# Executes actual OpenWrt `apk-tools 3.0.5` package installation, verification, upgrade,
# rollback, crash-recovery detection, lock contention, and security rejection tests
# against an isolated OpenWrt APK root filesystem.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK_DIR="${OPENWRT_SDK_DIR:-/home/antigravity/sdk/openwrt-sdk-25.12.6-rockchip-armv8_gcc-14.3.0_musl.Linux-x86_64}"
APK_BIN="${SDK_DIR}/staging_dir/host/bin/apk"
USIGN_BIN="${SDK_DIR}/staging_dir/host/bin/usign"
KEY_DIR="${MYWRT_KEY_DIR:-${HOME}/mywrt-signing/dev-v1}"

T2_DIR="${1:?path to built test.2 artifacts required}"
T3_DIR="${2:?path to built test.3 artifacts required}"

[ -x "${APK_BIN}" ] || { echo "ERROR: OpenWrt SDK apk binary missing" >&2; exit 1; }
[ -x "${USIGN_BIN}" ] || { echo "ERROR: OpenWrt SDK usign binary missing" >&2; exit 1; }

SANDBOX="$(mktemp -d)"
trap 'rm -rf "${SANDBOX}"' EXIT

ROOTFS="${SANDBOX}/rootfs"
FEED="${SANDBOX}/feed"
CHANNELS="${FEED}/channels"
ETC="${SANDBOX}/etc-mywrt"
RUN="${SANDBOX}/run-mywrt"

mkdir -p "${ROOTFS}/etc/apk" "${ROOTFS}/lib/apk/db" "${ROOTFS}/usr/share/rpcd/ucode" "${ROOTFS}/usr/share/rpcd/acl.d" "${ROOTFS}/www" \
  "${FEED}/v0.1.0-alpha.1-test.2" "${FEED}/v0.1.0-alpha.1-test.3" "${CHANNELS}" "${ETC}/keys" "${RUN}"

# Initialize real OpenWrt APK v3 rootfs database with mock base virtual dependencies (libc/rpcd/uhttpd/etc.)
printf 'noarch\n' > "${ROOTFS}/etc/apk/arch"
mkdir -p "${ROOTFS}/etc/apk/keys" "${ROOTFS}/var/cache/apk"
"${APK_BIN}" --root "${ROOTFS}" --usermode --initdb --no-network add >/dev/null

# Create a tiny local virtual base package satisfying OpenWrt runtime depends inside our isolated rootfs
BASE_STAGE="${SANDBOX}/base-stage"
mkdir -p "${BASE_STAGE}"
"${APK_BIN}" mkpkg \
  --info "name:openwrt-base-stub" \
  --info "version:25.12.6-r1" \
  --info "arch:noarch" \
  --info "provides:libc rpcd rpcd-mod-ucode ucode ucode-mod-fs luci-base uhttpd uhttpd-mod-ubus" \
  --files "${BASE_STAGE}" \
  --output "${SANDBOX}/openwrt-base-stub.apk" >/dev/null
"${APK_BIN}" --root "${ROOTFS}" --usermode --no-network --no-scripts add --allow-untrusted "${SANDBOX}/openwrt-base-stub.apk" >/dev/null

# Stage local file:// mirror of test.2 and test.3 with re-signed manifests pointing to file:// URLs
cp "${T2_DIR}"/*.apk "${FEED}/v0.1.0-alpha.1-test.2/"
cp "${T3_DIR}"/*.apk "${FEED}/v0.1.0-alpha.1-test.3/"

rewrite_and_sign_manifest() {
  src="$1"
  dst="$2"
  base_url="$3"
  sed "s|https://github.com/mike126126/MyWrt/releases/download/[^\"/]*|${base_url}|g" "${src}" > "${dst}"
  "${USIGN_BIN}" -S -m "${dst}" -s "${KEY_DIR}/mywrt-dev-v1.usign.sec" -x "${dst}.sig"
}

rewrite_and_sign_manifest "${T2_DIR}/manifest.json" "${FEED}/v0.1.0-alpha.1-test.2/manifest.json" "file://${FEED}/v0.1.0-alpha.1-test.2"
rewrite_and_sign_manifest "${T3_DIR}/manifest.json" "${FEED}/v0.1.0-alpha.1-test.3/manifest.json" "file://${FEED}/v0.1.0-alpha.1-test.3"

# Point development channel index initially to test.2
"${REPO_ROOT}/scripts/build/generate-channel-index.sh" development "0.1.0-alpha.1-test.2" "file://${FEED}/v0.1.0-alpha.1-test.2/manifest.json" "mywrt-dev-v1" "${CHANNELS}" >/dev/null

# Bootstrap trusted public keys into sandbox /etc/mywrt/keys
cp "${REPO_ROOT}/keys/mywrt-dev-v1.apk.pub.pem" "${REPO_ROOT}/keys/mywrt-dev-v1.usign.pub" "${ETC}/keys/"
cat > "${ETC}/updater.conf" <<EOF
channel=development
source=official
mirror_base=
auto_check=1
check_interval_sec=21600
channel_index_base=file://${CHANNELS}
EOF

export MYWRT_ETC="${ETC}"
export MYWRT_RUN="${RUN}"
export MYWRT_APK_BIN="${APK_BIN}"
export MYWRT_USIGN_BIN="${USIGN_BIN}"
export MYWRT_APK_ROOT="${ROOTFS}"
export MYWRT_SKIP_RPC_CHECK="1"

UPDATER="${REPO_ROOT}/backend/bin/mywrt-updater"
PASS_COUNT=0
assert_pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '  [PASS #%02d] %s\n' "${PASS_COUNT}" "$1"
}

echo "=== Running Real OpenWrt APK v3 + usign Integration Test Matrix ==="

# 1. Fresh install of test.2
if ! "${UPDATER}" run-sync development "0.1.0-alpha.1-test.2" official 1; then
  "${UPDATER}" progress
  "${UPDATER}" logs
  exit 1
fi
"${APK_BIN}" --root "${ROOTFS}" info -e mywrt-core >/dev/null
"${APK_BIN}" --root "${ROOTFS}" info -e luci-theme-mywrt >/dev/null
grep -q '"0.1.0-alpha.1-test.2"' "${ETC}/state/current.json"
assert_pass "Fresh install v0.1.0-alpha.1-test.2 via real apk verify + apk add"

# 2. Duplicate install / no-op when already up to date
"${UPDATER}" run-sync development "0.1.0-alpha.1-test.2" official 0
"${UPDATER}" progress | grep -q '"completed"'
assert_pass "Idempotent re-run detects already up-to-date"

# 3. Publish test.3 to development channel index and verify check-update discovers it
"${REPO_ROOT}/scripts/build/generate-channel-index.sh" development "0.1.0-alpha.1-test.3" "file://${FEED}/v0.1.0-alpha.1-test.3/manifest.json" "mywrt-dev-v1" "${CHANNELS}" >/dev/null
CHECK_OUT="$("${UPDATER}" check development)"
printf '%s\n' "${CHECK_OUT}" | grep -q '"update_available": true'
printf '%s\n' "${CHECK_OUT}" | grep -q '"latest_version": "0.1.0-alpha.1-test.3"'
assert_pass "Check update discovers v0.1.0-alpha.1-test.3 via signed channel index & manifest"

# 4. Tampered manifest rejected
cp "${FEED}/v0.1.0-alpha.1-test.3/manifest.json" "${SANDBOX}/m3.orig"
sed -i 's/development/development /' "${FEED}/v0.1.0-alpha.1-test.3/manifest.json"
if "${UPDATER}" check development >/dev/null 2>&1; then
  echo "FAIL: tampered manifest should have been rejected" >&2; exit 1
fi
mv "${SANDBOX}/m3.orig" "${FEED}/v0.1.0-alpha.1-test.3/manifest.json"
assert_pass "Tampered manifest rejected by usign verification"

# 5. Expired manifest rejected
cp "${FEED}/v0.1.0-alpha.1-test.3/manifest.json" "${SANDBOX}/m3.orig"
cp "${FEED}/v0.1.0-alpha.1-test.3/manifest.json.sig" "${SANDBOX}/m3.sig.orig"
sed -i 's/"expires_epoch": [0-9]*/"expires_epoch": 1000/' "${FEED}/v0.1.0-alpha.1-test.3/manifest.json"
"${USIGN_BIN}" -S -m "${FEED}/v0.1.0-alpha.1-test.3/manifest.json" -s "${KEY_DIR}/mywrt-dev-v1.usign.sec" -x "${FEED}/v0.1.0-alpha.1-test.3/manifest.json.sig"
if "${UPDATER}" check development >/dev/null 2>&1; then
  echo "FAIL: expired manifest should have been rejected" >&2; exit 1
fi
mv "${SANDBOX}/m3.orig" "${FEED}/v0.1.0-alpha.1-test.3/manifest.json"
mv "${SANDBOX}/m3.sig.orig" "${FEED}/v0.1.0-alpha.1-test.3/manifest.json.sig"
assert_pass "Expired manifest rejected (anti-replay)"

# 6. Insufficient disk space rejected before package mutation
if MYWRT_MIN_FREE_KB=999999999999 "${UPDATER}" run-sync development "0.1.0-alpha.1-test.3" official 0; then
  echo "FAIL: insufficient disk space should have been rejected" >&2; exit 1
fi
grep -q '"0.1.0-alpha.1-test.2"' "${ETC}/state/current.json"
assert_pass "Insufficient disk space rejected cleanly without touching installed test.2"

# 7. Bad SHA256 rejected
cp "${FEED}/v0.1.0-alpha.1-test.3/mywrt-core-0.1.0_alpha1-r3.apk" "${SANDBOX}/core3.orig"
printf 'corrupt' >> "${FEED}/v0.1.0-alpha.1-test.3/mywrt-core-0.1.0_alpha1-r3.apk"
if "${UPDATER}" run-sync development "0.1.0-alpha.1-test.3" official 0; then
  echo "FAIL: corrupted APK SHA256 should have been rejected" >&2; exit 1
fi
mv "${SANDBOX}/core3.orig" "${FEED}/v0.1.0-alpha.1-test.3/mywrt-core-0.1.0_alpha1-r3.apk"
assert_pass "Corrupted APK rejected by SHA256 verification"

# 8. Online upgrade test.2 -> test.3 with unavailable mirror falling back to official URL
sed -i 's|^mirror_base=.*|mirror_base=file:///nonexistent-mirror|' "${ETC}/updater.conf"
"${UPDATER}" run-sync development "0.1.0-alpha.1-test.3" mirror 0
grep -q '"0.1.0-alpha.1-test.3"' "${ETC}/state/current.json"
"${APK_BIN}" --root "${ROOTFS}" info mywrt-core | grep -q '0.1.0_alpha1-r3'
assert_pass "Online upgrade test.2 -> test.3 (with mirror fallback to official) succeeded and verified"

# 9. Unauthorized downgrade test.3 -> test.2 via update rejected
if "${UPDATER}" run-sync development "0.1.0-alpha.1-test.2" official 0; then
  echo "FAIL: unauthorized downgrade should have been rejected" >&2; exit 1
fi
grep -q '"0.1.0-alpha.1-test.3"' "${ETC}/state/current.json"
assert_pass "Unauthorized downgrade rejected by anti-downgrade guard"

# 10. Verified rollback test.3 -> test.2 restoring backed-up APKs
"${UPDATER}" rollback >/dev/null
grep -q '"0.1.0-alpha.1-test.2"' "${ETC}/state/current.json"
"${APK_BIN}" --root "${ROOTFS}" info mywrt-core | grep -q '0.1.0_alpha1-r2'
assert_pass "Rollback restored backed-up v0.1.0-alpha.1-test.2 APKs and verified apk db"

# 11. Re-upgrade test.2 -> test.3
"${UPDATER}" run-sync development "0.1.0-alpha.1-test.3" official 0
grep -q '"0.1.0-alpha.1-test.3"' "${ETC}/state/current.json"
assert_pass "Re-upgrade test.2 -> test.3 succeeded cleanly"

# 12. Mutual exclusion lock prevents concurrent execution
mkdir -p "${RUN}/lock"
printf '%s\nfake-task\n' "$$" > "${RUN}/lock/owner"
if "${UPDATER}" run-sync development "0.1.0-alpha.1-test.3" official 1; then
  echo "FAIL: concurrent lock should have blocked" >&2; exit 1
fi
rm -rf "${RUN}/lock"
assert_pass "Atomic mutex lock blocks concurrent update tasks"

# 13. Crash recovery detection after unexpected reboot (dead PID in installing state)
mkdir -p "${RUN}/tasks/upd-99999999999999-99999"
cat > "${RUN}/tasks/upd-99999999999999-99999/state.json" <<'EOF'
{"task_id":"upd-99999999999999-99999","state":"installing","progress":85,"message":"installing","error":"","target_version":"0.1.0-alpha.1-test.3","pid":999999,"updated_at":"2026-12-16T00:00:00Z"}
EOF
"${UPDATER}" status | grep -q '"recovery-required"'
assert_pass "Interrupted task with dead PID detected as recovery-required"

# 14. Clean uninstall from OpenWrt APK rootfs
"${APK_BIN}" --root "${ROOTFS}" --no-scripts del --no-network luci-theme-mywrt mywrt-core >/dev/null
if "${APK_BIN}" --root "${ROOTFS}" info -e mywrt-core >/dev/null 2>&1; then exit 1; fi
if "${APK_BIN}" --root "${ROOTFS}" info -e luci-theme-mywrt >/dev/null 2>&1; then exit 1; fi
assert_pass "Clean uninstall verified in OpenWrt APK database"

echo "=== ALL ${PASS_COUNT} REAL OPENWRT APK v3 + USIGN INTEGRATION TESTS PASSED ==="
