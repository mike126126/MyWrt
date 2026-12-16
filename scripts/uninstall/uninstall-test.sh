#!/bin/sh
# MyWrt Safe Uninstaller for OpenWrt 25.12+ (APK v3)
#
# Safety guarantees:
# - Idempotent: safely handles already-uninstalled state.
# - Never masks real uninstall failures (no `|| true` on `apk del`).
# - Verifies packages, files, and ubus RPC object are actually removed before reporting success.
# - Never touches native LuCI, SSH, or any network/system configuration.

set -eu

fail() {
	printf 'ERROR: %s\n' "$1" >&2
	exit 1
}

command -v apk >/dev/null 2>&1 || fail "apk package manager not found."

HAS_UI=0
HAS_CORE=0
apk info -e luci-theme-mywrt >/dev/null 2>&1 && HAS_UI=1
apk info -e mywrt-core >/dev/null 2>&1 && HAS_CORE=1

if [ "${HAS_UI}" = "0" ] && [ "${HAS_CORE}" = "0" ]; then
	printf 'MyWrt packages (luci-theme-mywrt, mywrt-core) are not installed. Nothing to remove.\n'
else
	TO_REMOVE=""
	[ "${HAS_UI}" = "1" ] && TO_REMOVE="${TO_REMOVE} luci-theme-mywrt"
	[ "${HAS_CORE}" = "1" ] && TO_REMOVE="${TO_REMOVE} mywrt-core"
	printf '==> Removing installed MyWrt packages:%s\n' "${TO_REMOVE}"
	# shellcheck disable=SC2086
	apk del --no-network ${TO_REMOVE} || fail "apk del failed for:${TO_REMOVE}"
fi

if [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || /etc/init.d/rpcd restart >/dev/null 2>&1 || true
fi

# Remove empty /www/mywrt directory if left behind by apk
if [ -d /www/mywrt ]; then
	rmdir /www/mywrt 2>/dev/null || true
fi

printf '==> Verifying complete removal...\n'
if apk info -e luci-theme-mywrt >/dev/null 2>&1; then
	fail "luci-theme-mywrt is still registered in apk database."
fi
if apk info -e mywrt-core >/dev/null 2>&1; then
	fail "mywrt-core is still registered in apk database."
fi

for leftover in /www/mywrt/index.html /usr/share/rpcd/ucode/mywrt /usr/share/rpcd/acl.d/mywrt-core.json; do
	if [ -e "${leftover}" ]; then
		fail "Leftover MyWrt file still exists: ${leftover}"
	fi
done

if command -v ubus >/dev/null 2>&1; then
	for _ in 1 2 3; do
		if ! ubus list mywrt >/dev/null 2>&1; then
			break
		fi
		sleep 1
	done
	if ubus list mywrt >/dev/null 2>&1; then
		fail "ubus object 'mywrt' is still registered after rpcd reload."
	fi
fi

printf 'MyWrt uninstalled and verified successfully.\n'
printf 'Native LuCI (/cgi-bin/luci), SSH, and all network/system configurations remain intact.\n'
