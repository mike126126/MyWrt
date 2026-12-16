# Changelog

All notable changes to MyWrt are documented in this file.

## [0.1.0-alpha.1] - 2026-12-16

### Added
- **Formal Frontend Engineering (`frontend/`)**: Vue 3 + TypeScript + Vite + Vue Router + Pinia architecture with strict ESLint (`vue/no-v-html`), TypeScript checks, Vitest unit/security tests, and Playwright E2E/visual comparison suite.
- **High-Fidelity Prototype Migration**: Migrated all 5 primary tabs (概览/设备/网络/应用/系统), all secondary/tertiary feature entries, SVG icons, brand logo, responsive layouts, and mobile follow-finger swipe with wrap-around without modifying `prototype/v0.1/`.
- **OpenWrt Native Auth & Read-Only API**: Unified `ApiClient` over uHTTPd `/ubus` JSON-RPC with in-memory session handling, read-only retry policy, CPU jiffies delta, WAN byte-counter throughput delta, deduplicated client discovery (active online vs lease-only), firmware capability detection, and third-party plugin discovery (Nikki, OpenAppFilter, Tailscale, FWX).
- **PWA Core Infrastructure**: Web App Manifest, PNG icons rendered from the confirmed SVG logo, scope-limited Service Worker (`/mywrt/`) with allow-list static precaching, offline App Shell support, and user-controlled safe update activation.
- **OpenWrt Backend & APK Packages**: `mywrt-core` (read-only ucode rpcd plugin + least-privilege ACL) and `luci-theme-mywrt` (`/www/mywrt/` static assets) with standard OpenWrt 25.12.6 SDK APK build script.
- **Diagnostics, Safe Install/Uninstall Scripts, CI & Documentation**: Added sanitized read-only `collect-router-info.sh`, safe `install-test.sh` / `uninstall-test.sh`, GitHub Actions CI, `AGENTS.md`, and complete `docs/` documentation set.
