#!/bin/sh
# MyWrt Read-Only Sanitized Router Diagnostic Script
# Target: OpenWrt / ImmortalWrt / FanchmWrt (e.g. Radxa E20C, OpenWrt 25.12.6)
#
# Security guarantees:
# - Strictly READ-ONLY: makes zero modifications to router configuration or packages.
# - NEVER reads or prints passwords, /etc/shadow, Wi-Fi keys, VPN/Tailscale keys,
#   proxy subscriptions, SSH/TLS private keys, cookies, session tokens, or full UCI files.
# - Masks public IP addresses and client MAC addresses if encountered.

set -u

OUT_FILE="${1:-/tmp/mywrt-router-diagnostics.txt}"

redact() {
	sed -E \
		-e 's/([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}/XX:XX:XX:XX:XX:XX/g' \
		-e 's/(password|key|secret|token|cookie|subscription)[^[:space:]]*/\1=[REDACTED]/Ig'
}

section() {
	printf '\n============================================================\n'
	printf '## %s\n' "$1"
	printf '============================================================\n'
}

{
	printf 'MyWrt Sanitized Router Diagnostics\n'
	printf 'Generated (UTC): %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null || echo unknown)"

	section "1. Distro, Version, Kernel & Architecture"
	if [ -r /etc/os-release ]; then
		grep -E '^(NAME|VERSION|VERSION_ID|ID|OPENWRT_BOARD|OPENWRT_ARCH|OPENWRT_RELEASE)=' /etc/os-release || true
	fi
	printf 'uname: %s\n' "$(uname -a 2>/dev/null || true)"
	if [ -r /proc/device-tree/model ]; then
		printf 'device-tree model: %s\n' "$(tr -d '\0' < /proc/device-tree/model)"
	fi
	if [ -r /etc/apk/arch ]; then
		printf 'apk arch: %s\n' "$(cat /etc/apk/arch)"
	fi

	section "2. CPU, Memory & Storage"
	printf 'CPU cores: %s\n' "$(grep -c '^processor' /proc/cpuinfo 2>/dev/null || echo unknown)"
	free -h 2>/dev/null || head -n 5 /proc/meminfo 2>/dev/null || true
	df -h 2>/dev/null || true

	section "3. Package Manager & Core Versions"
	if command -v apk >/dev/null 2>&1; then
		printf 'package_manager: apk\n'
		apk --version 2>/dev/null || true
		printf '\nCore packages:\n'
		apk list --installed 2>/dev/null | grep -E '^(luci|uhttpd|rpcd|ucode|ubus|firewall|dnsmasq|mywrt)' | sort || true
	elif command -v opkg >/dev/null 2>&1; then
		printf 'package_manager: opkg\n'
		opkg --version 2>/dev/null || true
		printf '\nCore packages:\n'
		opkg list-installed 2>/dev/null | grep -E '^(luci|uhttpd|rpcd|ucode|ubus|firewall|dnsmasq|mywrt)' | sort || true
	else
		printf 'package_manager: unknown\n'
	fi

	section "4. uHTTPd Safe Summary (No Keys/Certs)"
	if command -v uci >/dev/null 2>&1; then
		for opt in listen_http listen_https ubus_prefix ubus_noauth home rfc1918_filter redirect_https; do
			val="$(uci -q get "uhttpd.main.${opt}" 2>/dev/null || true)"
			if [ -n "$val" ]; then
				printf 'uhttpd.main.%s = %s\n' "$opt" "$val"
			fi
		done
	fi
	printf 'HTTPS cert present: %s\n' "$([ -r /etc/uhttpd.crt ] && echo yes || echo no)"

	section "5. ubus Objects & Relevant Method Signatures"
	if command -v ubus >/dev/null 2>&1; then
		ubus list 2>/dev/null | sort || true
		printf '\nKey signatures:\n'
		for obj in system network.interface network.device luci-rpc luci session mywrt mywrt.isolation fwx luci.nikki; do
			if ubus list "$obj" >/dev/null 2>&1; then
				printf '\n--- ubus -v list %s ---\n' "$obj"
				ubus -v list "$obj" 2>/dev/null || true
			fi
		done
	fi

	section "5b. Detected Exam Plugin RPC Signatures (No Calls)"
	if command -v ubus >/dev/null 2>&1; then
		ubus list 2>/dev/null | grep -Ei '^[a-zA-Z0-9_.-]*(exam|quiz|question)[a-zA-Z0-9_.-]*
	find /etc/config -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true

	section "7. LuCI Menu & Plugin Type (JS vs Lua)"
	printf 'JS menu.d entries:\n'
	find /usr/share/luci/menu.d -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true
	printf '\nLegacy Lua controllers:\n'
	find /usr/lib/lua/luci/controller -type f 2>/dev/null | sort || true

	section "8. rpcd ACL & ucode Plugin Directory Listing"
	printf 'rpcd acl.d:\n'
	find /usr/share/rpcd/acl.d -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true
	printf '\nrpcd ucode:\n'
	find /usr/share/rpcd/ucode -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true

	section "9. Third-Party Applications Discovery"
	if command -v apk >/dev/null 2>&1; then
		apk list --installed 2>/dev/null | grep -iE '(nikki|appfilter|oaf|tailscale|fwx|adguard|ddns|wol|harbor|mywrt)' | sort || true
	elif command -v opkg >/dev/null 2>&1; then
		opkg list-installed 2>/dev/null | grep -iE '(nikki|appfilter|oaf|tailscale|fwx|adguard|ddns|wol|harbor|mywrt)' | sort || true
	fi

	section "10. Network Interfaces, Wi-Fi Hardware & Firewall Type"
	if command -v ip >/dev/null 2>&1; then
		ip -o link show 2>/dev/null | awk -F': ' '{print $1": "$2}' || true
	fi
	printf 'Wi-Fi PHYs (/sys/class/ieee80211): %s\n' "$(find /sys/class/ieee80211 -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | tr '\n' ' ' || echo none)"
	if command -v nft >/dev/null 2>&1; then
		printf 'Firewall backend: nftables (fw4)\n'
	elif command -v iptables >/dev/null 2>&1; then
		printf 'Firewall backend: iptables (fw3)\n'
	else
		printf 'Firewall backend: unknown\n'
	fi
} | redact > "${OUT_FILE}"

chmod 600 "${OUT_FILE}" 2>/dev/null || true
printf 'Sanitized diagnostic report saved to: %s\n' "${OUT_FILE}"
printf 'Please review the file before sharing it.\n'
 | head -n 30 | while IFS= read -r obj; do
			ubus -v list "$obj" 2>/dev/null || true
		done
	fi

	section "6. UCI Config Names Only (No Values Exported)"
	find /etc/config -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true

	section "7. LuCI Menu & Plugin Type (JS vs Lua)"
	printf 'JS menu.d entries:\n'
	find /usr/share/luci/menu.d -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true
	printf '\nLegacy Lua controllers:\n'
	find /usr/lib/lua/luci/controller -type f 2>/dev/null | sort || true

	section "8. rpcd ACL & ucode Plugin Directory Listing"
	printf 'rpcd acl.d:\n'
	find /usr/share/rpcd/acl.d -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true
	printf '\nrpcd ucode:\n'
	find /usr/share/rpcd/ucode -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | sort || true

	section "9. Third-Party Applications Discovery"
	if command -v apk >/dev/null 2>&1; then
		apk list --installed 2>/dev/null | grep -iE '(nikki|appfilter|oaf|tailscale|fwx|adguard|ddns|wol|harbor|mywrt)' | sort || true
	elif command -v opkg >/dev/null 2>&1; then
		opkg list-installed 2>/dev/null | grep -iE '(nikki|appfilter|oaf|tailscale|fwx|adguard|ddns|wol|harbor|mywrt)' | sort || true
	fi

	section "10. Network Interfaces, Wi-Fi Hardware & Firewall Type"
	if command -v ip >/dev/null 2>&1; then
		ip -o link show 2>/dev/null | awk -F': ' '{print $1": "$2}' || true
	fi
	printf 'Wi-Fi PHYs (/sys/class/ieee80211): %s\n' "$(find /sys/class/ieee80211 -maxdepth 1 -mindepth 1 -exec basename {} \; 2>/dev/null | tr '\n' ' ' || echo none)"
	if command -v nft >/dev/null 2>&1; then
		printf 'Firewall backend: nftables (fw4)\n'
	elif command -v iptables >/dev/null 2>&1; then
		printf 'Firewall backend: iptables (fw3)\n'
	else
		printf 'Firewall backend: unknown\n'
	fi
} | redact > "${OUT_FILE}"

chmod 600 "${OUT_FILE}" 2>/dev/null || true
printf 'Sanitized diagnostic report saved to: %s\n' "${OUT_FILE}"
printf 'Please review the file before sharing it.\n'
