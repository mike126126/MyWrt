#!/bin/sh
# MyWrt Universal One-Command Installer (install.sh)
#
# Usage:
#   Default (stable channel):
#     curl -fsSL https://raw.githubusercontent.com/mike126126/MyWrt/develop/install.sh | sh
#
#   Development pre-release pinned to v0.1.0-alpha.1-test.2:
#     curl -fsSL https://raw.githubusercontent.com/mike126126/MyWrt/develop/install.sh | sh -s -- --channel development --version v0.1.0-alpha.1-test.2
#
#   Read-only diagnostics only:
#     curl -fsSL https://raw.githubusercontent.com/mike126126/MyWrt/develop/install.sh | sh -s -- --diagnose-only
#
# Security & safety guarantees:
# - Never uses `--allow-untrusted` or modifies `/etc/apk/keys` global trust.
# - Bootstraps pinned public signing keys (verified by embedded SHA256 fingerprints) into `/etc/mywrt/keys/`.
# - Verifies `usign` signatures on channel index and release manifest, SHA256 on APKs, and `apk verify`.
# - Coexists safely at `/mywrt/` without modifying native LuCI, default theme, network, firewall, or SSH.

set -eu

CHANNEL="stable"
TARGET_VERSION=""
SOURCE_PREF="auto"
DIAGNOSE_ONLY=0
REPAIR_MODE=0
INDEX_BASE="${MYWRT_INDEX_BASE:-https://raw.githubusercontent.com/mike126126/MyWrt/develop/channels}"
KEYS_BASE="${MYWRT_KEYS_BASE:-https://raw.githubusercontent.com/mike126126/MyWrt/develop/keys}"

# Pinned trust anchors for persistent development key identity `mywrt-dev-v1`
PINNED_DEV_APK_PUB_SHA256="e0e9ef9113d13a306676b90071fa665143474963062969177a7ad7cb92fa5727"
PINNED_DEV_USIGN_PUB_SHA256="b25af3db9411c8b56d23f701318b47ea8c782bfd8069b29969c082c504848e53"

while [ $# -gt 0 ]; do
	case "$1" in
		--channel) CHANNEL="$2"; shift 2 ;;
		--version) TARGET_VERSION="$2"; shift 2 ;;
		--source) SOURCE_PREF="$2"; shift 2 ;;
		--diagnose-only) DIAGNOSE_ONLY=1; shift ;;
		--repair) REPAIR_MODE=1; shift ;;
		--help|-h)
			cat <<'EOF'
MyWrt Universal Installer

Options:
  --channel <stable|beta|development>   Release channel (default: stable)
  --version <semver>                    Install a specific compatible version (e.g. v0.1.0-alpha.1-test.2)
  --source <auto|official|mirror>       Download source preference (default: auto)
  --repair                              Re-verify and repair an existing MyWrt installation
  --diagnose-only                       Run read-only environment & compatibility check only
EOF
			exit 0
			;;
		*) printf 'Unknown option: %s\n' "$1" >&2; exit 1 ;;
	esac
done

fail() {
	printf 'ERROR: %s\n' "$1" >&2
	exit 1
}

fetch() {
	url="$1"
	dest="$2"
	case "${url}" in
		file://*) cp "${url#file://}" "${dest}"; return $? ;;
		https://*) ;;
		*) fail "Refusing non-HTTPS URL: ${url}" ;;
	esac
	if command -v curl >/dev/null 2>&1; then
		curl -fsSL --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 120 --retry 2 -o "${dest}" "${url}"
	elif command -v uclient-fetch >/dev/null 2>&1; then
		uclient-fetch -q -T 30 -O "${dest}" "${url}"
	elif command -v wget >/dev/null 2>&1; then
		wget -q --timeout=30 --tries=2 -O "${dest}" "${url}"
	else
		fail "Neither curl, uclient-fetch, nor wget is available."
	fi
}

printf '============================================================\n'
printf ' MyWrt Universal Installer (channel=%s%s)\n' "${CHANNEL}" "${TARGET_VERSION:+ version=${TARGET_VERSION}}"
printf '============================================================\n'

# 1. Environment, firmware, architecture & package manager detection
MODEL="$(tr -d '\0' < /proc/device-tree/model 2>/dev/null || uname -m)"
DISTRO="$(awk -F= '/^NAME=/{gsub(/"/,"",$2); print $2}' /etc/os-release 2>/dev/null || echo unknown)"
OS_VER="$(awk -F= '/^VERSION_ID=/{gsub(/"/,"",$2); print $2}' /etc/os-release 2>/dev/null || echo unknown)"
ARCH="$(cat /etc/apk/arch 2>/dev/null || awk -F= '/^OPENWRT_ARCH=/{gsub(/"/,"",$2); print $2}' /etc/os-release 2>/dev/null || uname -m)"
PKG_MGR="unknown"
if command -v apk >/dev/null 2>&1; then
	PKG_MGR="apk"
elif command -v opkg >/dev/null 2>&1; then
	PKG_MGR="opkg"
fi

printf 'Device:          %s\n' "${MODEL}"
printf 'Firmware:        %s %s\n' "${DISTRO}" "${OS_VER}"
printf 'Architecture:    %s\n' "${ARCH}"
printf 'Package Manager: %s\n' "${PKG_MGR}"
printf 'System Time UTC: %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

# Check system clock sanity (TLS & manifest expiry require year >= 2024)
CUR_YEAR="$(date -u '+%Y' 2>/dev/null || echo 1970)"
[ "${CUR_YEAR}" -ge 2024 ] || fail "System clock appears unsynchronized (${CUR_YEAR}). Please sync NTP first."

if [ "${PKG_MGR}" != "apk" ]; then
	fail "Package manager '${PKG_MGR}' is not yet verified for automated installation. OpenWrt 25.12+ (APK v3) is currently supported; IPK support is planned."
fi

command -v usign >/dev/null 2>&1 || fail "usign is required for cryptographic manifest verification."
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required."
command -v ubus >/dev/null 2>&1 || fail "ubus is required."

# Check free storage
TARGET_FS="/"
[ -d /overlay ] && TARGET_FS="/overlay"
AVAIL_KB="$(df -k "${TARGET_FS}" | awk 'NR==2 {print $4}')"
printf 'Free Storage:    %s KB on %s\n' "${AVAIL_KB:-unknown}" "${TARGET_FS}"
if [ -z "${AVAIL_KB}" ] || [ "${AVAIL_KB}" -lt 5120 ]; then
	fail "Insufficient storage on ${TARGET_FS} (need >= 5120 KB)."
fi

# Check runtime dependencies without modifying unrelated packages
MISSING_DEPS=""
for dep in rpcd rpcd-mod-ucode ucode ucode-mod-fs luci-base uhttpd uhttpd-mod-ubus; do
	if ! apk info -e "${dep}" >/dev/null 2>&1; then
		MISSING_DEPS="${MISSING_DEPS} ${dep}"
	fi
done
if [ -n "${MISSING_DEPS}" ]; then
	fail "Missing required OpenWrt base dependencies:${MISSING_DEPS}. Please install them via apk before installing MyWrt."
fi

ALREADY_INSTALLED=0
if apk info -e mywrt-core >/dev/null 2>&1 || apk info -e luci-theme-mywrt >/dev/null 2>&1; then
	ALREADY_INSTALLED=1
	printf 'Existing MyWrt:  detected\n'
else
	printf 'Existing MyWrt:  not installed\n'
fi

if [ "${DIAGNOSE_ONLY}" = "1" ]; then
	printf '\nRead-only preflight diagnostics PASSED. Ready to install.\n'
	exit 0
fi

# 2. Bootstrap pinned trusted public keys into /etc/mywrt/keys/
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

mkdir -p /etc/mywrt/keys /etc/mywrt/state /etc/mywrt/backup/previous /etc/mywrt/backup/current

if [ "${CHANNEL}" = "stable" ]; then
	fail "Stable channel has not published a production-signed release yet. For Radxa E20C testing, explicitly use: --channel development --version v0.1.0-alpha.1-test.2"
fi

printf '==> Bootstrapping pinned trusted public keys (mywrt-dev-v1)...\n'
fetch "${KEYS_BASE}/mywrt-dev-v1.apk.pub.pem" "${TMP}/mywrt-dev-v1.apk.pub.pem"
fetch "${KEYS_BASE}/mywrt-dev-v1.usign.pub" "${TMP}/mywrt-dev-v1.usign.pub"

GOT_APK_SHA="$(sha256sum "${TMP}/mywrt-dev-v1.apk.pub.pem" | awk '{print $1}')"
GOT_USIGN_SHA="$(sha256sum "${TMP}/mywrt-dev-v1.usign.pub" | awk '{print $1}')"
[ "${GOT_APK_SHA}" = "${PINNED_DEV_APK_PUB_SHA256}" ] || fail "APK public key fingerprint mismatch! Aborting."
[ "${GOT_USIGN_SHA}" = "${PINNED_DEV_USIGN_PUB_SHA256}" ] || fail "usign public key fingerprint mismatch! Aborting."

cp "${TMP}/mywrt-dev-v1.apk.pub.pem" /etc/mywrt/keys/mywrt-dev-v1.apk.pub.pem
cp "${TMP}/mywrt-dev-v1.usign.pub" /etc/mywrt/keys/mywrt-dev-v1.usign.pub
chmod 644 /etc/mywrt/keys/mywrt-dev-v1.apk.pub.pem /etc/mywrt/keys/mywrt-dev-v1.usign.pub

# Write initial updater config if absent
if [ ! -f /etc/mywrt/updater.conf ]; then
	cat > /etc/mywrt/updater.conf <<EOF
channel=${CHANNEL}
source=${SOURCE_PREF}
mirror_base=
auto_check=1
check_interval_sec=21600
channel_index_base=${INDEX_BASE}
EOF
fi

# 3. If already installed with mywrt-updater present, delegate directly to shared engine!
if [ "${ALREADY_INSTALLED}" = "1" ] && [ -x /usr/libexec/mywrt/mywrt-updater ]; then
	printf '==> Existing MyWrt detected; delegating to shared transactional updater...\n'
	exec /usr/libexec/mywrt/mywrt-updater run-sync "${CHANNEL}" "${TARGET_VERSION}" "${SOURCE_PREF}" "${REPAIR_MODE}"
fi

# 4. Bootstrap shared mywrt-updater script from repository or execute first-time transaction
printf '==> Downloading transactional updater engine...\n'
UPDATER_RAW="${MYWRT_UPDATER_URL:-https://raw.githubusercontent.com/mike126126/MyWrt/develop/backend/bin/mywrt-updater}"
fetch "${UPDATER_RAW}" "${TMP}/mywrt-updater"
chmod +x "${TMP}/mywrt-updater"

printf '==> Running verified installation transaction...\n'
"${TMP}/mywrt-updater" run-sync "${CHANNEL}" "${TARGET_VERSION}" "${SOURCE_PREF}" 1

LAN_IP="$(uci -q get network.lan.ipaddr 2>/dev/null || echo '<router-ip>')"
printf '\n============================================================\n'
printf ' MyWrt installed and verified successfully!\n'
printf '   MyWrt Web (LAN):   http://%s/mywrt/\n' "${LAN_IP}"
printf '   MyWrt PWA (HTTPS): https://<your-trusted-domain>/mywrt/\n'
printf '   Native LuCI:       http://%s/cgi-bin/luci (unchanged)\n' "${LAN_IP}"
printf '   CLI management:    mywrt status | mywrt check-update | mywrt update | mywrt rollback | mywrt uninstall\n'
printf '============================================================\n'
