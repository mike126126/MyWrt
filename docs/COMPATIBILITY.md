# 固件与第三方插件兼容性 (`docs/COMPATIBILITY.md`)

## 1. 能力驱动检测（非仅按名称硬编码）
MyWrt 启动时通过 `api.capabilities.detect()` 检测实际运行环境：
- 发行版与版本（`system.board` / `/etc/os-release`）
- 软件包管理器（检测 `/usr/bin/apk` 与 `/bin/opkg`，支持 OpenWrt 25.12+ APK 及历史 IPK 固件）
- `ubus` / `rpcd` / `luci-rpc` / `mywrt-core` / `UCI` 权限与对象可用性
- 无线硬件能力（`luci-rpc.getWirelessDevices`；如 Radxa E20C 无板载 Wi-Fi，自动展示“未检测到 Wi-Fi 硬件”）
- HTTPS 上下文与已安装第三方插件

## 2. 目标固件支持
描述文件位于 `adapters/openwrt/adapter.json`、`adapters/immortalwrt/adapter.json`、`adapters/fanchmwrt/adapter.json`：
- **OpenWrt 25.12+**：首选首发验证平台（APK v3 + uHTTPd + rpcd + ucode）。
- **ImmortalWrt**：兼容相同 ubus/rpcd 契约，待实机验证。
- **FanchmWrt**：通过发行版标识或 `fwx-*` 软件包自动识别。

## 3. 第三方插件三种适配模式 (`adapters/plugins/registry.json`)
1. `native`：MyWrt 原生界面实现。
2. `luci-js`：现代 JavaScript LuCI 插件兼容（如 Nikki、OpenAppFilter、Tailscale、AdGuard Home、DDNS、WoL）。
3. `luci-legacy`：旧版 Lua LuCI 插件专用兼容适配器（如 FanchmWrt FWX 扩展）。

## 4. 统一功能状态
`available` | `unavailable` | `not-installed` | `not-implemented` | `permission-denied` | `offline` | `error`。
所有未接入的功能在界面中明确标示状态与目标版本，严禁伪装成功。

## test.8 交付限制

APK 构建目标为 OpenWrt 25.12.6 rockchip/armv8 aarch64_generic；不将历史 IPK 读取支持视为 IPK 安装包支持。FanchmWrt 和 ImmortalWrt 必须分别确认 ABI、包管理器、LuCI 主题 API 及插件 RPC。答题原生入口仅显示实际探测到的安全菜单路径，未知协议不猜测。PWA 三端尺寸自动化测试不等于真实 Safari/iOS/Android 安装验收。高级无线和复杂网络的未专用能力明确保留原生页面。
