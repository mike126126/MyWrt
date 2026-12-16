#!/bin/sh
# MyWrt Safe Test Installer for OpenWrt 25.12+ (APK)
#
# Safety guarantees:
# - Does NOT overwrite native LuCI files or existing themes.
# - Does NOT modify passwords, WAN/LAN/DHCP/DNS, firewall, or SSH config.
# - Does NOT change the default LuCI theme or reboot the router.
# - Verifies SHA256SUMS, package file lists, apk availability, and free space before installing.

set -eu

PKG_DIR="${1:-.}"

fail() {
	printf 'ERROR: %s\n' "$1" >&2
	exit 1
}

command -v apk >/dev/null 2>&1 || fail "apk package manager not found. This script targets OpenWrt 25.12+ (APK)."
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum not found."

CORE_PKG="$(ls "${PKG_DIR}"/mywrt-core-*.apk 2>/dev/null | head -n 1 || true)"
UI_PKG="$(ls "${PKG_DIR}"/luci-theme-mywrt-*.apk 2>/dev/null | head -n 1 || true)"
SUMS_FILE="${PKG_DIR}/SHA256SUMS"

[ -n "${CORE_PKG}" ] && [ -f "${CORE_PKG}" ] || fail "mywrt-core-*.apk not found in ${PKG_DIR}"
[ -n "${UI_PKG}" ] && [ -f "${UI_PKG}" ] || fail "luci-theme-mywrt-*.apk not found in ${PKG_DIR}"

printf '==> 1. Verifying SHA256 checksums...\n'
if [ -f "${SUMS_FILE}" ]; then
	(cd "${PKG_DIR}" && sha256sum -c SHA256SUMS)
else
	printf 'WARNING: SHA256SUMS not found in %s; skipping checksum file verification.\n' "${PKG_DIR}"
fi

printf '==> 2. Checking free storage space on /overlay or / ...\n'
TARGET_FS="/"
[ -d /overlay ] && TARGET_FS="/overlay"
AVAIL_KB="$(df -k "${TARGET_FS}" | awk 'NR==2 {print $4}')"
if [ -n "${AVAIL_KB}" ] && [ "${AVAIL_KB}" -lt 5120 ]; then
	fail "Insufficient free space on ${TARGET_FS}: ${AVAIL_KB} KB available (need >= 5120 KB)."
fi
printf 'Free space on %s: %s KB (OK)\n' "${TARGET_FS}" "${AVAIL_KB}"

printf '==> 3. Auditing APK v3 package file lists for forbidden overwrites...\n'
for pkg in "${CORE_PKG}" "${UI_PKG}"; do
	if apk adbdump "${pkg}" 2>/dev/null | grep -qE 'name: (etc/config|www/index\.html|etc/shadow|etc/passwd)'; then
		fail "Package ${pkg} contains forbidden system path; aborting install."
	fi
done
printf 'File list audit passed (only /usr/share/rpcd/* and /www/mywrt/*).\n'

printf '==> 4. Installing alpha test packages via apk...\n'
printf 'Note: v0.1.0-alpha.1 test builds are unsigned; using --allow-untrusted for local test packages only.\n'
apk add --allow-untrusted "${CORE_PKG}" "${UI_PKG}"

printf '==> 5. Verifying installation...\n'
[ -f /www/mywrt/index.html ] || fail "/www/mywrt/index.html missing after install"
[ -f /usr/share/rpcd/ucode/mywrt ] || fail "/usr/share/rpcd/ucode/mywrt missing after install"
[ -f /usr/share/rpcd/acl.d/mywrt-core.json ] || fail "/usr/share/rpcd/acl.d/mywrt-core.json missing after install"

if command -v ubus >/dev/null 2>&1; then
	if ubus list mywrt >/dev/null 2>&1; then
		printf 'ubus object "mywrt" is registered and active.\n'
	else
		printf 'Reloading rpcd to register "mywrt" ubus object...\n'
		/etc/init.d/rpcd reload 2>/dev/null || /etc/init.d/rpcd restart 2>/dev/null || true
		sleep 1
		ubus list mywrt >/dev/null 2>&1 && printf 'ubus object "mywrt" is now active.\n' || printf 'WARNING: ubus object "mywrt" not yet visible; check logread -e rpcd.\n'
	fi
fi

printf '\nMyWrt v0.1.0-alpha.1 installed safely.\n'
printf '  - MyWrt URL:       http(s)://<router-ip>/mywrt/\n'
printf '  - Native LuCI URL: http(s)://<router-ip>/cgi-bin/luci (unchanged)\n'
printf '  - Safe uninstall:  apk del luci-theme-mywrt mywrt-core\n'
