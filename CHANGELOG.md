# Changelog

All notable changes to MyWrt are documented in this file.

## [0.1.0-alpha.1-test.8] - release requested, hardware acceptance pending

- Migrate recognized MyWrt static DHCP and dependent managed DNAT addresses together with LAN via exact multi-config native rollback-protected scalar transaction; review mapping and reject unknown dependencies.

- Add throttled online/foreground PWA background update discovery, bounded version fetch, avoid initial-control reload, and verify replacement activation and old-cache removal.

- Add hardware-reported automatic-channel bandwidth choices and explicit 5 GHz automatic DFS policy, with 6 GHz SAE/PMF guard; test failed and staged PWA cache updates.

- Add restricted LAN/guest zone default forwarding policy editing, three viewport offline/reauth E2E coverage, and enforce kernel and legacy updater gates on candidate/release builds.

- Add detected native exam submenu access and guarded 802.11k/v roaming helper configuration for standard LAN APs with full hostapd/wpad.

- Extend hardware-gated 20 MHz channel selection to explicit non-DFS 5 GHz channels; delete previously disabled recognized custom HTTPS feeds only.

- Add guarded simple private LAN subnet migration on independent management interface, dependency preflight, and isolated Linux kernel IPv4/IPv6 isolation test.

- Require actual early isolation chain readback before confirmation; integrate authorized FWX native cached/online feature catalog and update progress, with explicit network consent.

- Add explicitly confirmed firewall4 early prerouting gateway isolation, deterministic validated per-device nftables snippets, native rollback, and chain presence checks. No new package paths, no automatic activation.

- Add AP enable/disable and personal encryption switching, explicit custom root cron CRUD, guarded non-core package lifecycle.

- Integrate native Nikki rule priority, scalar mixin options and inactive subscription removal.

- Add reversible pause/resume of recognized existing cron jobs, retaining their command bytes and checking file revision and native reload.

- Add replace/disable/re-enable for recognized custom HTTPS software sources, preserving unrelated lines and redacting existing credentials.

- Add Nikki subscription metadata, guarded creation and URL replacement, explicit native subscription updates and selection of configured subscriptions; existing URLs and header values are not displayed.

- Add standard DHCPv6 address-request and IPv6 DNS settings, plus guarded enable/disable of existing LAN-to-WAN reject/drop rules.

- Add explicit HTTPS custom feed append with revision/readback protection and single-version native catalog installation of non-core packages.

- Add native FWX custom application/feature editing using the upstream whole-list schema, preserving IDs and checking full-list readback; no silent overwrite of unknown fields.

- Add guarded SSH port editing, HTTPS redirect enabling on existing HTTPS listener, and read-only target LAN subnet migration preflight.

- Add guarded Tailscale LAN route advertisement/acceptance with native preference readback, and rescheduling of existing simple cron jobs without revealing or editing command text.

- Add patched-native-CGI gated Harbor file transfers (32 MiB download, 8 MiB upload) with bounded reads and upload digest verification; restore ordinary full configuration archives matching the current native sysupgrade backup list and reject existing links or special files.

- Add native available package catalog browsing (APK JSON/OPKG records), and explicitly confirmed upgrade/removal of fixed optional tools with installed-state verification; no forced or arbitrary system package changes.

- Add multiple weekday-specific LAN-to-WAN restriction rules per device and capability-gated fixed 2.4 GHz 20 MHz channel selection without changing country or radio width.

- Add guarded explicit Nikki global proxy/DNS switch editing, Tailscale current exit-node selection with native readback, NTP client enable/disable, Harbor directory pagination/sorting, and local structural verification of downloaded backup archives.

- Extend the FWX application-filter editor to preserve and edit up to seven validated weekday/time periods with native API readback; unsupported rules remain protected.

- Add searchable paginated installed-package inventory and weekday selection for guarded managed maintenance jobs; preserve existing daily cron entries and unrelated commands.

- Add FWX work mode and existing AP MAC-deny list editing.
- Add native optional accounting/iperf package installation and feed index refresh without exposing credentials.
- Add native FWX application category time, current/history records, online/offline events, custom feature and library summaries.
- Add explicit native firmware validation and flash flow, plus capability-gated factory reset; no force or actual destructive CI actions.
- Add standard Tailscale daemon settings editor and separately confirmed service restart.
- Add managed daily accounting maintenance jobs and per-device WAN destination port restrictions.
- Add standard PPPoE credential configuration and guarded same-subnet LAN management address editing.
- Add WPA2/WPA3 password replacement, mac80211 radio controls and guest AP creation on preconfigured isolated guest networks.
- Add native FWX whitelist mutation and single-schedule application filter rule editor with verified readback.
- Add nonpublishing candidate APK build with official SDK and released test.6/test.7 updater compatibility checks.
- Add explicitly confirmed config-only restore with native CGI upload, independent SHA256 and archive listing checks; full backups remain native, no automatic reboot.
- Add guarded Nikki single-MAC rule append/removal and Tailscale CLI status/peer summaries.
- Add bounded authorized iperf3 throughput tests, native cron schedule summaries, verified accounting service start/stop and guarded native reboot.
- Add guarded standard WAN DHCP/static protocol editing, IPv6 prefix settings, LAN-gateway static routes, firewall projections and disable-only flow offload.
- Add bounded Harbor mounted-storage upload, text replacement, mkdir, rename and nonrecursive deletion using existing native ACL and checked temporary files.
- Add guarded FWX blacklist and filter switches, plus read-only whitelist projections.

- Add native system timezone editing, IPv6 prefix/route/DNS status and read-only web/SSH settings projections; use native rc.list for startup state.
- Add guarded existing AP SSID/hidden and guest client-isolation editing with native UCI rollback; no credential or radio changes.

- Add Tailscale standard settings summary and verified native boot-enable/disable controls restricted to accounting providers.
- Add on-demand native conntrack snapshots filtered by a unique online IPv4 device, distinct from cumulative accounting.
- Add guarded editing of DNS/proxy switches on existing enabled single-MAC Nikki ACL rows, using native rollback and scoped verification.
- Add schema-checked read-only Nikki LAN/DNS/proxy and FWX/OpenAppFilter config summaries; do not equate settings with enforcement or expose subscription/authentication values.
- Add native ACL-constrained Ping, Traceroute, DNS diagnostics and bounded mounted-storage file downloads.
- Add dedicated local dnsmasq IPv4 domain records, NTP server editing and native init enable-state listing.

- Guard local package/PWA updates against unresolved UCI transactions and restore default DHCP WAN DNS via exact option deletion.
- Add guarded DHCP pool range editing and dedicated single-port IPv4 DNAT with existing lease/zone/port checks and explicit exposure confirmation.
- Add optional vnStat hourly/daily history, nlbwmon per-host accounting, restricted native-ACL Harbor file browser and native CGI backup download. Missing accounting providers are explicit; configuration restore remains a native compatibility workflow.
- Share the native UCI transaction across static reservations and dedicated LAN→WAN forwarding restrictions (including UTC schedule), DHCP WAN DNS, DHCP lease duration and hostname views; no broad firewall or network write API.
- Add a pinned native ubus/rpcd fixture integration test for DHCP delta, ACL, timeout rollback, confirmation and rollback cleanup.
- Add a dedicated static DHCP reservation view with exact native UCI delta validation, explicit temporary apply/confirm/rollback, existing ACL enforcement, and no overwrite of third-party reservations. Hardware and native rpcd write-path validation remain pending.

- Recognize split FWX application packages; expose native firewall rule compatibility for device restrictions. Clear stale throughput on counter reset or interface change.

- Bound root navigation timeout; detect actual native plugin menu paths; add authenticated conntrack capacity, live interface traffic and bounded system log views. Preserve native LuCI configuration confirmations; dedicated writes and historical/per-device accounting remain pending.

## [0.1.0-alpha.1-test.7] - released pre-release

- Separate local App Shell access from live router authentication; keep the full responsive UI on offline cold starts, verify reachability and any surviving session on reconnection, and request reauthentication within the app without persisting credentials or router data.
- Pause RPC operations when disconnected and invalidate stale telemetry results; represent missing device and application data explicitly.
- Add release-time compatibility checks using the immutable test.6 updater and actual new APKs; exercise Internet-connected/router-unreachable cold startup recovery in browser tests.
- Provide candidate native LuCI compatibility links for existing network, firewall, diagnostic, package and system features, and for discovered plugins with safe internal paths; keep firmware/ACL and real MyWrt implementation status explicit.

## [0.1.0-alpha.1-test.6] - 2026-12-16 (released pre-release; core hardware acceptance reported)

- Supersede all earlier brand derivatives with the exact final Illustrator SVG supplied by the user. Generate all favicon and PWA PNG sizes from this approved source during development/build; preserve the prototype and validate SVG identity and maskable safe zone.

- Integrate the native uHTTPd root index, package-owned CGI, reversible registration, root PWA manifest and strict Service Worker cache boundaries; eliminate the separate /mywrt/ deployment and Bootstrap template includes. Render native LuCI functions in MyWrt's own compatibility frame. Add native web-server/configuration lifecycle and browser tests. Existing test.5 requires a clean uninstall before installing test.6. The user reported 11/12 physical-router acceptance checks passed on Radxa E20C; third-party plugin compatibility is pending. Online upgrade, rollback and proxy-free connectivity require separate verification.

## [0.1.0-alpha.1-test.5] - 2026-12-16 (development, pending acceptance)

- Embed fixed APK digests in the checksum-verified first-install script; provide automatic mirror fallback for the installer and packages, bounded network timeouts and a repository-owned CDN release catalog for API fallback.
- Register MyWrt as a standard LuCI theme with explicit selection, native settings fallback and package-managed removal; preserve the responsive PWA and prototype.

## [0.1.0-alpha.1-test.4] - 2026-12-16 (development, pending acceptance)

### Changed
- Fixed draft publication by retaining the numeric Release ID; added a one-time recovery workflow that verifies and publishes the original test.4 assets without replacing them. Updated install and security documentation.
- Added an explicit development release-request trigger that builds the exact commit, creates a non-overwriting tag and verifies published asset digests using the GitHub REST API; no personal token or custom secret required.
- Simplified online updates and the self-contained installer to use official GitHub Releases metadata, HTTPS, mandatory asset SHA256 and size verification, and mirror fallback. Removed custom signing key and channel-index requirements; retained local APK audit, dry-run, rollback and runtime checks.
- Require an explicit first-install version, isolate synchronous updater execution from APK replacement, and verify both installed APK versions before reporting successful update or rollback.
- Fixed the SDK build script shebang and documented intentional child-shell expansion in the detached updater without disabling global shell audits.

## [0.1.0-alpha.1] - 2026-12-16

### Added
- **Formal Frontend Engineering (`frontend/`)**: Vue 3 + TypeScript + Vite + Vue Router + Pinia architecture with strict ESLint (`vue/no-v-html`), TypeScript checks, Vitest unit/security tests, and Playwright E2E/visual comparison suite.
- **High-Fidelity Prototype Migration**: Migrated all 5 primary tabs (概览/设备/网络/应用/系统), all secondary/tertiary feature entries, SVG icons, brand logo, responsive layouts, and mobile follow-finger swipe with wrap-around without modifying `prototype/v0.1/`.
- **OpenWrt Native Auth & Read-Only API**: Unified `ApiClient` over uHTTPd `/ubus` JSON-RPC with in-memory session handling, read-only retry policy, CPU jiffies delta, WAN byte-counter throughput delta, deduplicated client discovery (active online vs lease-only), firmware capability detection, and third-party plugin discovery (Nikki, OpenAppFilter, Tailscale, FWX).
- **PWA Core Infrastructure**: Web App Manifest, PNG icons rendered from the confirmed SVG logo, scope-limited Service Worker (`/mywrt/`) with allow-list static precaching, offline App Shell support, and user-controlled safe update activation.
- **OpenWrt Backend & Signed APK Packages**: `mywrt-core` (read-only ucode rpcd plugin + least-privilege ACL) and `luci-theme-mywrt` (`/www/mywrt/` static assets) built with the official OpenWrt 25.12.6 SDK and signed via ECDSA APK v3 (`apk adbsign` / `apk verify`).
- **macOS One-Click Helpers & Test Bundle**: Added Dropbear-compatible macOS helper scripts (`scripts/macos/diagnose-router.sh`, `install-mywrt.sh`, `uninstall-mywrt.sh`) and `package-release-zip.sh` for zero-build-tool router installation.
- **Expanded CI & Documentation**: Added Playwright E2E, visual diff report artifact, ShellCheck, ucode/ACL static audit, and official OpenWrt 25.12.6 SDK APK build to `.github/workflows/ci.yml`.

### Fixed
- **Auth & Session Verification**: Fixed `ApiClient.verifySession()` and `probeSessionAlive()` to align with OpenWrt `rpcd/session.c` semantics so `{ access: false }` is accurately classified as `permission-denied` instead of `valid` or `expired`.
- **Installer & Uninstaller Hardening**: Enforced mandatory `SHA256SUMS` and cryptographic APK v3 signature verification (removing `--allow-untrusted`), strict `apk adbdump` file-path whitelist auditing, script/trigger inspection, `--simulate --no-network` dry-run, live `ubus call mywrt` verification with automatic rollback, and non-masking idempotent uninstallation.
