#!/bin/sh
# MyWrt Hardened Safe Test Installer for OpenWrt 25.12+ (APK v3)
#
# Security & safety guarantees:
# - Aborts immediately if SHA256SUMS or public signing key is missing or invalid.
# - Verifies cryptographic APK v3 signatures using a temporary --keys-dir without
#   ever using --allow-untrusted or globally disabling APK signature checks.
# - Audits APK metadata, strict file-path whitelist, scripts, triggers, and existing
#   file ownership before installation.
# - Checks firmware, arch, apk version, free space, and pre-installed dependencies
#   and runs `apk add --simulate --no-network` to prevent unintended upgrades.
# - Verifies installed packages AND live `ubus call mywrt version` / `capabilities`.
# - Rolls back automatically on any post-install verification failure.
# - Never modifies network, password, firewall, SSH, default LuCI theme, or reboots.

set -eu

PKG_DIR="${1:-.}"
TMP_DIR=""
INSTALLED_BY_THIS_RUN=0

cleanup() {
	if [ -n "${TMP_DIR}" ] && [ -d "${TMP_DIR}" ]; then
		rm -rf "${TMP_DIR}"
	fi
}

rollback() {
	if [ "${INSTALLED_BY_THIS_RUN}" = "1" ]; then
		printf '==> Rolling back partial installation...\n' >&2
		apk del luci-theme-mywrt mywrt-core >/dev/null 2>&1 || true
		if [ -x /etc/init.d/rpcd ]; then
			/etc/init.d/rpcd reload >/dev/null 2>&1 || true
		fi
		printf 'Rollback completed. Native LuCI and system configs remain intact.\n' >&2
	fi
}

fail() {
	printf 'ERROR: %s\n' "$1" >&2
	rollback
	cleanup
	exit 1
}

trap cleanup EXIT

command -v apk >/dev/null 2>&1 || fail "apk package manager not found. OpenWrt 25.12+ (APK) is required."
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required."
command -v awk >/dev/null 2>&1 || fail "awk is required."
command -v ubus >/dev/null 2>&1 || fail "ubus is required."

SUMS_FILE="${PKG_DIR}/SHA256SUMS"
PUB_KEY="${PKG_DIR}/mywrt-test-signing.pub.pem"
[ -f "${SUMS_FILE}" ] || fail "SHA256SUMS is missing in ${PKG_DIR}. Refusing to install unverified packages."
[ -f "${PUB_KEY}" ] || fail "Public signing key mywrt-test-signing.pub.pem is missing in ${PKG_DIR}."

CORE_PKG=""
UI_PKG=""
for f in "${PKG_DIR}"/mywrt-core-*.apk; do
	[ -f "${f}" ] && CORE_PKG="${f}" && break
done
for f in "${PKG_DIR}"/luci-theme-mywrt-*.apk; do
	[ -f "${f}" ] && UI_PKG="${f}" && break
done
[ -n "${CORE_PKG}" ] || fail "mywrt-core-*.apk not found in ${PKG_DIR}"
[ -n "${UI_PKG}" ] || fail "luci-theme-mywrt-*.apk not found in ${PKG_DIR}"

printf '==> 1. Checking target firmware, architecture, and apk version...\n'
if [ -r /etc/os-release ]; then
	grep -E '^(NAME|VERSION_ID|OPENWRT_ARCH)=' /etc/os-release || true
fi
APK_VER="$(apk --version 2>/dev/null || true)"
[ -n "${APK_VER}" ] || fail "Unable to determine apk version."
printf 'apk version: %s\n' "${APK_VER}"
ROUTER_ARCH="$(cat /etc/apk/arch 2>/dev/null || true)"
printf 'router arch: %s\n' "${ROUTER_ARCH:-unknown}"

printf '==> 2. Verifying mandatory SHA256SUMS...\n'
(cd "${PKG_DIR}" && sha256sum -c SHA256SUMS) || fail "SHA256SUMS verification failed."

printf '==> 3. Verifying cryptographic APK v3 signatures (without --allow-untrusted)...\n'
TMP_DIR="$(mktemp -d)"
TMP_KEYS="${TMP_DIR}/keys"
mkdir -p "${TMP_KEYS}"
if [ -d /etc/apk/keys ]; then
	for k in /etc/apk/keys/*; do
		[ -f "${k}" ] && cp "${k}" "${TMP_KEYS}/"
	done
fi
cp "${PUB_KEY}" "${TMP_KEYS}/mywrt-test-signing.pub.pem"

apk verify --keys-dir "${TMP_KEYS}" "${CORE_PKG}" || fail "Cryptographic signature verification failed for ${CORE_PKG}."
apk verify --keys-dir "${TMP_KEYS}" "${UI_PKG}" || fail "Cryptographic signature verification failed for ${UI_PKG}."
printf 'APK v3 cryptographic signatures verified OK.\n'

printf '==> 4. Checking free storage space...\n'
TARGET_FS="/"
[ -d /overlay ] && TARGET_FS="/overlay"
AVAIL_KB="$(df -k "${TARGET_FS}" | awk 'NR==2 {print $4}')"
[ -n "${AVAIL_KB}" ] || fail "Could not determine free space on ${TARGET_FS}."
[ "${AVAIL_KB}" -ge 5120 ] || fail "Insufficient free space on ${TARGET_FS}: ${AVAIL_KB} KB available (need >= 5120 KB)."
printf 'Free space on %s: %s KB (OK)\n' "${TARGET_FS}" "${AVAIL_KB}"

printf '==> 5. Auditing APK metadata, strict file-path whitelist, scripts, triggers, and overwrite safety...\n'
audit_apk() {
	pkg_path="$1"
	pkg_role="$2"
	dump_file="${TMP_DIR}/${pkg_role}.dump"

	apk adbdump "${pkg_path}" > "${dump_file}" || fail "apk adbdump failed for ${pkg_path}."
	[ -s "${dump_file}" ] || fail "apk adbdump returned empty metadata for ${pkg_path}."

	pkg_arch="$(awk '/^  arch: / {print $2; exit}' "${dump_file}")"
	[ -n "${pkg_arch}" ] || fail "Missing arch metadata in ${pkg_path}."
	if [ "${pkg_arch}" != "noarch" ] && [ -n "${ROUTER_ARCH}" ] && [ "${pkg_arch}" != "${ROUTER_ARCH}" ]; then
		fail "Package arch (${pkg_arch}) does not match router arch (${ROUTER_ARCH})."
	fi

	# Reject any unexpected APK triggers
	if grep -q '^  triggers:' "${dump_file}"; then
		fail "Unexpected APK triggers detected in ${pkg_path}."
	fi

	# Inspect embedded scripts for forbidden system operations
	if awk '/^scripts:/{s=1} s && /(reboot|passwd|uci[[:space:]]+(set|add|delete|commit)|rm[[:space:]]+-rf|dropbear|firewall|\/etc\/config\/)/{found=1} END{exit !found}' "${dump_file}"; then
		fail "Embedded package scripts in ${pkg_path} contain forbidden system operations."
	fi

	# Extract every file path from paths: section and enforce strict whitelist
	files_list="${TMP_DIR}/${pkg_role}.files"
	awk '
		/^paths:/ { in_paths=1; next }
		in_paths && /^[a-z]+:/ { in_paths=0 }
		in_paths && /^  - name: / { dir=substr($0, 11); next }
		in_paths && /^      - name: / { f=substr($0, 15); print dir "/" f }
	' "${dump_file}" > "${files_list}"

	[ -s "${files_list}" ] || fail "No files listed inside ${pkg_path}."

	while IFS= read -r relpath; do
		case "${relpath}" in
			*..*|/*) fail "Unsafe path in ${pkg_path}: ${relpath}" ;;
		esac
		if [ "${pkg_role}" = "core" ]; then
			case "${relpath}" in
				lib/apk/packages/mywrt-core.list|usr/share/rpcd/acl.d/mywrt-core.json|usr/share/rpcd/ucode/mywrt) ;;
				*) fail "Path not in mywrt-core strict whitelist: ${relpath}" ;;
			esac
		else
			case "${relpath}" in
				lib/apk/packages/luci-theme-mywrt.list|www/mywrt/*) ;;
				*) fail "Path not in luci-theme-mywrt strict whitelist: ${relpath}" ;;
			esac
		fi

		# Check if an existing file is owned by a different installed package
		abs="/${relpath}"
		if [ -e "${abs}" ]; then
			owner="$(apk info --who-owns "${abs}" 2>/dev/null | head -n 1 || true)"
			case "${owner}" in
				""|*mywrt-core*|*luci-theme-mywrt*) ;;
				*) fail "Refusing to overwrite file owned by another package: ${abs} (${owner})" ;;
			esac
		fi
	done < "${files_list}"
}

audit_apk "${CORE_PKG}" "core"
audit_apk "${UI_PKG}" "ui"
printf 'Strict whitelist, scripts, triggers, and overwrite checks passed.\n'

printf '==> 6. Verifying runtime dependencies are pre-installed (preventing unrelated package upgrades)...\n'
for dep in rpcd rpcd-mod-ucode ucode ucode-mod-fs luci-base uhttpd uhttpd-mod-ubus; do
	if ! apk info -e "${dep}" >/dev/null 2>&1; then
		fail "Required OpenWrt dependency '${dep}' is not installed. Aborting to avoid unintended network package changes."
	fi
done

SIM_OUT="${TMP_DIR}/simulate.txt"
apk add --simulate --no-network --keys-dir "${TMP_KEYS}" "${CORE_PKG}" "${UI_PKG}" > "${SIM_OUT}" 2>&1 \
	|| fail "Dry-run simulation failed: $(cat "${SIM_OUT}")"
if grep -qE 'Upgrading|Purging|Downgrading' "${SIM_OUT}"; then
	fail "Dry-run indicated unrelated package upgrades/removals; aborting:\n$(cat "${SIM_OUT}")"
fi
printf 'Dry-run simulation passed (zero unrelated package changes).\n'

printf '==> 7. Installing signed MyWrt packages (offline, signature-verified)...\n'
apk add --no-network --keys-dir "${TMP_KEYS}" "${CORE_PKG}" "${UI_PKG}" \
	|| fail "apk add failed."
INSTALLED_BY_THIS_RUN=1

printf '==> 8. Verifying package registration, files, and live MyWrt ubus RPC...\n'
apk info -e mywrt-core >/dev/null 2>&1 || fail "mywrt-core not registered in apk database."
apk info -e luci-theme-mywrt >/dev/null 2>&1 || fail "luci-theme-mywrt not registered in apk database."
[ -f /www/mywrt/index.html ] || fail "/www/mywrt/index.html missing after install."
[ -f /www/mywrt/manifest.json ] || fail "/www/mywrt/manifest.json missing after install."
[ -f /www/mywrt/sw.js ] || fail "/www/mywrt/sw.js missing after install."
[ -f /usr/share/rpcd/ucode/mywrt ] || fail "/usr/share/rpcd/ucode/mywrt missing after install."
[ -f /usr/share/rpcd/acl.d/mywrt-core.json ] || fail "/usr/share/rpcd/acl.d/mywrt-core.json missing after install."

if [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || /etc/init.d/rpcd restart >/dev/null 2>&1 || true
fi

# Wait briefly for rpcd to register `mywrt` ubus object
RPC_OK=0
for _ in 1 2 3 4 5; do
	if ubus list mywrt >/dev/null 2>&1; then
		RPC_OK=1
		break
	fi
	sleep 1
done
[ "${RPC_OK}" = "1" ] || fail "ubus object 'mywrt' failed to register after rpcd reload. Check: logread -e rpcd"

VER_JSON="$(ubus call mywrt version 2>/dev/null || true)"
printf '%s\n' "${VER_JSON}" | grep -q '"mywrt-core"' \
	|| fail "ubus call mywrt version returned unexpected output: ${VER_JSON}"

CAP_JSON="$(ubus call mywrt capabilities 2>/dev/null || true)"
printf '%s\n' "${CAP_JSON}" | grep -q '"package_manager"' \
	|| fail "ubus call mywrt capabilities returned unexpected output: ${CAP_JSON}"

INSTALLED_BY_THIS_RUN=0
printf '\n============================================================\n'
printf 'MyWrt v0.1.0-alpha.1 installed and verified successfully.\n'
printf '  - RPC check:       ubus call mywrt version -> OK\n'
printf '  - MyWrt URL:       http(s)://<router-ip>/mywrt/\n'
printf '  - Native LuCI URL: http(s)://<router-ip>/cgi-bin/luci (unchanged)\n'
printf '  - Safe uninstall:  sh uninstall-test.sh\n'
printf '============================================================\n'
