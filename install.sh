#!/bin/sh
# Release build embeds the updater below. Use the SHA256-verified release asset.
set -eu
umask 077
CHANNEL=stable
VERSION=""
SOURCE=auto
DIAGNOSE=0
while [ "$#" -gt 0 ]; do
	case "$1" in
		--channel) [ "$#" -ge 2 ] || exit 2; CHANNEL="$2"; shift 2 ;;
		--version) [ "$#" -ge 2 ] || exit 2; VERSION="$2"; shift 2 ;;
		--source) [ "$#" -ge 2 ] || exit 2; SOURCE="$2"; shift 2 ;;
		--diagnose-only) DIAGNOSE=1; shift ;;
		--help|-h) echo 'Usage: sh install.sh [--channel stable|beta|development] [--version vX.Y.Z] [--source auto|official|mirror] [--diagnose-only]'; exit 0 ;;
		*) echo "Unknown option: $1" >&2; exit 2 ;;
	esac
done
case "${CHANNEL}" in stable|beta|development) ;; *) exit 2 ;; esac
case "${SOURCE}" in auto|official|mirror) ;; *) exit 2 ;; esac
fail() { printf 'MyWrt ERROR: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'Run on the OpenWrt router as root.'
[ -r /etc/openwrt_release ] || fail 'OpenWrt environment required.'
release="$(sed -n "s/^DISTRIB_RELEASE=//p" /etc/openwrt_release | tr -d "\"'")"
distro="$(sed -n "s/^DISTRIB_ID=//p" /etc/openwrt_release | tr -d "\"'")"
case "${release}" in 25.12.*) ;; *) fail 'Only OpenWrt 25.12 APK is targeted in this test.' ;; esac
[ "${distro}" = OpenWrt ] || fail 'Unverified firmware; do not force installation.'
for cmd in apk jsonfilter sha256sum ubus uci; do command -v "${cmd}" >/dev/null 2>&1 || fail "Missing dependency: ${cmd}"; done
apk --version | grep -Eq 'apk-tools 3\.' || fail 'APK v3 required.'
for dep in rpcd rpcd-mod-ucode ucode ucode-mod-fs luci-base luci-theme-bootstrap uhttpd uhttpd-mod-ubus; do
	apk info -e "${dep}" >/dev/null 2>&1 || fail "Missing required package: ${dep}. No unrelated packages changed."
done
printf 'MyWrt | %s | %s | %s\n' "${distro}" "${release}" "$(uname -m)"
[ "${DIAGNOSE}" = 0 ] || exit 0
if [ -x /usr/libexec/mywrt/mywrt-updater ] && [ -f /etc/mywrt/state/current.json ]; then
	# The old r5 updater cannot audit the new root paths. Root releases retain
	# the standard SSH/online upgrade mechanism.
	if [ -x /usr/libexec/mywrt/root-response ]; then
		exec /usr/libexec/mywrt/mywrt-updater run-sync "${CHANNEL}" "${VERSION}" "${SOURCE}" 0
	fi
	fail 'Existing legacy MyWrt detected. Switch to the previous theme, then run mywrt uninstall before installing this root-entry build.'
fi
if apk info -e mywrt-core >/dev/null 2>&1 || apk info -e luci-theme-mywrt >/dev/null 2>&1; then
	fail 'Untracked MyWrt installation; preserve it and use manual recovery.'
fi
[ -n "${VERSION}" ] || fail 'First installation requires --version from the verified release instructions.'
# Fail before any APK transaction if this router has a nonstandard web root.
[ "$(uci -q get uhttpd.main.home || true)" = /www ] || fail 'Unsupported web document root.'
cgi_prefix="$(uci -q get uhttpd.main.cgi_prefix || true)"
[ -z "$cgi_prefix" ] || [ "$cgi_prefix" = /cgi-bin ] || fail 'Unsupported CGI prefix.'
if [ ! -f /www/index.html ] || ! grep -Eq 'URL=/?cgi-bin/luci/?[" ]' /www/index.html; then
	fail 'Nonstandard OpenWrt homepage. No router configuration changed.'
fi
index_page="$(uci -q get uhttpd.main.index_page || true)"
case "$index_page" in ""|index.html) ;; *) fail 'Custom web index detected. No router configuration changed.' ;; esac
[ -z "$(uci changes uhttpd)" ] && [ -z "$(uci changes luci)" ] || fail 'Save or revert pending LuCI/uHTTPd changes before installation.'
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
write_updater() {
	# @MYWRT_EMBEDDED_UPDATER@
	return 1
}
write_bootstrap_release() {
	# @MYWRT_EMBEDDED_RELEASE@
	return 1
}
write_bootstrap_release > "${work}/release.json" || fail 'Missing pinned package metadata; use a published installer.'
write_updater > "${work}/mywrt-updater" || fail 'Use the published, verified self-contained install.sh asset.'
chmod 700 "${work}/mywrt-updater"
"${work}/mywrt-updater" preferences --channel "${CHANNEL}" --source "${SOURCE}" >/dev/null
if ! MYWRT_BOOTSTRAP_RELEASE="${work}/release.json" "${work}/mywrt-updater" run-sync "${CHANNEL}" "${VERSION}" "${SOURCE}" 0; then
	"${work}/mywrt-updater" progress || true
	"${work}/mywrt-updater" logs || true
	fail 'Installation failed. Check recovery state; no network settings changed.'
fi
"${work}/mywrt-updater" progress
LAN_IP="$(uci -q get network.lan.ipaddr | cut -d/ -f1 | awk '{print $1}')"
printf 'MyWrt installed. Open http://%s/ and select MyWrt in System > System > Language and Style.\nThe current theme is preserved until you switch. Use trusted HTTPS for PWA.\n' "${LAN_IP:-router-ip}"
