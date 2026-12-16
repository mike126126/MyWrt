#!/usr/bin/env bash
# Packages all test release artifacts (signed APKs, public key, SHA256SUMS,
# router scripts, macOS helper scripts, and acceptance guide) into a single
# user-ready ZIP archive so users need zero build tools.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PKG_DIR="${REPO_ROOT}/dist/packages"
ZIP_NAME="${1:-mywrt-v0.1.0-alpha.1-test-bundle.zip}"

[ -f "${PKG_DIR}/SHA256SUMS" ] || { echo "ERROR: Run build-packages.sh first." >&2; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "${STAGE}"' EXIT

BUNDLE_ROOT="${STAGE}/mywrt-v0.1.0-alpha.1-test"
mkdir -p "${BUNDLE_ROOT}/scripts/diagnostics" "${BUNDLE_ROOT}/scripts/install" "${BUNDLE_ROOT}/scripts/uninstall" "${BUNDLE_ROOT}/macos"

cp "${PKG_DIR}"/*.apk "${PKG_DIR}/mywrt-test-signing.pub.pem" "${PKG_DIR}/SHA256SUMS" "${BUNDLE_ROOT}/"
cp "${REPO_ROOT}/scripts/diagnostics/collect-router-info.sh" "${BUNDLE_ROOT}/scripts/diagnostics/"
cp "${REPO_ROOT}/scripts/install/install-test.sh" "${BUNDLE_ROOT}/scripts/install/"
cp "${REPO_ROOT}/scripts/uninstall/uninstall-test.sh" "${BUNDLE_ROOT}/scripts/uninstall/"
cp "${REPO_ROOT}/scripts/macos/diagnose-router.sh" "${BUNDLE_ROOT}/macos/"
cp "${REPO_ROOT}/scripts/macos/install-mywrt.sh" "${BUNDLE_ROOT}/macos/"
cp "${REPO_ROOT}/scripts/macos/uninstall-mywrt.sh" "${BUNDLE_ROOT}/macos/"
cp "${REPO_ROOT}/docs/INSTALL.md" "${BUNDLE_ROOT}/INSTALL-ACCEPTANCE.md"

chmod +x "${BUNDLE_ROOT}"/scripts/*/*.sh "${BUNDLE_ROOT}"/macos/*.sh

rm -f "${PKG_DIR}/${ZIP_NAME}"
(cd "${STAGE}" && zip -rq "${PKG_DIR}/${ZIP_NAME}" "mywrt-v0.1.0-alpha.1-test")
(cd "${PKG_DIR}" && sha256sum "${ZIP_NAME}" > "${ZIP_NAME}.sha256")
ls -lh "${PKG_DIR}/${ZIP_NAME}"
cat "${PKG_DIR}/${ZIP_NAME}.sha256"
