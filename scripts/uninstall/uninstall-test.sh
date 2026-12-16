#!/bin/sh
# MyWrt Safe Uninstaller for OpenWrt 25.12+ (APK)
# Removes ONLY luci-theme-mywrt and mywrt-core without affecting native LuCI or user configs.

set -eu

if ! command -v apk >/dev/null 2>&1; then
	printf 'ERROR: apk not found.\n' >&2
	exit 1
fi

printf '==> Removing luci-theme-mywrt and mywrt-core...\n'
apk del luci-theme-mywrt mywrt-core || true

if [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || true
fi

if [ -d /www/mywrt ]; then
	printf 'Note: /www/mywrt directory still exists; checking if empty...\n'
	rmdir /www/mywrt 2>/dev/null || true
fi

printf 'MyWrt has been uninstalled.\n'
printf 'Native LuCI (/cgi-bin/luci) and all network/system configurations remain intact.\n'
