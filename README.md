# MyWrt

MyWrt 是一款面向 OpenWrt、ImmortalWrt、FanchmWrt 的全平台响应式 PWA 路由器管理系统，基于 OpenWrt 原生能力（uHTTPd / ubus / rpcd / UCI / ucode）构建，手机、平板与电脑共享同一套现代化应用界面。

> 当前版本：**`v0.1.0-alpha.1`**（开发分支：`develop`）  
> 目标首发测试设备：Radxa E20C（OpenWrt 25.12.6 / Rockchip ARMv8 / AArch64 / APK）

## 核心特性（v0.1.0-alpha.1）

- **高保真原型完整迁移**：完整保留 `prototype/v0.1/` 的视觉基线、五个一级页面（概览、设备、网络、应用、系统）、全部二级/三级功能入口以及移动端跟手滑动与首尾循环交互。
- **OpenWrt 原生认证与只读接口**：基于 `ubus` / `rpcd` 原生会话认证（Session ID 仅内存保存），接入真实只读系统状态（CPU jiffies 增量计算、内存、存储挂载、运行时间）、WAN/LAN/DHCP/DNS/Wi-Fi 能力检测、去重终端发现（区分在线与仅租约）以及第三方插件发现（Nikki、OpenAppFilter、Tailscale、FWX 等）。
- **PWA 本地优先架构**：完整 Web App Manifest、严格限定 `/mywrt/` 作用域的安全 Service Worker（仅预缓存构建静态白名单，永不缓存 `/ubus` 与凭据）、离线 App Shell 与安全切换更新机制。
- **标准 OpenWrt 25.12 APK 软件包**：拆分为 `mywrt-core`（ucode rpcd 扩展 + 最小权限 ACL）与 `luci-theme-mywrt`（`/www/mywrt/` 静态资源），与原生 LuCI 安全并存，不覆盖现有主题或系统配置。

## 目录结构

```text
MyWrt/
├── prototype/v0.1/        # 已确认的高保真交互原型基线（只读保护）
├── frontend/              # Vue 3 + TypeScript + Vite 响应式 PWA 前端工程
├── backend/               # OpenWrt ucode rpcd 扩展与最小权限 ACL
├── adapters/              # OpenWrt / ImmortalWrt / FanchmWrt 与第三方插件适配注册表
├── packages/              # OpenWrt 标准包 Makefile (mywrt-core / luci-theme-mywrt)
├── scripts/               # SDK 构建、安全测试安装/卸载、路由器只读脱敏诊断脚本
├── docs/                  # 架构、路线图、API、PWA、安全、兼容、升级、测试文档
├── AGENTS.md              # 长期开发与跨 AI 工具协作规范
└── CHANGELOG.md           # 版本变更记录
```

## 快速开发

```bash
cd frontend
npm ci
npm run dev        # 启动开发 Mock 模式
npm run typecheck  # TypeScript 类型检查
npm run lint       # ESLint 检查
npm run test       # Vitest 单元与安全测试
npm run build      # 生产构建 + 体积/隔离审计
```

## 文档导航

- [开发规范 (AGENTS.md)](./AGENTS.md)
- [技术架构](./docs/ARCHITECTURE.md) · [产品路线图](./docs/ROADMAP.md)
- [API 与数据模型](./docs/API.md) · [PWA 缓存与更新](./docs/PWA.md)
- [固件与插件兼容](./docs/COMPATIBILITY.md) · [安全与权限](./docs/SECURITY.md)
- [在线升级设计](./docs/UPDATE.md) · [构建规范](./docs/BUILD.md)
- [安装与卸载](./docs/INSTALL.md) · [测试与验收](./docs/TESTING.md) · [开发协作](./docs/DEVELOPMENT.md)
