# MyWrt 开发与 AI 协作规范 (AGENTS.md)

本文件对所有参与 MyWrt 开发的 AI 编程工具（包括 Antigravity、Codex 及其他工具）与人类开发者具有长期约束力。

## 1. 产品定位
MyWrt 是按 LuCI 标准主题机制安装、注册、选择、切换和卸载的全平台响应式 PWA 路由器管理主题，基于 OpenWrt 原生系统能力（uHTTPd / ubus / rpcd / UCI / ucode）构建，支持 OpenWrt、ImmortalWrt、FanchmWrt。
- 手机、平板、电脑**全平台共享同一套 MyWrt 响应式 PWA 界面与业务逻辑**。
- 安装注册 `luci.themes.MyWrt=/luci-static/mywrt`，保留现有主题；用户选择 MyWrt 后，路由器 IP 或域名的根路径 `/` 必须直接提供同一 MyWrt App Shell，浏览器与已安装 PWA 的启动地址均为 `/`。禁止 `/mywrt/` 独立应用入口、跳转桥接、设备分流、Bootstrap 主题套壳；主题资产可使用 `/luci-static/mywrt/`。切换到其他主题后恢复该主题原生入口。
- 未迁移的 LuCI 功能和第三方插件必须在 MyWrt 自有主题框架中承载，不显示 Bootstrap 或其他主题的完整界面；保留原生 RPC、ACL、认证、菜单与 POST 行为。仅 SSH 等明确应急恢复允许绕过主题。卸载时恢复可用的已安装主题。
- 零外部云服务强制依赖，本地局域网可独立完成管理。

## 2. 高保真原型保护（不可违反）
`prototype/v0.1/` 是已确认的 UI / UX 与交互基线：
- **严禁删除、覆盖或修改** `prototype/v0.1/` 下任何文件。
- 用户于 2026-12-16 确认 `MyWrt-logo 最终确定版.zip` 中的 AI、PNG、SVG 为唯一最终品牌原稿，废弃旧 WebP 与手工描摹版本。原稿统一归档至 `assets/brand/`，以原始 SVG `mywrt-logo.svg` 为运行时唯一来源，禁止改线条、路径、比例或配色。正式工程品牌、登录页、favicon、PWA 与原生兼容主题共享 `frontend/public/icons/logo.svg` 及由构建自动生成的 PNG；原型文件仍保持不变。
- 严禁擅自更改色彩体系、其他图标风格、五个一级导航（概览/设备/网络/应用/系统）及功能分组。
- 正式工程前端样式须以 `prototype/v0.1/` 为基线，不得引入重量级第三方 UI 组件库替代原型设计。
- 移动端跟手左右滑动、预览页、首尾循环与底部药丸指示器必须完整保留。

## 3. 技术架构与轻量化约束
- 前端：Vue 3 + TypeScript + Vite + Vue Router + Pinia + 轻量 SVG 图表 + 原生 Service Worker / Manifest。
- 路由器端：复用 uHTTPd + ubus + rpcd + UCI + ucode（必要时最小 Shell），零额外常驻进程。
- **未经用户授权，禁止在路由器端引入**：Docker、Node.js、独立 Go/Python/Java 后端、MySQL/PostgreSQL、Nginx、外部 CDN 前端运行时资源。
- 前端构建依赖仅存在于开发与 CI 环境，严禁打包进路由器运行时。

## 4. 目录与模块职责
- `prototype/v0.1/`：不可修改的高保真交互原型基线。
- `frontend/`：Vue 3 + TS + Vite 正式 PWA 前端工程与测试。
- `backend/`：OpenWrt 端 `rpcd` ucode 扩展（`backend/ucode/mywrt`）与最小权限 ACL（`backend/acl/mywrt-core.json`）。
- `adapters/`：OpenWrt / ImmortalWrt / FanchmWrt 及第三方插件（Nikki、OpenAppFilter、Tailscale、FWX 等）适配注册表。
- `packages/`：OpenWrt 标准软件包定义（`mywrt-core`、`luci-theme-mywrt`）。
- `scripts/`：构建（`build/`）、安全测试安装（`install/`）、卸载（`uninstall/`）、脱敏诊断（`diagnostics/`）。
- `docs/`：项目架构、接口、安全、PWA、兼容、升级、构建、安装与测试文档。

## 5. PWA 本地优先与全平台统一原则
- App Shell（HTML/JS/CSS/SVG/图标）构建时生成显式静态白名单预缓存，本地优先加载。
- 路由器离线时（含关闭 PWA 后重新打开、浏览器仍联网但路由器不可达）必须保持 App Shell 与五页导航，显示离线提示；不得因为内存 Session 消失而跳转登录页。App 界面访问与路由器认证分离，恢复连接后校验有效会话或在 App 内提示重新验证。允许仅保存无身份信息的界面偏好，不得保存密码、Token 或敏感路由器数据。暂停 RPC 轮询、禁用管理指令，不伪造实时数据、不离线排队写入。
- 根路径 PWA 的 Service Worker 必须具有 `/` 作用域，但仅可处理根路径 GET 导航和显式 MyWrt 静态资源白名单，绝不拦截 `/cgi-bin/luci`、`/ubus`、其他应用或任何非 GET 请求。必须验证其他主题切换后不被缓存接管，禁止缓存任何服务端登录页、认证信息或原生 LuCI 响应。保留本地优先静态资源和离线体验；根导航的主题状态校验与离线策略必须经测试。
- 新版静态资源后台下载并校验完整后等待安全时机切换，禁止在用户填写表单时强制刷新页面。

## 6. 安全与权限规范
- 身份认证复用 OpenWrt 原生 `session.login` / `rpcd` ACL，Session ID 仅保存在内存中。
- **严禁**：在源码硬编码密码、将密码或 Session Token 写入 `localStorage` / `IndexedDB` / Service Worker Cache、开放未认证敏感接口、禁用权限校验或提供任意 Shell 命令执行 RPC。
- 前端严禁使用 `v-html` / `innerHTML` 渲染未转义的真实路由器数据（ESLint 已强制 `vue/no-v-html: error`）。

## 7. 真实数据与模拟数据隔离规范
- 生产构建（`npm run build`）严禁包含模拟数据（由 `scripts/postbuild.mjs` 自动审计）。
- 明确区分真实数据、开发 Mock 模式、未实现功能（`not-implemented`）、设备不支持（`unavailable`）、未安装插件（`not-installed`）、权限不足（`permission-denied`）与离线状态（`offline`）。
- 未实现功能禁止伪造成功提示、虚假进度条或虚假安装日志。

## 8. OpenWrt 兼容性与软件包规范
- 功能判断以实际运行时能力检测（`capabilities`）为准，不凭固件名称硬编码假设。
- 优先适配 OpenWrt 25.12+ APK（v3 ADB 格式），保持未来兼容 IPK 的 Makefile 结构。
- 必须使用匹配目标版本的官方 OpenWrt SDK 构建，严禁修改普通 tar/zip 扩展名冒充 APK。
- 禁止未经授权修改真实路由器的网络、WAN/LAN、DHCP、DNS、防火墙、SSH、密码或覆盖现有主题。

## 9. 在线升级与版本回滚原则
- 严格区分三类升级：PWA 静态资源静默更新、MyWrt 软件包在线升级、OpenWrt 系统固件升级（相互独立）。
- MyWrt 软件包升级使用固定官方 GitHub Releases API、HTTPS 和强制 SHA256/文件大小校验；无代理时可通过项目自动发布的静态版本目录 CDN 查询，APK 加速镜像仅提供文件字节。首次安装器内置固定版本的 APK 摘要，无需访问 API。不得自建签名密钥、Secrets 或人工维护渠道索引。只对经校验的本地 MyWrt APK 使用事务级 --allow-untrusted，禁止改变全局信任策略或跳过依赖检查。保留安装预演、回退和运行验证；首次安装器须固定版本并校验摘要。信任边界是官方 GitHub 仓库及版本目录 CDN 的 HTTPS，不等同独立代码签名；必须验证无代理网络，不保证任一镜像持续可用。

## 10. Git 分支、协作与提交流程
- `main`：验收通过的稳定版本；`develop`：日常集成开发分支；`feature/*` / `fix/*`：特性与修复分支。
- **未经用户明确授权**：禁止直接提交或合并到 `main`，禁止强制推送（`git push --force`），禁止重写已有提交历史。
- **跨 AI 工具协作**：每次开始开发前必须先阅读 `AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/ROADMAP.md` 并检查 `git status` / `git branch`；每次开发结束必须执行 `typecheck` / `lint` / `test` / `build`、核查 `prototype/v0.1/` 完整性，并同步更新相关文档与 `CHANGELOG.md`。
